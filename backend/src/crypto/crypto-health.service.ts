// Boot-time crypto canary. Before the server takes requests it proves it can unlock user keys:
//   1. wrap and unwrap a throwaway key (the master key is present and usable)
//   2. unwrap one real stored user key (it is the RIGHT master key, not just any key)
// A crypto failure stops the boot: a server that can't read amounts must not answer at all
// (30 Nov: one that couldn't sent every user's spending as ₹0). A database that is merely
// unreachable does not stop the boot; the server reports "not ready" and checks again.

import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, Optional, Inject } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomBytes } from 'node:crypto';
import { KmsService } from './kms.service';

/** A user id used only for the throwaway self-test key; never stored. */
const SELF_TEST_USER = '00000000-0000-4000-8000-00000000c0de';
const RETRY_MS = 60_000;

export class CryptoCanaryError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'CryptoCanaryError';
    this.cause = cause;
  }
}

export interface CryptoHealth {
  ready: boolean;
  checkedAt: number | null;
  /** Short reason when not ready; never secret values. */
  problem: string | null;
}

@Injectable()
export class CryptoHealthService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CryptoHealthService.name);
  private state: CryptoHealth = { ready: false, checkedAt: null, problem: 'not checked yet' };
  private retry: NodeJS.Timeout | null = null;

  constructor(
    private readonly kms: KmsService,
    @Optional() @Inject(DataSource) private readonly dataSource?: DataSource,
  ) {}

  health(): CryptoHealth {
    return { ...this.state };
  }

  async onApplicationBootstrap() {
    // A CryptoCanaryError propagates and stops the boot on purpose
    await this.check();
  }

  onModuleDestroy() {
    if (this.retry) clearTimeout(this.retry);
  }

  /**
   * Runs the canary. Throws CryptoCanaryError when the keys themselves are wrong; a database
   * problem only marks the server not ready and schedules another try.
   */
  async check(): Promise<CryptoHealth> {
    if (this.retry) {
      clearTimeout(this.retry);
      this.retry = null;
    }

    // 1. Round trip with a throwaway key. needsRewrap(empty) is true exactly when keys are
    // wrapped locally with FIELD_MASTER_KEY (with AWS KMS, step 2 does the checking).
    if (this.kms.needsRewrap(Buffer.alloc(0))) {
      try {
        const dek = randomBytes(32);
        const wrapped = this.kms.rewrapDek(SELF_TEST_USER, dek);
        const back = await this.kms.unwrapDek(SELF_TEST_USER, wrapped, 'self-test');
        if (!back.equals(dek)) throw new Error('round trip returned different bytes');
      } catch (e: any) {
        return this.fail(new CryptoCanaryError(`Master key self-test failed: ${e?.message || e}`, e));
      }
    }

    // 2. Unwrap one real stored user key
    let row: { user_id: string; edek: Buffer; kms_key_arn: string } | undefined;
    try {
      const rows = await this.dataSource?.query(
        `SELECT user_id, edek, kms_key_arn FROM core.user_keys
          WHERE status IN ('active', 'decrypt_only') AND octet_length(edek) > 0
          ORDER BY created_at ASC LIMIT 1`,
      );
      row = rows?.[0];
    } catch (e: any) {
      return this.notReady(`database unavailable for the key check: ${e?.message || e}`);
    }
    if (row) {
      try {
        const dek = await this.kms.unwrapDek(row.user_id, Buffer.from(row.edek), row.kms_key_arn);
        if (!dek || dek.length !== 32) throw new Error('unwrapped key has the wrong length');
        dek.fill(0);
      } catch (e: any) {
        return this.fail(
          new CryptoCanaryError(
            `Stored user keys cannot be unlocked with this server's master key (wrong or missing FIELD_MASTER_KEY?): ${e?.message || e}`,
            e,
          ),
        );
      }
    }

    this.state = { ready: true, checkedAt: Date.now(), problem: null };
    this.logger.log(row ? 'Crypto canary passed: stored user keys unlock.' : 'Crypto canary passed (no stored user keys yet).');
    return this.health();
  }

  private fail(err: CryptoCanaryError): never {
    this.state = { ready: false, checkedAt: Date.now(), problem: 'encryption keys cannot be unlocked' };
    this.logger.error(err.message);
    throw err;
  }

  private notReady(problem: string): CryptoHealth {
    this.state = { ready: false, checkedAt: Date.now(), problem };
    this.logger.warn(`Crypto canary could not run: ${problem}. Trying again in ${RETRY_MS / 1000}s.`);
    this.retry = setTimeout(() => {
      this.check().catch(() => undefined); // a later crypto failure is logged and keeps the server not ready
    }, RETRY_MS);
    this.retry.unref?.();
    return this.health();
  }
}

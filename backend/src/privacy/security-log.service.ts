import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { createHmac } from 'crypto';
import { SECURITY_LOG_RETENTION_MS } from './privacy.schema';

export interface SecurityEventInput {
  event: string;
  ok: boolean;
  status?: number | null;
  userId?: string | null;
  identifier?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * One-year security log (DPDP Rules 2025, Rule 6: logs to detect and investigate unauthorised
 * access, kept for one year). Stores keyed hashes of the email and IP address, never the raw values.
 *
 * Logging must never break a request: every write is fire-and-forget and swallows its own errors.
 * It is not deleted with the account; the yearly purge removes it.
 */
@Injectable()
export class SecurityLogService {
  private readonly logger = new Logger(SecurityLogService.name);

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
  ) {}

  private get key(): string {
    return (
      this.config.get<string>('SECURITY_LOG_SECRET') ||
      this.config.get<string>('JWT_SECRET') ||
      'regent-security-log'
    );
  }

  /** Keyed hash: the same email or IP gives the same value, but it can't be reversed. */
  hash(value: string | null | undefined, kind: 'email' | 'ip'): string | null {
    if (!value) return null;
    return createHmac('sha256', this.key).update(`${kind}:${value.trim().toLowerCase()}`).digest('hex').slice(0, 40);
  }

  record(input: SecurityEventInput): void {
    const now = Date.now();
    this.db
      .query(
        `INSERT INTO core.security_events (user_id, email_hmac, event, ok, status, ip_hmac, user_agent, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          input.userId || null,
          this.hash(input.identifier, 'email'),
          input.event.slice(0, 60),
          input.ok,
          input.status ?? null,
          this.hash(input.ip, 'ip'),
          input.userAgent ? input.userAgent.slice(0, 160) : null,
          now,
        ],
      )
      .catch((err) => this.logger.warn(`Could not write security event ${input.event}: ${err?.message}`));
  }

  /** Events for one account, newest first, for the person's own data summary. */
  async recentForUser(userId: string, limit = 20): Promise<{ event: string; ok: boolean; at: number }[]> {
    try {
      const rows = await this.db.query(
        `SELECT event, ok, created_at FROM core.security_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [userId, limit],
      );
      return rows.map((r: any) => ({ event: r.event, ok: r.ok, at: Number(r.created_at) }));
    } catch {
      return [];
    }
  }

  /** Drop anything older than a year, in small batches so the table is never locked for long. */
  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async purgeOld(): Promise<number> {
    const cutoff = Date.now() - SECURITY_LOG_RETENTION_MS;
    let total = 0;
    try {
      for (let i = 0; i < 200; i++) {
        const res = await this.db.query(
          `DELETE FROM core.security_events WHERE id IN (
             SELECT id FROM core.security_events WHERE created_at < $1 LIMIT 5000
           )`,
          [cutoff],
        );
        const n = Array.isArray(res) ? Number(res[1]) || 0 : 0;
        total += n;
        if (n < 5000) break;
      }
      if (total) this.logger.log(`Removed ${total} security events older than one year.`);
    } catch (err: any) {
      this.logger.error(`Security log purge failed: ${err?.message}`);
    }
    return total;
  }
}

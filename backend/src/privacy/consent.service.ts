import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { PRIVACY_SCHEMA_SQL } from './privacy.schema';
import { cleanLanguage, cleanShort, cleanVersion } from './legal-versions';

/** What the app sends with "I agree" (sign-up, Google first sign-in, or an updated-terms screen). */
export interface ConsentInput {
  termsVersion?: unknown;
  privacyVersion?: unknown;
  ageConfirmed?: unknown;
  appVersion?: unknown;
  /** Language the notice was shown in */
  language?: unknown;
}

export interface CleanConsent {
  termsVersion: string | null;
  privacyVersion: string | null;
  ageConfirmed: boolean;
  appVersion: string | null;
  /** Language the notice was shown in; null from older apps (English only). */
  language: string | null;
  /** True when the app sent the new consent fields (builds from v1.0.70). */
  versioned: boolean;
}

/**
 * Proof of consent (DPDP Act s.6(10): the Data Fiduciary must be able to show the notice given
 * and the consent received). Every accept and withdrawal is one append-only row.
 */
@Injectable()
export class ConsentService implements OnModuleInit {
  private readonly logger = new Logger(ConsentService.name);

  constructor(private readonly db: DataSource) {}

  async onModuleInit() {
    for (const sql of PRIVACY_SCHEMA_SQL) {
      try {
        await this.db.query(sql);
      } catch (err: any) {
        this.logger.error(`Could not prepare privacy tables (${sql.slice(0, 60)}…): ${err?.message}`);
      }
    }
  }

  /**
   * Reads what the app sent. A new app must confirm the person is 18 or older; an older app
   * (which sends none of these fields) is still accepted, and the new app asks again later.
   */
  clean(input: ConsentInput | undefined | null): CleanConsent {
    const termsVersion = cleanVersion(input?.termsVersion);
    const privacyVersion = cleanVersion(input?.privacyVersion);
    const versioned = !!(termsVersion || privacyVersion || input?.ageConfirmed !== undefined);
    const ageConfirmed = input?.ageConfirmed === true;
    if (versioned && !ageConfirmed) {
      throw new BadRequestException('Confirm that you are 18 or older to create an account.');
    }
    return {
      termsVersion,
      privacyVersion,
      ageConfirmed,
      appVersion: cleanShort(input?.appVersion),
      language: cleanLanguage(input?.language),
      versioned,
    };
  }

  /**
   * Stores the versions on the user and appends the event. Never throws, so a new account is still
   * created. Returns false when the versions could not be saved: the app would then ask again.
   */
  async recordAccept(userId: string, consent: CleanConsent, source: string, at = Date.now()): Promise<boolean> {
    let saved = true;
    try {
      await this.db.query(
        `UPDATE core.users
            SET terms_version = COALESCE($2, terms_version),
                privacy_version = COALESCE($3, privacy_version),
                age_confirmed_at = CASE WHEN $4::boolean THEN $5 ELSE age_confirmed_at END
          WHERE id = $1`,
        [userId, consent.termsVersion, consent.privacyVersion, consent.ageConfirmed, at],
      );
    } catch (err: any) {
      saved = false;
      this.logger.error(`Could not store consent versions for ${userId}: ${err?.message}`);
    }
    await this.append(userId, 'accept', consent, consent.versioned ? source : `${source}_legacy_app`, at);
    return saved;
  }

  /** Withdrawal of consent (asking to delete the account withdraws it for everything). */
  async recordWithdraw(userId: string, source: string, at = Date.now()): Promise<void> {
    await this.append(
      userId,
      'withdraw',
      { termsVersion: null, privacyVersion: null, ageConfirmed: false, appVersion: null, language: null, versioned: true },
      source,
      at,
    );
  }

  private async append(userId: string, action: 'accept' | 'withdraw', c: CleanConsent, source: string, at: number) {
    try {
      await this.db.query(
        `INSERT INTO core.consent_events (id, user_id, action, terms_version, privacy_version, age_confirmed, source, app_version, language, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [randomUUID(), userId, action, c.termsVersion, c.privacyVersion, c.ageConfirmed, source.slice(0, 40), c.appVersion, c.language, at],
      );
    } catch (err: any) {
      this.logger.error(`Could not record consent ${action} for ${userId}: ${err?.message}`);
    }
  }

  /**
   * The versions the person last agreed to, for their profile. Read with plain SQL (not the User
   * entity) so the app keeps working even before these columns exist.
   *
   * Empty when they can't be read. Nulls would mean "never agreed" and the app would ask again;
   * with the fields missing it keeps what it already knows.
   */
  async fieldsFor(userId: string): Promise<{ termsVersion?: string | null; privacyVersion?: string | null; ageConfirmedAt?: number | null }> {
    try {
      const rows = await this.db.query(
        `SELECT terms_version, privacy_version, age_confirmed_at FROM core.users WHERE id = $1`,
        [userId],
      );
      const r = rows?.[0];
      return {
        termsVersion: r?.terms_version ?? null,
        privacyVersion: r?.privacy_version ?? null,
        ageConfirmedAt: r?.age_confirmed_at ? Number(r.age_confirmed_at) : null,
      };
    } catch (err: any) {
      this.logger.error(`Could not read consent versions for ${userId}: ${err?.message}`);
      return {};
    }
  }

  async history(userId: string) {
    try {
      const rows = await this.db.query(
        `SELECT action, terms_version, privacy_version, age_confirmed, source, language, created_at
           FROM core.consent_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [userId],
      );
      return rows.map((r: any) => ({
        action: r.action,
        termsVersion: r.terms_version,
        privacyVersion: r.privacy_version,
        ageConfirmed: r.age_confirmed,
        source: r.source,
        language: r.language ?? null,
        at: Number(r.created_at),
      }));
    } catch {
      return [];
    }
  }
}

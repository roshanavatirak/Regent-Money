import { MigrationInterface, QueryRunner } from 'typeorm';
import { PRIVACY_SCHEMA_SQL } from '../privacy/privacy.schema';

/**
 * DPDP Act 2023 records: consent events, data rights requests, nominees, the one-year security
 * log and breach incidents, plus the versions each user last agreed to on core.users.
 *
 * ConsentService also runs these on startup (IF NOT EXISTS); this records it.
 */
export class CreatePrivacyRecords1730000018000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const sql of PRIVACY_SCHEMA_SQL) await q.query(sql);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS core.breach_incidents`);
    await q.query(`DROP TABLE IF EXISTS core.security_events`);
    await q.query(`DROP TABLE IF EXISTS core.data_nominees`);
    await q.query(`DROP TABLE IF EXISTS core.data_rights_requests`);
    await q.query(`DROP TABLE IF EXISTS core.consent_events`);
    await q.query(`ALTER TABLE core.users DROP COLUMN IF EXISTS age_confirmed_at`);
    await q.query(`ALTER TABLE core.users DROP COLUMN IF EXISTS privacy_version`);
    await q.query(`ALTER TABLE core.users DROP COLUMN IF EXISTS terms_version`);
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';
import { EMAIL_READING_SCHEMA } from '../sync/email/email-schema';

/**
 * Email reading (docs/plans/email-reading.md):
 * - transactions / income_records.email_id: `mail_<hash>` of the bank alert email for the row.
 * - core.mailbox_connections: mailboxes the user connected (no token or mail text).
 * - core.mailbox_account_links: which accounts each mailbox may create rows for.
 *
 * SyncService also runs these on startup (IF NOT EXISTS).
 */
export class AddEmailReading1730000023000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const sql of EMAIL_READING_SCHEMA) await q.query(sql);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS core.mailbox_account_links`);
    await q.query(`DROP TABLE IF EXISTS core.mailbox_connections`);
    await q.query(`DROP INDEX IF EXISTS finance.idx_income_records_user_email_id`);
    await q.query(`DROP INDEX IF EXISTS finance.idx_transactions_user_email_id`);
    await q.query(`ALTER TABLE finance.income_records DROP COLUMN IF EXISTS email_id`);
    await q.query(`ALTER TABLE finance.transactions DROP COLUMN IF EXISTS email_id`);
  }
}

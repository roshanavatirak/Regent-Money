import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Payment-app notifications as a transaction source.
 *
 * notif_id: `notif_<hash>` of the notification matched to a row. Lets a retried notification be
 * recognised, keeps one notification from claiming two payments, and tells the SMS path that a
 * row came from a notification and still needs its SMS (see sms-dedupe.util.ts).
 *
 * SyncService also adds these on startup (IF NOT EXISTS); this records it.
 */
export class AddNotificationIdentity1730000016000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const table of ['finance.transactions', 'finance.income_records']) {
      await q.query(
        `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS notif_id TEXT`,
      );
    }
    await q.query(`
      CREATE INDEX IF NOT EXISTS idx_transactions_user_notif_id
      ON finance.transactions (user_id, notif_id) WHERE notif_id IS NOT NULL
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS idx_income_records_user_notif_id
      ON finance.income_records (user_id, notif_id) WHERE notif_id IS NOT NULL
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `DROP INDEX IF EXISTS finance.idx_income_records_user_notif_id`,
    );
    await q.query(
      `DROP INDEX IF EXISTS finance.idx_transactions_user_notif_id`,
    );
    for (const table of ['finance.income_records', 'finance.transactions']) {
      await q.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS notif_id`);
    }
  }
}

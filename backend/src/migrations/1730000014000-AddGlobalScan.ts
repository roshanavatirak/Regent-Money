import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Global scan (one upload, any bank or cash):
 * - transfer_group_id links the debit and the income record of a move between the user's own
 *   accounts, so it is saved once as a transfer and left out of spending and income.
 * - finance.scan_account_rules remembers "always use this account for <merchant>".
 *
 * GlobalScanService also creates these on startup (IF NOT EXISTS); this records it.
 */
export class AddGlobalScan1730000014000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const table of ['finance.transactions', 'finance.income_records']) {
      await q.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS transfer_group_id TEXT`);
    }
    await q.query(`
      CREATE INDEX IF NOT EXISTS idx_transactions_user_transfer_group
      ON finance.transactions (user_id, transfer_group_id) WHERE transfer_group_id IS NOT NULL
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS idx_income_records_user_transfer_group
      ON finance.income_records (user_id, transfer_group_id) WHERE transfer_group_id IS NOT NULL
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS finance.scan_account_rules (
        id TEXT PRIMARY KEY,
        user_id UUID NOT NULL,
        merchant_normalized TEXT NOT NULL,
        bank_profile_id TEXT NOT NULL,
        updated_at BIGINT NOT NULL,
        CONSTRAINT uq_scan_account_rules_user_merchant UNIQUE (user_id, merchant_normalized)
      )
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS finance.scan_account_rules`);
    await q.query(`DROP INDEX IF EXISTS finance.idx_income_records_user_transfer_group`);
    await q.query(`DROP INDEX IF EXISTS finance.idx_transactions_user_transfer_group`);
    for (const table of ['finance.income_records', 'finance.transactions']) {
      await q.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS transfer_group_id`);
    }
  }
}

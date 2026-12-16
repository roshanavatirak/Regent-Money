import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Credit cards (sync/credit-card.util.ts) are bank_profiles rows with account_type 'Credit Card'.
 * They add a limit and a bill due day. SyncService also adds these on startup (IF NOT EXISTS).
 */
export class AddCreditCards1730000026000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS credit_limit NUMERIC`);
    await q.query(`ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS bill_due_day SMALLINT`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE core.bank_profiles DROP COLUMN IF EXISTS bill_due_day`);
    await q.query(`ALTER TABLE core.bank_profiles DROP COLUMN IF EXISTS credit_limit`);
  }
}

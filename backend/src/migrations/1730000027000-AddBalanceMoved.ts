import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * balance_moved: true once the amount of a row seen in a payment notification has been counted in
 * its account's balance, so the bank SMS or email for the same payment doesn't count it again and
 * delete/edit only undo what was counted (see isBalanceMoved in sync/sms-dedupe.util.ts).
 * Rows saved before this keep NULL: their notification never moved a balance.
 *
 * SyncService also adds this on startup (IF NOT EXISTS); this records it.
 */
export class AddBalanceMoved1730000027000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const table of ['finance.transactions', 'finance.income_records']) {
      await q.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS balance_moved BOOLEAN`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of ['finance.income_records', 'finance.transactions']) {
      await q.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS balance_moved`);
    }
  }
}

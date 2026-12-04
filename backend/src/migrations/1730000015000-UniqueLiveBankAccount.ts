import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One live account per user + bank + last 4 digits (incident 30 Nov follow-up: account 4020
 * existed twice, one deleted and one live, and a row stayed attached to the deleted one).
 * Deleted accounts are not counted, so re-adding an account after deleting it still works.
 * Before this runs, scripts/reattach-orphan-rows.js moves rows off deleted duplicates.
 * Checked 30 Nov: no user has two LIVE accounts with the same bank + suffix, so this applies cleanly.
 */
export class UniqueLiveBankAccount1730000015000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_profiles_live_account
      ON core.bank_profiles (user_id, lower(coalesce(bank_name, '')), account_number_suffix)
      WHERE is_deleted = false AND coalesce(account_number_suffix, '') <> ''
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS core.uq_bank_profiles_live_account`);
  }
}

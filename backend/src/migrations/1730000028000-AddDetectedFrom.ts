import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * detected_from: how a transaction first reached the app ("app:<package>", "email:gmail", "voice",
 * "image", "statement"), shown as a logo on its page (see sync/detected-from.util.ts).
 * Rows saved before this keep NULL: the phone tells the kind from the row's id.
 *
 * SyncService also adds this on startup (IF NOT EXISTS); this records it.
 */
export class AddDetectedFrom1730000028000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const table of ['finance.transactions', 'finance.income_records']) {
      await q.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS detected_from TEXT`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of ['finance.income_records', 'finance.transactions']) {
      await q.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS detected_from`);
    }
  }
}

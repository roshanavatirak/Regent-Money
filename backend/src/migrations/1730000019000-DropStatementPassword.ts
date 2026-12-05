import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Statement passwords (often a date of birth or PAN) are never stored: the password is used once,
 * in memory, to open the PDF. Older versions kept it in core.bank_profiles.statement_password in
 * plain text. SyncService wipes any left over on startup; this drops the column.
 *
 * Run it after a deploy has finished (npm run migration:run), so no server still running the old
 * code reads the column.
 */
export class DropStatementPassword1730000019000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE core.bank_profiles DROP COLUMN IF EXISTS statement_password`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // The column comes back empty: the passwords are gone for good.
    await q.query(`ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS statement_password TEXT`);
  }
}

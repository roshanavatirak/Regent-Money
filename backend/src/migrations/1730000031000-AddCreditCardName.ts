import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Credit cards get a name ("Regalia Gold", "Millennia") so two cards from one bank can be told
 * apart. Cards added before this have none. SyncService also adds it on startup (IF NOT EXISTS).
 */
export class AddCreditCardName1730000031000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS card_name TEXT`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE core.bank_profiles DROP COLUMN IF EXISTS card_name`);
  }
}

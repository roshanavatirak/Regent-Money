import { MigrationInterface, QueryRunner } from 'typeorm';
import { PF_SCHEMA } from '../sync/pf/pf-schema';

/**
 * PF account (docs/plans/pf-account.md):
 * - wealth.pf_details: PF number's last 4 digits and encrypted settings, one row per user.
 * - wealth.pf_entries: opening balances, monthly contributions, interest and withdrawals (amounts encrypted).
 *
 * SyncService also runs these on startup (IF NOT EXISTS).
 */
export class AddPfAccount1730000025000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const sql of PF_SCHEMA) await q.query(sql);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS wealth.pf_entries`);
    await q.query(`DROP TABLE IF EXISTS wealth.pf_details`);
  }
}

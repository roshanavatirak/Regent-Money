import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Self transfers as two linked sides (docs/plans/self-transfer-linking.md):
 * - counter_account_id: the other side's bank_profile_id, so a screen can show the other bank
 *   without loading the other row.
 * - transfer_origin: 'observed' (from SMS, a notification, an import or the user) or 'mirrored'
 *   (added by the app because the other side wasn't seen).
 * - One out side and one in side per transfer: transfer_group_id is unique in each table.
 *
 * SyncService also adds the columns on startup (IF NOT EXISTS). The unique indexes are only
 * created when no transfer already has two sides in the same table; otherwise the backfill
 * fixes those first and this is run again.
 */
export class AddTransferLegs1730000020000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const table of ['finance.transactions', 'finance.income_records']) {
      await q.query(`
        ALTER TABLE ${table}
          ADD COLUMN IF NOT EXISTS counter_account_id TEXT,
          ADD COLUMN IF NOT EXISTS transfer_origin VARCHAR(16)
      `);
    }
    for (const table of ['transactions', 'income_records']) {
      const dup = await q.query(
        `SELECT 1 FROM finance.${table} WHERE transfer_group_id IS NOT NULL
          GROUP BY transfer_group_id HAVING COUNT(*) > 1 LIMIT 1`,
      );
      if (dup.length > 0) continue;
      await q.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_${table}_transfer_group
        ON finance.${table} (transfer_group_id) WHERE transfer_group_id IS NOT NULL
      `);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of ['transactions', 'income_records']) {
      await q.query(`DROP INDEX IF EXISTS finance.uq_${table}_transfer_group`);
      await q.query(`
        ALTER TABLE finance.${table}
          DROP COLUMN IF EXISTS transfer_origin,
          DROP COLUMN IF EXISTS counter_account_id
      `);
    }
  }
}

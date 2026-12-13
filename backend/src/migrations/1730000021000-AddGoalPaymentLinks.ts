import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A payment tagged into a goal (docs/plans/payment-to-goal.md): the goal's history entry keeps
 * the payment it came from, so deleting or re-tagging the payment changes the goal too.
 * The goal's own `entries` JSON carries the same sourceTxnId / sourceKind keys.
 *
 * SyncService also adds these on startup (IF NOT EXISTS).
 */
export class AddGoalPaymentLinks1730000021000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE wealth.goal_history
        ADD COLUMN IF NOT EXISTS source_txn_id TEXT,
        ADD COLUMN IF NOT EXISTS source_kind TEXT
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS idx_goal_history_user_source
      ON wealth.goal_history (user_id, source_txn_id) WHERE source_txn_id IS NOT NULL
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS wealth.idx_goal_history_user_source`);
    await q.query(`
      ALTER TABLE wealth.goal_history
        DROP COLUMN IF EXISTS source_kind,
        DROP COLUMN IF EXISTS source_txn_id
    `);
  }
}

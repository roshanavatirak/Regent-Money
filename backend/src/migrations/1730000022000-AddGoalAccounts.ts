import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A goal kept in several accounts (src/sync/goal-places.ts): the goal lists its places in
 * kept_in, and each history entry remembers the account its money is in (bank_id).
 * The goal's own `entries` JSON carries the same bankId key.
 *
 * SyncService also adds these on startup (IF NOT EXISTS).
 */
export class AddGoalAccounts1730000022000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS kept_in JSONB`);
    await q.query(`ALTER TABLE wealth.goal_history ADD COLUMN IF NOT EXISTS bank_id TEXT`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE wealth.goal_history DROP COLUMN IF EXISTS bank_id`);
    await q.query(`ALTER TABLE wealth.savings_goals DROP COLUMN IF EXISTS kept_in`);
  }
}

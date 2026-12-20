import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The user's subscriptions and their reminder settings, as JSON (see users/subscriptions-data.ts).
 * AuthService also adds it on startup (IF NOT EXISTS); this records it.
 */
export class AddSubscriptionsData1730000030000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE core.users ADD COLUMN IF NOT EXISTS subscriptions_data TEXT`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE core.users DROP COLUMN IF EXISTS subscriptions_data`,
    );
  }
}

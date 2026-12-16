import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * notif_seen: every app that announced a payment, with its notification ("<package>=<notif id>",
 * separated by spaces), so the bank's app and the UPI app saying the same thing is one payment
 * while two notifications from one app stay two (see classifyNotification in sync/sms-dedupe.util.ts).
 *
 * SyncService also adds this on startup (IF NOT EXISTS); this records it.
 */
export class AddNotifSeen1730000029000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const table of ['finance.transactions', 'finance.income_records']) {
      await q.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS notif_seen TEXT`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of ['finance.income_records', 'finance.transactions']) {
      await q.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS notif_seen`);
    }
  }
}

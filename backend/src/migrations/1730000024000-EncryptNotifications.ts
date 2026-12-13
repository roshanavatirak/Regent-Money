import { MigrationInterface, QueryRunner } from 'typeorm';
import { NOTIFICATION_CIPHER_SCHEMA } from '../notifications/notification-cipher';

/**
 * Encrypted notification columns (notifications/notification-cipher.ts):
 * - core.notifications: enc_title, enc_body, enc_payload.
 * - core.notification_log: enc_title, enc_body, enc_numbers.
 *
 * NotificationsService also adds them on startup (IF NOT EXISTS) and then encrypts rows stored
 * before, emptying their readable title, body, payload and numbers.
 */
export class EncryptNotifications1730000024000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const sql of NOTIFICATION_CIPHER_SCHEMA) await q.query(sql);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const col of ['enc_numbers', 'enc_body', 'enc_title']) {
      await q.query(
        `ALTER TABLE core.notification_log DROP COLUMN IF EXISTS ${col}`,
      );
    }
    for (const col of ['enc_payload', 'enc_body', 'enc_title']) {
      await q.query(
        `ALTER TABLE core.notifications DROP COLUMN IF EXISTS ${col}`,
      );
    }
  }
}

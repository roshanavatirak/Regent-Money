/**
 * Notifications are stored encrypted, like transactions: the title, text and details of each
 * in-app notification (core.notifications) and each smart-alert log entry
 * (core.notification_log) are AES-256-GCM encrypted with the user's key (FieldCipherService).
 *
 * Plain columns keep only what the server must search or show without a key: the type, read and
 * resolved state, and the opaque SMS identity hashes of a duplicate review (so the same SMS is
 * asked about once). Amounts, merchants, card digits and budget numbers are only in the
 * encrypted columns.
 *
 * Rule for callers: save an entity as loaded (sealed) or after `sealNotification`; never save one
 * that `openNotification` returned.
 */
import type { FieldCipherService } from '../crypto/field-cipher.service';
import type { Notification } from './entities/notification.entity';
import type { NotificationLog } from './entities/notification-log.entity';

export const NOTIFICATION_TABLE = 'notifications';
export const NOTIFICATION_LOG_TABLE = 'notification_log';

/** Encrypted columns, added on startup and by migration EncryptNotifications1730000024000. */
export const NOTIFICATION_CIPHER_SCHEMA = [
  `ALTER TABLE core.notifications ADD COLUMN IF NOT EXISTS enc_title BYTEA`,
  `ALTER TABLE core.notifications ADD COLUMN IF NOT EXISTS enc_body BYTEA`,
  `ALTER TABLE core.notifications ADD COLUMN IF NOT EXISTS enc_payload BYTEA`,
  `ALTER TABLE core.notification_log ADD COLUMN IF NOT EXISTS enc_title BYTEA`,
  `ALTER TABLE core.notification_log ADD COLUMN IF NOT EXISTS enc_body BYTEA`,
  `ALTER TABLE core.notification_log ADD COLUMN IF NOT EXISTS enc_numbers BYTEA`,
];

/** Shown when a stored notification can't be decrypted (its key was destroyed). */
const UNREADABLE_TITLE = 'Notification';

/**
 * The part of a payload that stays readable: what it is and whether it was answered, plus the
 * SMS identity hashes findDuplicateReviews searches on. Never an amount, name or card number.
 */
export function payloadIndex(payload: any): Record<string, any> | null {
  if (!payload || typeof payload !== 'object') return null;
  const out: Record<string, any> = {};
  for (const k of ['action', 'source', 'resolved', 'decision']) {
    const v = payload[k];
    if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
  }
  const td = payload.transactionData;
  if (td && typeof td === 'object') {
    const ids: Record<string, string> = {};
    if (typeof td.smsId === 'string') ids.smsId = td.smsId;
    if (typeof td.contentId === 'string') ids.contentId = td.contentId;
    if (Object.keys(ids).length > 0) out.transactionData = ids;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * The full payload with what changed after sending (the answer to a review) from the readable
 * index. The index's own copy of the SMS ids is ignored: the full payload already has them.
 */
function withAnswer(full: any, index: any): any {
  const out = { ...(full || {}) };
  for (const [k, v] of Object.entries(index || {})) {
    if (k !== 'transactionData' || !full) out[k] = v;
  }
  return out;
}

const encJson = (
  cipher: FieldCipherService,
  userId: string,
  table: string,
  column: string,
  id: string,
  value: any,
) =>
  value == null
    ? Promise.resolve(null)
    : cipher.encryptText(userId, table, column, id, JSON.stringify(value));

/**
 * Encrypts title, text and payload into the enc_ columns and leaves only the readable index in
 * the plain ones. If encryption fails, the content is dropped rather than stored readable.
 */
export async function sealNotification(
  cipher: FieldCipherService,
  n: Notification,
): Promise<Notification> {
  const { userId, id } = n;
  const payload = n.payload ?? null;
  try {
    n.encTitle = await cipher.encryptText(
      userId,
      NOTIFICATION_TABLE,
      'title',
      id,
      n.title || '',
    );
    n.encBody = await cipher.encryptText(
      userId,
      NOTIFICATION_TABLE,
      'body',
      id,
      n.body || '',
    );
    n.encPayload = await encJson(
      cipher,
      userId,
      NOTIFICATION_TABLE,
      'payload',
      id,
      payload,
    );
  } catch {
    n.encTitle = null;
    n.encBody = null;
    n.encPayload = null;
  }
  n.title = '';
  n.body = '';
  n.payload = payloadIndex(payload);
  return n;
}

/**
 * A readable copy for the user: decrypted title, text and payload, with the plain index's
 * resolved/decision on top (they change after sending). Rows stored before encryption are
 * returned as they are.
 */
export async function openNotification(
  cipher: FieldCipherService,
  n: Notification,
): Promise<Notification> {
  const out = { ...n } as Notification;
  if (!n.encTitle) {
    // Stored before encryption (readable as is), or encryption failed and the content was dropped
    if (!out.title) out.title = UNREADABLE_TITLE;
    delete (out as any).encTitle;
    delete (out as any).encBody;
    delete (out as any).encPayload;
    return out;
  }
  try {
    out.title = await cipher.decryptText(
      n.userId,
      NOTIFICATION_TABLE,
      'title',
      n.id,
      n.encTitle,
    );
    out.body = n.encBody
      ? await cipher.decryptText(
          n.userId,
          NOTIFICATION_TABLE,
          'body',
          n.id,
          n.encBody,
        )
      : '';
    const full = n.encPayload
      ? JSON.parse(
          await cipher.decryptText(
            n.userId,
            NOTIFICATION_TABLE,
            'payload',
            n.id,
            n.encPayload,
          ),
        )
      : null;
    out.payload = full || n.payload ? withAnswer(full, n.payload) : null;
  } catch {
    out.title = UNREADABLE_TITLE;
    out.body = '';
    out.payload = n.payload ?? null;
  }
  delete (out as any).encTitle;
  delete (out as any).encBody;
  delete (out as any).encPayload;
  return out;
}

export async function sealLog(
  cipher: FieldCipherService,
  l: NotificationLog,
): Promise<NotificationLog> {
  try {
    l.encTitle = await cipher.encryptText(
      l.userId,
      NOTIFICATION_LOG_TABLE,
      'title',
      l.id,
      l.title || '',
    );
    l.encBody = await cipher.encryptText(
      l.userId,
      NOTIFICATION_LOG_TABLE,
      'body',
      l.id,
      l.body || '',
    );
    l.encNumbers = await encJson(
      cipher,
      l.userId,
      NOTIFICATION_LOG_TABLE,
      'numbers_used',
      l.id,
      l.numbersUsed,
    );
  } catch {
    l.encTitle = null;
    l.encBody = null;
    l.encNumbers = null;
  }
  l.title = '';
  l.body = '';
  l.numbersUsed = null;
  return l;
}

/** Decrypted body and numbers of a log entry (for not repeating a message); '' and null if unreadable. */
export async function openLog(
  cipher: FieldCipherService,
  l: NotificationLog,
): Promise<NotificationLog> {
  if (!l.encBody) return l;
  const out = { ...l } as NotificationLog;
  try {
    out.title = l.encTitle
      ? await cipher.decryptText(
          l.userId,
          NOTIFICATION_LOG_TABLE,
          'title',
          l.id,
          l.encTitle,
        )
      : '';
    out.body = await cipher.decryptText(
      l.userId,
      NOTIFICATION_LOG_TABLE,
      'body',
      l.id,
      l.encBody,
    );
    out.numbersUsed = l.encNumbers
      ? JSON.parse(
          await cipher.decryptText(
            l.userId,
            NOTIFICATION_LOG_TABLE,
            'numbers_used',
            l.id,
            l.encNumbers,
          ),
        )
      : null;
  } catch {
    out.title = '';
    out.body = '';
    out.numbersUsed = null;
  }
  return out;
}

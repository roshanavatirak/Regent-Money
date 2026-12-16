// src/utils/transactionSource.ts
//
// How a transaction reached the app, for the logo on its page. The server keeps it in
// `detectedFrom`; rows saved before that are told from their id and SMS identity, which say the
// kind but not which app or mailbox.

export type SourceKind = 'sms' | 'email' | 'app' | 'voice' | 'image' | 'statement' | 'manual';

export interface TransactionSource {
  kind: SourceKind;
  /** The app's Android package, when known. */
  app?: string;
  /** The mailbox the email was read from: "gmail" or "outlook". */
  mailbox?: string;
}

type SourceRow = {
  id?: string | null;
  detectedFrom?: string | null;
  smsId?: string | null;
  contentId?: string | null;
};

const PLAIN: readonly string[] = ['voice', 'image', 'statement', 'manual'];

/** Null when nothing says where the row came from. */
export function transactionSource(row: SourceRow | null | undefined): TransactionSource | null {
  if (!row) return null;
  const from = row.detectedFrom || '';
  if (from.startsWith('app:')) return { kind: 'app', app: from.slice(4) };
  if (from.startsWith('email:')) return { kind: 'email', mailbox: from.slice(6) };
  if (PLAIN.includes(from)) return { kind: from as SourceKind };

  const id = row.id || '';
  if (/^(tx|income)_notif_/.test(id)) return { kind: 'app' };
  if (/^(tx|income)_mail_/.test(id)) return { kind: 'email' };
  if (/^(tx|income)_sms_/.test(id)) return { kind: 'sms' };
  if (/^(tx|inc)_manual_/.test(id)) return { kind: 'manual' };

  // Older servers saved inbox re-scans through the statement import: the SMS identity tells them
  if (row.contentId || row.smsId?.startsWith('sms_')) return { kind: 'sms' };
  if (row.smsId?.startsWith('notif_')) return { kind: 'app' };
  if (row.smsId?.startsWith('mail_')) return { kind: 'email' };
  if (row.smsId === 'manual_entry') return { kind: 'manual' };
  // Photos and statements weren't told apart
  if (/^(tx|income)_ocr_/.test(id)) return { kind: 'statement' };
  return null;
}

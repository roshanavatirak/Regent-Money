/**
 * Decides what to do with a bank SMS against the ledger rows already stored for a user.
 *
 * One SMS is one money movement. Seeing the same SMS again (inbox re-scan, reinstall,
 * WorkManager retry) must be a silent no-op. A duplicate review is only for a *different*
 * SMS that looks like the same payment: same amount, same merchant, minutes apart.
 */

/** A legacy row and the SMS that created it are matched within this window (no stored identity). */
export const SAME_SMS_WINDOW_MS = 5 * 60_000;
/** Two distinct SMS this close together with the same amount and merchant may be a double payment. */
export const DUPLICATE_WINDOW_MS = 2 * 60_000;
/**
 * A payment-app notification and the bank SMS for the same payment arrive within this window
 * (the notification usually first, the SMS seconds to minutes later; sometimes the other way).
 */
export const NOTIF_SMS_WINDOW_MS = 10 * 60_000;

export interface SmsCandidate {
  amount: number;
  timestamp: number;
  merchant?: string | null;
  referenceId?: string | null;
  /** `ref_<referenceId>` when the SMS has a reference, otherwise the text hash. */
  smsId?: string | null;
  /** `sms_<hash>` of the message text alone. */
  contentId?: string | null;
  bankProfileId?: string | null;
}

export interface LedgerRow {
  id: string;
  amount: number | null;
  timestamp: number;
  smsId?: string | null;
  contentId?: string | null;
  /** Merchant for debits, source for credits. */
  party?: string | null;
  bankProfileId?: string | null;
  isDeleted: boolean;
  /** `notif_<hash>` of the payment-app notification matched to this row, if any. */
  notifId?: string | null;
}

export type SmsMatch =
  | { kind: 'same'; row: LedgerRow }
  | { kind: 'legacy'; row: LedgerRow }
  /** A row created from a payment notification, not yet confirmed by an SMS: the SMS completes it. */
  | { kind: 'merge'; row: LedgerRow }
  | { kind: 'duplicate'; row: LedgerRow }
  | { kind: 'new' };

const normalize = (s?: string | null): string => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const sameAmount = (rowAmount: number | null, amount: number): boolean =>
  rowAmount == null || isNaN(Number(rowAmount)) || Math.abs(Number(rowAmount) - amount) < 0.01;

const strictlySameAmount = (rowAmount: number | null, amount: number): boolean =>
  rowAmount != null && !isNaN(Number(rowAmount)) && Math.abs(Number(rowAmount) - amount) < 0.01;

const partyCompatible = (a?: string | null, b?: string | null): boolean => {
  const na = normalize(a);
  const nb = normalize(b);
  return !na || !nb || na === nb;
};

const bankCompatible = (a?: string | null, b?: string | null): boolean => !a || !b || a === b;

const cleanRef = (ref?: string | null): string | undefined => {
  const r = (ref || '').trim();
  return r ? r : undefined;
};

/** Every key a review notification for this SMS may be stored under. */
export function smsReviewKeys(item: SmsCandidate): string[] {
  const ref = cleanRef(item.referenceId);
  return Array.from(
    new Set([item.smsId, item.contentId, ref ? `ref_${ref}` : undefined].filter((k): k is string => !!k)),
  );
}

/**
 * Re-reading one SMS gives exactly the same bank sent time (live and inbox both use it, and it has
 * one-second precision). Two SMS with identical text sent a second or more apart are two payments.
 */
export const SAME_SMS_TIME_TOLERANCE_MS = 1000;

/** True when the stored identity says this row was created from exactly this SMS. */
export function isSameSms(row: LedgerRow, item: SmsCandidate): boolean {
  const ref = cleanRef(item.referenceId);
  if (ref && (row.smsId === `ref_${ref}` || row.smsId === ref)) return true;
  if (!sameAmount(row.amount, item.amount)) return false;
  const textMatches =
    (!!item.contentId && (row.contentId === item.contentId || row.smsId === item.contentId)) ||
    (!!item.smsId && row.smsId === item.smsId);
  if (!textMatches) return false;
  // Rows saved with a content_id store the exact sent time, so identical text at another second is
  // a different SMS. Older rows may hold a slightly different time: for them text alone decides.
  if (row.contentId) return Math.abs(Number(row.timestamp) - item.timestamp) < SAME_SMS_TIME_TOLERANCE_MS;
  return true;
}

/**
 * True when the row carries an identity that proves it came from a different SMS.
 * Only meaningful after `isSameSms` returned false.
 */
export function hasConflictingIdentity(row: LedgerRow, item: SmsCandidate): boolean {
  if (row.contentId) return true; // text hash known and it differs
  if (row.smsId && row.smsId.startsWith('sms_')) return true; // stored id is itself a text hash
  if (row.smsId && row.smsId.startsWith('ref_') && cleanRef(item.referenceId)) return true; // two different refs
  return false;
}

/**
 * Classifies one SMS. `claimed` holds rows already matched to another SMS in this batch,
 * so two SMS can never both resolve to the same legacy row.
 */
export function classifySms(rows: LedgerRow[], item: SmsCandidate, claimed: Set<string> = new Set()): SmsMatch {
  // 1. Exactly this SMS is already stored (live, earlier scan, confirmed or dismissed review).
  //    A notification row carrying this SMS's UPI reference hasn't had its SMS yet: complete it.
  const same = rows.find((row) => isSameSms(row, item));
  if (same) {
    const completes = isNotificationOnly(same) && !same.isDeleted && !claimed.has(same.id);
    return completes ? { kind: 'merge', row: same } : { kind: 'same', row: same };
  }

  // 1.5 The payment notification for this SMS arrived first. Names aren't compared: the app says
  //     "Sharma Tea Stall" where the bank says "SHARMATEA". Amount, time and account decide.
  const fromNotification = rows
    .filter(
      (row) =>
        !claimed.has(row.id) &&
        isNotificationOnly(row) &&
        strictlySameAmount(row.amount, item.amount) &&
        bankCompatible(row.bankProfileId, item.bankProfileId) &&
        !conflictingRefs(row, item) &&
        Math.abs(Number(row.timestamp) - item.timestamp) <= NOTIF_SMS_WINDOW_MS,
    )
    .sort((a, b) => Math.abs(Number(a.timestamp) - item.timestamp) - Math.abs(Number(b.timestamp) - item.timestamp))[0];
  // The user deleted it: its SMS is recognised but brings nothing back
  if (fromNotification) return fromNotification.isDeleted ? { kind: 'same', row: fromNotification } : { kind: 'merge', row: fromNotification };

  // 2. A row stored before SMS identities were saved (income, old confirms, parser drift).
  //    It is the same money movement when amount, merchant, bank and time all line up.
  const legacy = rows
    .filter(
      (row) =>
        !claimed.has(row.id) &&
        !hasConflictingIdentity(row, item) &&
        strictlySameAmount(row.amount, item.amount) &&
        partyCompatible(row.party, item.merchant) &&
        bankCompatible(row.bankProfileId, item.bankProfileId) &&
        Math.abs(Number(row.timestamp) - item.timestamp) <= SAME_SMS_WINDOW_MS,
    )
    .sort((a, b) => Math.abs(Number(a.timestamp) - item.timestamp) - Math.abs(Number(b.timestamp) - item.timestamp))[0];
  if (legacy) return { kind: 'legacy', row: legacy };

  // 3. A different SMS for the same amount and merchant within minutes: a possible double payment.
  const duplicate = rows.find(
    (row) =>
      !row.isDeleted &&
      strictlySameAmount(row.amount, item.amount) &&
      partyCompatible(row.party, item.merchant) &&
      bankCompatible(row.bankProfileId, item.bankProfileId) &&
      Math.abs(Number(row.timestamp) - item.timestamp) <= DUPLICATE_WINDOW_MS,
  );
  if (duplicate) return { kind: 'duplicate', row: duplicate };

  return { kind: 'new' };
}

/** Created from a payment notification and no SMS has been matched to it yet. */
export function isNotificationOnly(row: LedgerRow): boolean {
  if (!row.notifId) return false;
  const hasSmsText = (row.contentId || '').startsWith('sms_') || (row.smsId || '').startsWith('sms_');
  return !hasSmsText;
}

/** Both sides carry a UPI reference and they differ: two different payments. */
function conflictingRefs(row: LedgerRow, item: SmsCandidate): boolean {
  const ref = cleanRef(item.referenceId);
  return !!ref && !!row.smsId && row.smsId.startsWith('ref_') && row.smsId !== `ref_${ref}`;
}

/* ------------------------------------------------------------------------------------------ */
/* Payment-app notifications                                                                   */
/* ------------------------------------------------------------------------------------------ */

export interface NotificationCandidate {
  amount: number;
  timestamp: number;
  /** `notif_<hash>` computed on the phone from app + text + minute. */
  notifId: string;
  referenceId?: string | null;
  bankProfileId?: string | null;
}

export type NotificationMatch =
  /** This payment already has a notification (a retry, or a second app announcing it): nothing to do. */
  | { kind: 'same'; row: LedgerRow }
  /** Stored from the bank SMS (or entered by hand): attach the notification to it. */
  | { kind: 'attach'; row: LedgerRow }
  | { kind: 'new' };

/**
 * Classifies a payment-app notification against stored rows. Deleted rows count, so a payment
 * the user deleted is never brought back by its notification.
 */
export function classifyNotification(
  rows: LedgerRow[],
  item: NotificationCandidate,
  claimed: Set<string> = new Set(),
): NotificationMatch {
  // 1. Exactly this notification again (WorkManager retry)
  const same = rows.find((row) => row.notifId === item.notifId);
  if (same) return { kind: 'same', row: same };

  // 2. Same UPI reference: the SMS, or another app's notification, for this payment
  const ref = cleanRef(item.referenceId);
  if (ref) {
    const byRef = rows.find((row) => row.smsId === `ref_${ref}` || row.smsId === ref);
    if (byRef) return byRef.notifId ? { kind: 'same', row: byRef } : { kind: 'attach', row: byRef };
  }

  // 3. Same amount on a row with no notification yet, within minutes
  const near = rows
    .filter(
      (row) =>
        !row.notifId &&
        !claimed.has(row.id) &&
        strictlySameAmount(row.amount, item.amount) &&
        bankCompatible(row.bankProfileId, item.bankProfileId) &&
        !(ref && row.smsId && row.smsId.startsWith('ref_') && row.smsId !== `ref_${ref}`) &&
        Math.abs(Number(row.timestamp) - item.timestamp) <= NOTIF_SMS_WINDOW_MS,
    )
    .sort((a, b) => Math.abs(Number(a.timestamp) - item.timestamp) - Math.abs(Number(b.timestamp) - item.timestamp))[0];
  if (near) return { kind: 'attach', row: near };

  return { kind: 'new' };
}

/** 32-bit text hash, identical to the phone's (src/services/smsCatchupService.ts, SmsParser.kt). */
export function smsContentId(body: string): string {
  const clean = (body || '').replace(/\s+/g, ' ').trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash << 5) - hash + clean.charCodeAt(i);
    hash |= 0;
  }
  return `sms_${Math.abs(hash)}`;
}

/** True for ids that identify an SMS (as opposed to statement rows or old confirm markers). */
export const isSmsIdentity = (id?: string | null): id is string =>
  !!id && (id.startsWith('ref_') || id.startsWith('sms_'));

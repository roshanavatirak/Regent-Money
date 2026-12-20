/**
 * Scan & pay: the person scans a UPI QR in the app, the app hands the payment to a UPI app
 * (Google Pay, PhonePe...), and that app reports back. The app never moves money.
 *
 * The payment is stored like a payment-app notification (smsId `ref_<UPI ref>`), so the bank SMS
 * and the UPI app's own notification for it complete the same row instead of adding a second one.
 * The account is the person's pick, which can be wrong: the bank SMS has the final word.
 */

import type { LedgerRow } from './sms-dedupe.util';

/** Stands for Scan & pay in a row's `notif_seen` (markNotifSeen). */
export const SCAN_PAY_APP = 'regent.scanpay';

/** `notif_id` of a Scan & pay row: one per payment the phone started, so a retry is a no-op. */
export const scanPayNotifId = (clientId: string) => `scanpay_${clientId}`;

export const SCAN_PAY_CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** A UPI reference (RRN) is 12 digits; some apps send 6 to 20. Anything else is not one. */
export function cleanUpiRef(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const ref = value.trim();
  return /^\d{6,20}$/.test(ref) ? ref : undefined;
}

/** Saved by Scan & pay: its account is the person's pick, not the bank's word. */
export function isScanPayRow(row: Pick<LedgerRow, 'notifSeen'>): boolean {
  return (row.notifSeen || '').split(' ').some((e) => e.startsWith(`${SCAN_PAY_APP}=`));
}

/**
 * The bank SMS for a Scan & pay row names another of the person's accounts: the row moves there.
 * Only while no SMS has confirmed it yet, and only between two known accounts.
 */
export function smsMovesScanPay(row: LedgerRow, smsBankId: string | null | undefined): boolean {
  return !!smsBankId && !!row.bankProfileId && row.bankProfileId !== smsBankId && isScanPayRow(row);
}

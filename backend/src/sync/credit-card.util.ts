/**
 * Credit cards are core.bank_profiles rows with account_type 'Credit Card'. The balance is what
 * is owed, stored as a negative number, so totals of all accounts already net card dues out.
 * credit_limit and bill_due_day (day of the month, 1-31) are optional.
 */
export const CREDIT_CARD_ACCOUNT_TYPE = 'Credit Card';

/** True for a credit card account. */
export const isCreditCardAccount = (
  a?: { id?: string | null; accountType?: string | null; account_type?: string | null } | null,
): boolean =>
  !!a &&
  (String(a.accountType ?? a.account_type ?? '').toLowerCase() === 'credit card' || String(a.id || '').startsWith('cc_'));

/** A credit limit from the phone: a positive amount in rupees, or null. */
export const cleanCreditLimit = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(Math.min(n, 1e9) * 100) / 100 : null;
};

/** A card name from the phone ("Regalia Gold"): trimmed, at most 40 characters, or null. */
export const cleanCardName = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  return s || null;
};

/** A bill due day from the phone: 1-31, or null. */
export const cleanBillDueDay = (v: unknown): number | null => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= 31 ? n : null;
};

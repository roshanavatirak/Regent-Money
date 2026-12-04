/**
 * Global scan, step 1: which of the user's accounts (or Cash) each scanned row belongs to.
 *
 * The AI only reports what is printed (bank name, last 4 digits, card, UPI ID, "cash"); this
 * file decides, from the strongest clue down. It never guesses silently: a row with no clue
 * comes back with no account and the app asks the user.
 *
 *   high    digits / UPI ID / statement header match, written as cash, diary default, the
 *           user's own "always use" rule, or the account the user chose for the whole upload
 *   medium  bank name with one account there, usual account for this merchant, the user's
 *           only UPI-linked account, the user's only account (shown as a suggestion)
 *   none    the user picks
 */
import type { ScanAccountHint, ScanCounterpartyHint, ScanPaymentMode, ScanSourceType } from '../../ai/ai.service';

export interface MatchAccount {
  id: string;
  bankName: string;
  accountType?: string | null;
  accountNumberSuffix?: string | null;
  upiId?: string | null;
  debitCardSuffixes: string[];
  isCash: boolean;
}

export interface ScanRow {
  /** Stable id for this row in one upload ("f0r3": file 0, row 3). */
  key: string;
  fileIndex: number;
  type: 'debit' | 'credit';
  amount: number;
  date: string;
  time?: string | null;
  merchant: string;
  category?: string;
  referenceId?: string | null;
  balanceAfter?: number | null;
  account?: ScanAccountHint;
  counterparty?: ScanCounterpartyHint;
  paymentMode?: ScanPaymentMode;
  uncertain?: string[];
}

export interface FileContext {
  sourceType?: ScanSourceType;
  statementAccount?: { bankName: string | null; last4: string | null } | null;
}

export interface AccountRule {
  merchantNormalized: string;
  bankProfileId: string;
}

/** Past transactions, for "you usually pay Swiggy from HDFC". */
export interface HistoryEntry {
  bankProfileId: string | null;
  merchantNormalized: string;
  type: 'debit' | 'credit';
}

export type MatchConfidence = 'high' | 'medium' | 'none';
export type MatchReasonCode =
  | 'chosen'
  | 'account_digits'
  | 'card_digits'
  | 'upi_id'
  | 'statement_header'
  | 'cash_written'
  | 'diary_default'
  | 'rule'
  | 'only_at_bank'
  | 'upi_account'
  | 'history'
  | 'only_account'
  | 'none';

export interface AccountMatch {
  bankProfileId: string | null;
  confidence: MatchConfidence;
  reasonCode: MatchReasonCode;
  /** One short line the review screen shows under the account. */
  reason: string;
}

export const isCashAccount = (a: { id?: string | null; accountType?: string | null }) =>
  String(a.accountType || '').toLowerCase() === 'cash' || String(a.id || '').startsWith('cash_');

/** Same normalisation as user_merchant_tags, so rules line up. */
export const normalizeMerchant = (m: string | null | undefined) =>
  String(m || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const last4Of = (s: string | null | undefined) => {
  const d = String(s || '').replace(/[^0-9]/g, '');
  return d.length >= 4 ? d.slice(-4) : null;
};

/** Short bank keys, so "State Bank of India", "SBI" and "sbi bank" are the same bank. */
const BANK_ALIASES: Array<[string, RegExp]> = [
  ['sbi', /\b(sbi|state bank)\b/],
  ['hdfc', /\bhdfc\b/],
  ['icici', /\bicici\b/],
  ['axis', /\baxis\b/],
  ['kotak', /\bkotak\b/],
  ['pnb', /\b(pnb|punjab national)\b/],
  ['bob', /\b(bob|bank of baroda|baroda)\b/],
  ['canara', /\bcanara\b/],
  ['union', /\bunion bank\b/],
  ['boi', /\b(boi|bank of india)\b/],
  ['idfc', /\bidfc\b/],
  ['yes', /\byes bank\b/],
  ['indusind', /\bindusind\b/],
  ['federal', /\bfederal\b/],
  ['ippb', /\b(ippb|india post)\b/],
  ['au', /\bau small\b/],
  ['paytm_bank', /\bpaytm payments? bank\b/],
  ['airtel_bank', /\bairtel payments? bank\b/],
];
const UPI_APPS = /\b(gpay|google pay|phonepe|phone pe|paytm|bhim|cred|amazon pay|mobikwik|upi)\b/;

/** A bank's short key, `upi_app` for a UPI app name, or null when it names no bank. */
export const bankKey = (name: string | null | undefined): string | null => {
  const n = String(name || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return null;
  for (const [key, re] of BANK_ALIASES) if (re.test(n)) return key;
  if (UPI_APPS.test(n)) return 'upi_app';
  const core = n.replace(/\b(bank|ltd|limited|of|the|co|operative)\b/g, '').replace(/\s+/g, ' ').trim();
  return core || null;
};

const label = (a: MatchAccount) =>
  a.isCash ? 'Cash' : `${a.bankName}${a.accountNumberSuffix ? ` ••${last4Of(a.accountNumberSuffix) ?? a.accountNumberSuffix}` : ''}`;

const NONE: AccountMatch = {
  bankProfileId: null,
  confidence: 'none',
  reasonCode: 'none',
  reason: 'We couldn’t tell which account. Pick one.',
};

export interface MatchContext {
  accounts: MatchAccount[];
  rules?: AccountRule[];
  history?: HistoryEntry[];
  /** The user chose "all from one account" for this upload. */
  forcedAccountId?: string | null;
}

export function matchAccount(row: ScanRow, file: FileContext, ctx: MatchContext): AccountMatch {
  const accounts = ctx.accounts;
  const banks = accounts.filter((a) => !a.isCash);
  const cash = accounts.find((a) => a.isCash) || null;
  const hint = row.account;
  const handwritten = file.sourceType === 'handwritten';

  const forced = ctx.forcedAccountId ? accounts.find((a) => a.id === ctx.forcedAccountId) : undefined;
  if (forced) return { bankProfileId: forced.id, confidence: 'high', reasonCode: 'chosen', reason: 'You chose this account' };

  const hintBank = bankKey(hint?.bankName);
  const byDigits = (digits: string | null, pool: MatchAccount[]) => {
    if (!digits) return [];
    const hits = pool.filter((a) => last4Of(a.accountNumberSuffix) === digits);
    if (hits.length > 1 && hintBank) {
      const sameBank = hits.filter((a) => bankKey(a.bankName) === hintBank);
      if (sameBank.length) return sameBank;
    }
    return hits;
  };

  // 1. The account's own digits on screen
  const digitHits = byDigits(hint?.last4 ?? null, banks);
  if (digitHits.length === 1) {
    const a = digitHits[0];
    return { bankProfileId: a.id, confidence: 'high', reasonCode: 'account_digits', reason: `Screenshot shows account ••${hint!.last4}` };
  }

  // 2. Card digits (a debit card on the account, or a credit card saved as its own account)
  if (hint?.cardLast4) {
    const cardHits = banks.filter(
      (a) => a.debitCardSuffixes.includes(hint.cardLast4!) || last4Of(a.accountNumberSuffix) === hint.cardLast4,
    );
    if (cardHits.length === 1) {
      return { bankProfileId: cardHits[0].id, confidence: 'high', reasonCode: 'card_digits', reason: `Paid by card ••${hint.cardLast4}` };
    }
  }

  // 3. The user's own UPI ID
  if (hint?.upiId) {
    const upiHits = banks.filter((a) => a.upiId && a.upiId.trim().toLowerCase() === hint.upiId);
    if (upiHits.length === 1) {
      return { bankProfileId: upiHits[0].id, confidence: 'high', reasonCode: 'upi_id', reason: `Paid with your UPI ID ${hint.upiId}` };
    }
  }

  // 4. The statement or passbook header names the account
  const header = file.statementAccount;
  if (header?.last4) {
    const hits = banks.filter((a) => last4Of(a.accountNumberSuffix) === header.last4);
    const pick = hits.length > 1 ? hits.filter((a) => bankKey(a.bankName) === bankKey(header.bankName)) : hits;
    if (pick.length === 1) {
      return { bankProfileId: pick[0].id, confidence: 'high', reasonCode: 'statement_header', reason: `Statement for account ••${header.last4}` };
    }
  }

  // 5. Cash, written or implied
  if (cash && row.paymentMode === 'cash') {
    return { bankProfileId: cash.id, confidence: 'high', reasonCode: 'cash_written', reason: handwritten ? 'Written as cash' : 'Paid in cash' };
  }
  if (cash && handwritten && !hintBank && (!row.paymentMode || row.paymentMode === 'unknown')) {
    return { bankProfileId: cash.id, confidence: 'high', reasonCode: 'diary_default', reason: 'Diary entry with no bank written' };
  }

  // 6. The user's own "always use this account for <merchant>"
  const merchantNorm = normalizeMerchant(row.merchant);
  const rule = merchantNorm ? ctx.rules?.find((r) => r.merchantNormalized === merchantNorm) : undefined;
  const ruleAccount = rule ? accounts.find((a) => a.id === rule.bankProfileId) : undefined;
  if (ruleAccount) {
    return { bankProfileId: ruleAccount.id, confidence: 'high', reasonCode: 'rule', reason: `You always use this for ${row.merchant}` };
  }

  // 7. Only a bank name: fine when the user has one account there
  const nameKey = hintBank && hintBank !== 'upi_app' ? hintBank : bankKey(header?.bankName);
  let pool = banks;
  if (nameKey && nameKey !== 'upi_app') {
    const atBank = banks.filter((a) => bankKey(a.bankName) === nameKey);
    if (atBank.length === 1) {
      return { bankProfileId: atBank[0].id, confidence: 'medium', reasonCode: 'only_at_bank', reason: `Your only ${atBank[0].bankName} account` };
    }
    if (atBank.length > 1) pool = atBank;
  }

  // 8. Paid by UPI app with no bank shown: the user's one UPI-linked account
  if (hintBank === 'upi_app' || row.paymentMode === 'upi') {
    const upiLinked = pool.filter((a) => !!a.upiId);
    if (upiLinked.length === 1) {
      return { bankProfileId: upiLinked[0].id, confidence: 'medium', reasonCode: 'upi_account', reason: 'Your UPI-linked account' };
    }
  }

  // 9. Where this merchant is usually paid from (or paid into)
  if (merchantNorm && ctx.history?.length) {
    const counts = new Map<string, number>();
    let total = 0;
    for (const h of ctx.history) {
      if (!h.bankProfileId || h.type !== row.type || h.merchantNormalized !== merchantNorm) continue;
      if (!pool.some((a) => a.id === h.bankProfileId) && !(cash && h.bankProfileId === cash.id)) continue;
      counts.set(h.bankProfileId, (counts.get(h.bankProfileId) || 0) + 1);
      total++;
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 2 && top[1] / total >= 0.6) {
      const a = accounts.find((x) => x.id === top[0])!;
      const verb = row.type === 'debit' ? 'paid' : 'received';
      return {
        bankProfileId: a.id,
        confidence: 'medium',
        reasonCode: 'history',
        reason: `You ${verb} ${row.merchant} ${row.type === 'debit' ? 'from' : 'in'} ${label(a)} the last ${top[1]} times`,
      };
    }
  }

  // 10. The user has only one bank account (not for diary pages, where cash is the default)
  if (!handwritten && banks.length === 1 && pool === banks) {
    return { bankProfileId: banks[0].id, confidence: 'medium', reasonCode: 'only_account', reason: 'Your only bank account' };
  }

  return NONE;
}

/* ------------------------------------------------------------------ */
/* Already saved? (SMS or an earlier upload)                           */
/* ------------------------------------------------------------------ */

export interface ExistingRecord {
  id: string;
  kind: 'debit' | 'credit';
  bankProfileId: string | null;
  amount: number;
  timestamp: number;
  /** The bank reference when known (stored as smsId "ref_<ref>"). */
  referenceId: string | null;
  merchantNormalized: string;
  category?: string | null;
  transferGroupId?: string | null;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** The row's moment, read as Indian time (what the screen shows). null time = midday. */
export const rowEpoch = (row: Pick<ScanRow, 'date' | 'time'>): number | null => {
  const d = String(row.date || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!d) return null;
  const t = String(row.time || '').match(/^(\d{1,2}):(\d{2})/);
  const h = t ? +t[1] : 12;
  const m = t ? +t[2] : 0;
  return Date.UTC(+d[1], +d[2] - 1, +d[3], h, m) - IST_OFFSET_MS;
};

const istDay = (ms: number) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);

export const sameMoment = (row: ScanRow, otherMs: number, windowMs = 10 * 60 * 1000) => {
  const ms = rowEpoch(row);
  if (ms == null || !otherMs) return false;
  if (!row.time) return istDay(otherMs) === row.date.slice(0, 10);
  return Math.abs(ms - otherMs) <= windowMs;
};

/** An existing record in the same account that is this row (same reference, or same amount, day and name). */
export function findDuplicate(row: ScanRow, accountId: string | null, existing: ExistingRecord[]): ExistingRecord | null {
  if (!accountId) return null;
  const ref = row.referenceId ? String(row.referenceId).trim() : '';
  const merchant = normalizeMerchant(row.merchant).replace(/\s/g, '');
  for (const e of existing) {
    if (e.bankProfileId !== accountId || e.kind !== row.type) continue;
    if (Math.abs(e.amount - row.amount) >= 0.01) continue;
    if (ref && e.referenceId) {
      if (e.referenceId === ref) return e;
      continue;
    }
    const em = e.merchantNormalized.replace(/\s/g, '');
    if (merchant && em && merchant !== em) continue;
    if (sameMoment(row, e.timestamp, 2 * 60 * 1000)) return e;
  }
  return null;
}

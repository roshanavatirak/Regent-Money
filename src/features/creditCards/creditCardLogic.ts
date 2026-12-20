// Credit cards: rules that need no network, so they are tested on their own.
//
// A credit card is a bank-profile row on the server with account type 'Credit Card'. Its balance
// is what is owed, stored as a NEGATIVE number (a ₹5,000 bill is -5000), so any total of all
// accounts already nets card dues out. The phone keeps cards out of the bank store (like PF):
// no bank list, account picker, budget or SMS matcher sees them.

import { shortFor } from './issuers';

export const CREDIT_CARD_ACCOUNT_TYPE = 'Credit Card';
export const CREDIT_CARD_ID_PREFIX = 'cc_';

export interface CreditCardLike {
  id?: string | null;
  accountType?: string | null;
  bankName?: string | null;
  currentBalance?: number | string | null;
  creditLimit?: number | null;
  billDueDay?: number | null;
  cardName?: string | null;
}

/** True for a credit card account. */
export const isCreditCardProfile = (b?: { id?: string | null; accountType?: string | null } | null): boolean =>
  !!b &&
  (String(b.accountType || '').toLowerCase() === 'credit card' || String(b.id || '').startsWith(CREDIT_CARD_ID_PREFIX));

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** What is owed on one card, in rupees. Never below 0 (a card in credit owes nothing). */
export const owedOn = (c: CreditCardLike): number => round2(Math.max(0, -(Number(c.currentBalance) || 0)));

/** What is owed across cards. */
export const totalOwed = (cards: CreditCardLike[]): number => round2(cards.reduce((s, c) => s + owedOn(c), 0));

/** Sum of the limits that are known, or 0 when none is. */
export const totalLimit = (cards: CreditCardLike[]): number =>
  round2(cards.reduce((s, c) => s + (Number(c.creditLimit) > 0 ? Number(c.creditLimit) : 0), 0));

/**
 * Share of the known limits in use, 0-100, or null when no card has a limit. Only cards with a
 * limit count, so a card without one doesn't make the share look smaller than it is.
 */
export const limitUsedPercent = (cards: CreditCardLike[]): number | null => {
  const withLimit = cards.filter((c) => Number(c.creditLimit) > 0);
  const limit = totalLimit(withLimit);
  if (limit <= 0) return null;
  return Math.min(100, Math.round((totalOwed(withLimit) / limit) * 100));
};

/** Stored balance for an amount owed: owing ₹5,000 is stored as -5000. */
export const balanceForOwed = (owed: number): number => round2(-Math.max(0, Number(owed) || 0));

/** A card name as typed: trimmed, single-spaced, at most 40 characters, or null. */
export const cleanCardName = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  return s || null;
};

const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A card's own name without the words that only repeat the bank or say "card": "Axis Bank NEO
 * Card" on Axis is "NEO", "Slice RuPay Credit Card" on Slice is "RuPay". Null when nothing is left.
 */
export const cardNameCore = (c: { bankName?: string | null; cardName?: string | null }): string | null => {
  let s = cleanCardName(c.cardName);
  if (!s) return null;
  const bankWords = [String(c.bankName || ''), shortFor(String(c.bankName || ''))]
    .join(' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !/^(of|the|and)$/i.test(w));
  s = s.replace(/\b[\w&.-]+\s+bank\b/gi, ' ').replace(/\bbank\b/gi, ' ');
  for (const w of bankWords) s = s.replace(new RegExp(`(^|\\s)${escapeRe(w)}(?=\\s|$)`, 'gi'), ' ');
  s = s.replace(/\b(credit\s+)?card\s*$/i, ' ').replace(/\s+/g, ' ').trim();
  return s || null;
};

/**
 * How a card is named in lists: "HDFC Regalia Gold", "Axis NEO". Cards added before names (or whose
 * name only repeats the bank) show the bank, as they always did.
 */
export const cardLabel = (c: { bankName?: string | null; cardName?: string | null }): string => {
  const bank = String(c.bankName || '').trim();
  const core = cardNameCore(c);
  return core ? `${shortFor(bank) || bank} ${core}`.trim() : bank;
};

/** True when a card matches what was typed in search: its name, bank or last 4 digits. */
export const cardMatches = (
  c: { bankName?: string | null; cardName?: string | null; accountNumberSuffix?: string | null },
  query: string,
): boolean => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [cardLabel(c), c.bankName, c.cardName, c.accountNumberSuffix].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => text.includes(w));
};

/** A due day as typed: 1-31, or null. */
export const cleanDueDay = (v: unknown): number | null => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= 31 ? n : null;
};

/**
 * The next date a bill falls due, for a day of the month. Today counts. A day past the end of a
 * month (31 in February) falls on that month's last day.
 */
export function nextDueDate(dueDay: number, now: Date = new Date()): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const onMonth = (y: number, m: number) => {
    const last = new Date(y, m + 1, 0).getDate();
    return new Date(y, m, Math.min(dueDay, last));
  };
  const thisMonth = onMonth(today.getFullYear(), today.getMonth());
  return thisMonth >= today ? thisMonth : onMonth(today.getFullYear(), today.getMonth() + 1);
}

/** Whole days from today to a date (0 = today). */
export const daysUntil = (date: Date, now: Date = new Date()): number => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((date.getTime() - today.getTime()) / 86400000);
};

export interface NextBill<T extends CreditCardLike = CreditCardLike> {
  card: T;
  date: Date;
  days: number;
  owed: number;
}

/** The soonest bill among cards that owe something and have a due day, or null. */
export function nextBill<T extends CreditCardLike>(cards: T[], now: Date = new Date()): NextBill<T> | null {
  let best: NextBill<T> | null = null;
  for (const card of cards) {
    const day = cleanDueDay(card.billDueDay);
    const owed = owedOn(card);
    if (!day || owed <= 0) continue;
    const date = nextDueDate(day, now);
    if (!best || date < best.date) best = { card, date, days: daysUntil(date, now), owed };
  }
  return best;
}

/** "today", "tomorrow", "in 4 days". */
export const dueInWords = (days: number): string =>
  days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;

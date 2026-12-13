// EPFO SMS on the phone (docs/plans/pf-account.md, Phase 2). Only pure imports, so it stays easy to test.
//
// Only EPFO's own header is read, by a native method that returns nothing else (Sms.listEpfo).
// The text never leaves the phone: only the month, the amount and the balance are sent.
//
// The wording below is from memory of real alerts and is NOT confirmed (see the plan's
// "verify" notes). The parser is kept loose on purpose and reads numbers by their labels, so a
// small wording change still works; anything it can't read is ignored, never guessed.

import { pfRules } from './pfRules';

/** EPFO's DLT headers. Only `EPFOHO` is confirmed (PIB); add others once a real message shows them. */
export const EPFO_SENDERS = ['EPFOHO'];
/** The current headers: the server's list when it has arrived (pfRules), else the one above. */
const senders = () => pfRules().epfoSenders ?? EPFO_SENDERS;

/** "VM-EPFOHO" / "JD-EPFOHO-S" / "EPFOHO" → true. Phone numbers never match. */
export function isEpfoSender(address: string | null | undefined): boolean {
  const upper = String(address || '').toUpperCase().trim();
  if (!upper || /^\+?[\d\s-]+$/.test(upper)) return false;
  const parts = upper.split('-');
  const core = (parts.length >= 2 ? parts[1] : parts[0]).replace(/[^A-Z0-9]/g, '');
  return senders().includes(core);
}

export interface EpfoSmsFacts {
  /** `YYYY-MM` the money is for. */
  dueMonth: string | null;
  /** Total put in for that month, as the SMS states it. */
  contribution: number | null;
  /** Passbook balance the SMS reports (savings; pension is not part of it). */
  balance: number | null;
  /** Last 4 digits of the masked UAN / member ID in the SMS, when there are any. */
  tail: string | null;
}

const toAmount = (s: string | undefined) => {
  if (!s) return null;
  const n = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 && n < 1e9 ? Math.round(n * 100) / 100 : null;
};

const AMOUNT = '(?:rs\\.?|inr|₹)\\s*([0-9][0-9,]*(?:\\.\\d{1,2})?)';

/** `MMYYYY`, `MM/YYYY`, `MM-YYYY`, `YYYYMM` or `Mon-YYYY` → `YYYY-MM`. */
export function readDueMonth(raw: string | null | undefined): string | null {
  const s = String(raw || '').trim();
  const ok = (y: number, m: number) => (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 ? `${y}-${String(m).padStart(2, '0')}` : null);
  // "122026" is December 2026 and "202612" is too: only one reading gives a real month
  let m = /^(\d{2})[\/-]?(\d{4})$/.exec(s);
  const monthFirst = m ? ok(Number(m[2]), Number(m[1])) : null;
  if (monthFirst) return monthFirst;
  m = /^(\d{4})[\/-]?(\d{2})$/.exec(s);
  if (m) return ok(Number(m[1]), Number(m[2]));
  m = /^([a-z]{3})[a-z]*[\s\/-]*(\d{4})$/i.exec(s);
  if (m) {
    const i = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].toLowerCase());
    return i >= 0 ? ok(Number(m[2]), i + 1) : null;
  }
  return null;
}

/** Messages that are about something else (KYC, claims, login, OTP) are never read. */
const NOT_A_CREDIT = /\b(otp|one time password|kyc|claim|settle|password|login|aadhaar|seeded|approved|rejected|grievance)\b/i;

/**
 * Reads a contribution-credit SMS. Null unless it names a contribution for a due month that
 * EPFO says was received; a balance alone (no contribution) is null too, for now.
 */
export function parseEpfoSms(body: string | null | undefined): EpfoSmsFacts | null {
  const text = String(body || '').replace(/\s+/g, ' ').trim();
  if (!text || NOT_A_CREDIT.test(text)) return null;
  if (!/contribution/i.test(text) || !/(received|credited|deposited)/i.test(text)) return null;

  const contribution = toAmount(new RegExp(`contribution\\s*(?:of|amount)?\\s*:?\\s*${AMOUNT}`, 'i').exec(text)?.[1]);
  const dueRaw = /due[\s-]*month\s*(?:of|:)?\s*([0-9]{6}|[0-9]{2}[\/-][0-9]{4}|[0-9]{4}[\/-][0-9]{2}|[a-z]{3,9}[\s\/-]*[0-9]{4})/i.exec(text)?.[1];
  const dueMonth = readDueMonth(dueRaw);
  if (!contribution || !dueMonth) return null;

  const balance = toAmount(new RegExp(`balance.{0,80}?${AMOUNT}`, 'i').exec(text)?.[1]);
  // "XXXXXXXX1234" or "xxxx1234": the visible tail of a masked number
  const tail = /[x*]{3,}\s*(\d{4})\b/i.exec(text)?.[1] ?? null;
  return { dueMonth, contribution, balance, tail };
}

/** A message for another person's PF (a family member on the same phone) is left alone. */
export function isForThisAccount(facts: Pick<EpfoSmsFacts, 'tail'>, uanLast4: string | null | undefined): boolean {
  if (!facts.tail || !uanLast4) return true;
  return facts.tail === uanLast4;
}

/**
 * EPFO's reply to "Check balance" (SMS or missed call) and similar balance messages. Reads
 * the savings balance: a stated EPF balance, or your share plus the company share when the
 * message lists them. Pension is never part of it. Null for anything else.
 */
export function parseEpfoBalance(body: string | null | undefined): { balance: number; tail: string | null } | null {
  const text = String(body || '').replace(/\s+/g, ' ').trim();
  if (!text || /\b(otp|one time password|password)\b/i.test(text)) return null;
  if (!/balance/i.test(text)) return null;
  const tail = /[x*]{3,}\s*(\d{4})\b/i.exec(text)?.[1] ?? null;

  // "EE AMT: Rs 4,168 ER AMT: Rs 1,274" or "Employee share Rs ... Employer share Rs ..."
  const ee = toAmount(new RegExp(`\\b(?:ee|employee)(?:\\s*(?:share|amt|amount))?\\s*:?\\s*${AMOUNT}`, 'i').exec(text)?.[1]);
  const er = toAmount(new RegExp(`\\b(?:er|employer)(?:\\s*(?:share|amt|amount))?\\s*:?\\s*${AMOUNT}`, 'i').exec(text)?.[1]);
  if (ee != null && er != null) return { balance: Math.round((ee + er) * 100) / 100, tail };

  const stated = toAmount(new RegExp(`(?:epf|pf)?\\s*balance.{0,40}?${AMOUNT}`, 'i').exec(text)?.[1]);
  return stated != null && stated > 0 ? { balance: stated, tail } : null;
}

/** EPFO's balance-by-SMS number and the text to send (from the registered mobile). */
export const EPFO_BALANCE_SMS = { to: '7738299899', body: 'EPFOHO UAN ENG' };
/** Where "Check balance" sends to: the server's copy when it has arrived. */
export const balanceSms = () => pfRules().balanceSms ?? EPFO_BALANCE_SMS;

/**
 * An EPFO message that is about money (a credit, a balance) — the kind the parsers above should
 * read. When one of these isn't read, EPFO's wording may have changed: it is counted, never sent.
 * OTP, KYC, claim status and login messages are not about money here.
 */
export function looksLikeEpfoMoney(body: string | null | undefined): boolean {
  const text = String(body || '');
  if (!text.trim() || NOT_A_CREDIT.test(text)) return false;
  return /(contribution|balance|passbook|credited|deposited|received)/i.test(text) && /(rs\.?|inr|₹)\s*[0-9]/i.test(text);
}

/**
 * PF account rules that need no database (docs/plans/pf-account.md). Kept pure so they are
 * tested on their own and the phone can mirror them.
 */

import { ceilingFor } from './pf-rules';

export const PF_ACCOUNT_TYPE = 'PF';
export const PF_BANK_NAME = 'EPF';
export const PF_KINDS = ['opening', 'contribution', 'interest', 'withdrawal'] as const;
export type PfKind = (typeof PF_KINDS)[number];

/** The PF account's id: one per user. */
export const pfAccountId = (userId: string) => `pf_${userId}`;

/** True for the PF account (account type 'PF', or an id made by pfAccountId). */
export const isPfAccount = (a?: { id?: string | null; accountType?: string | null; account_type?: string | null } | null): boolean =>
  !!a && (String(a.accountType ?? a.account_type ?? '').toLowerCase() === 'pf' || String(a.id || '').startsWith('pf_'));

/** What one entry holds. Every amount is in rupees and never negative. */
export interface PfAmounts {
  /** Your share (contribution or opening). */
  you: number;
  /** The company's share that goes to savings (not pension). */
  company: number;
  /** Pension part (EPS). */
  pension: number;
  /** Interest added, or money taken out (interest / withdrawal entries). */
  amount: number;
  /** Salary the month's PF was worked out on, if known. */
  salary: number | null;
}

export interface PfEntryLike extends PfAmounts {
  kind: PfKind;
}

export interface PfTotals {
  you: number;
  company: number;
  interest: number;
  withdrawn: number;
  /** Savings: yours, can be withdrawn under EPFO rules. This is the account balance. */
  savings: number;
  /** Pension (EPS): paid after 58, not part of the balance. */
  pension: number;
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const money = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v.replace(/[,₹\s]/g, '')) : Number(v);
  return Number.isFinite(n) && n > 0 ? round2(Math.min(n, 1e9)) : 0;
};

/** Cleans an entry's amounts for its kind: fields a kind doesn't use are zero. */
export function normaliseAmounts(kind: PfKind, input: Partial<Record<keyof PfAmounts, unknown>>): PfAmounts {
  const salary = money(input.salary);
  const base: PfAmounts = { you: 0, company: 0, pension: 0, amount: 0, salary: salary > 0 ? salary : null };
  if (kind === 'opening' || kind === 'contribution') {
    return { ...base, you: money(input.you), company: money(input.company), pension: money(input.pension) };
  }
  return { ...base, amount: money(input.amount) };
}

/** True when the entry moves nothing (rejected on save). */
export const isEmptyEntry = (a: PfAmounts) => a.you + a.company + a.pension + a.amount <= 0;

export function pfTotals(entries: PfEntryLike[]): PfTotals {
  let you = 0;
  let company = 0;
  let pension = 0;
  let interest = 0;
  let withdrawn = 0;
  for (const e of entries) {
    if (e.kind === 'opening' || e.kind === 'contribution') {
      you += e.you;
      company += e.company;
      pension += e.pension;
    } else if (e.kind === 'interest') {
      interest += e.amount;
    } else if (e.kind === 'withdrawal') {
      withdrawn += e.amount;
    }
  }
  return {
    you: round2(you),
    company: round2(company),
    interest: round2(interest),
    withdrawn: round2(withdrawn),
    savings: round2(you + company + interest - withdrawn),
    pension: round2(pension),
  };
}

/** `YYYY-MM` for a month, or null. Accepts `YYYY-MM` and EPFO's `YYYYMM` (passbook "Due-Month"). */
export function dueMonthOf(v: unknown): string | null {
  const s = String(v ?? '').trim();
  const m = /^(\d{4})-?(\d{2})$/.exec(s);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 1952 || year > 2100 || month < 1 || month > 12) return null;
  return `${m[1]}-${m[2]}`;
}

/** Last 4 digits of a PF number (UAN), from whatever the user typed; null if not 4 digits. */
export function uanLast4(v: unknown): string | null {
  const digits = String(v ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/**
 * Wage ceiling for the pension part by due month (`YYYY-MM`): ₹15,000 until 16 Sep 2026,
 * ₹25,000 from 17 Sep 2026 (reported; verify against the Gazette). September 2026 is split by days.
 * Same rule as the phone's src/features/pf/pfLogic.ts.
 */
export function pensionCeiling(dueMonth: string): number {
  return ceilingFor(dueMonth);
}

/**
 * Splits a month's total (your 12% + the company's 12%, as an EPFO SMS states it) into
 * your share, the company's savings share and pension. With an earlier month to go by, its
 * proportions are used (they carry the user's real rule, e.g. the higher-pension option);
 * otherwise the standard rule from the salary the total implies.
 */
export function splitTotal(total: number, dueMonth: string, previous?: { you: number; company: number; pension: number } | null) {
  const t = Math.max(0, Number(total) || 0);
  const round = (n: number) => Math.round(n * 100) / 100;
  const prevSum = previous ? previous.you + previous.company + previous.pension : 0;
  if (previous && prevSum > 0 && previous.you > 0) {
    const you = round((t * previous.you) / prevSum);
    const pension = round((t * previous.pension) / prevSum);
    return { you, pension, company: round(t - you - pension) };
  }
  const you = round(t / 2);
  const salary = you / 0.12;
  const pension = Math.min(Math.round(Math.min(salary, pensionCeiling(dueMonth)) * 0.0833), you);
  return { you, pension, company: round(t - you - pension) };
}

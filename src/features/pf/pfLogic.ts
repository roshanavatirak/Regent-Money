// PF account rules for the phone (docs/plans/pf-account.md). No imports: the store uses
// isPfProfile, and these stay easy to test. The server works out the same totals in
// backend/src/sync/pf/pf.util.ts; its numbers win.

import { ceilingFor, fyLabelOf, pfRules, rateFor } from './pfRules';

export const PF_ACCOUNT_TYPE = 'PF';
export const PENSION_AGE = 58;

/** True for the PF account (account type 'PF', or an id made for it by the server). */
export const isPfProfile = (b?: { id?: string | null; accountType?: string | null } | null): boolean =>
  !!b && (String(b.accountType || '').toLowerCase() === 'pf' || String(b.id || '').startsWith('pf_'));

export type PfKind = 'opening' | 'contribution' | 'interest' | 'withdrawal';

export interface PfEntry {
  id: string;
  kind: PfKind;
  /** `YYYY-MM`. */
  dueMonth: string | null;
  postedAt: number;
  source: string;
  you: number;
  company: number;
  pension: number;
  amount: number;
  salary: number | null;
}

export interface PfTotals {
  you: number;
  company: number;
  interest: number;
  withdrawn: number;
  savings: number;
  pension: number;
}

export interface PfAccount {
  id: string;
  uanLast4: string | null;
  employer: string | null;
  age: number | null;
  createdAt: number;
  /** What EPFO's own SMS last said the savings are. */
  epfo?: { balance: number; at: number } | null;
  totals: PfTotals;
  entries: PfEntry[];
}

/**
 * EPFO's balance, when it differs from the savings here by ₹1 or more and is not older than
 * the newest month or change here (an older SMS can't know about it). Null otherwise.
 */
export function epfoGap(account: Pick<PfAccount, 'epfo' | 'totals' | 'entries'> | null): { balance: number; gap: number; at: number } | null {
  const e = account?.epfo;
  if (!account || !e) return null;
  const newest = Math.max(0, ...account.entries.filter((x) => x.kind !== 'opening').map((x) => x.postedAt));
  if (e.at < newest) return null;
  const gap = Math.round((e.balance - account.totals.savings) * 100) / 100;
  return Math.abs(gap) >= 1 ? { balance: e.balance, gap, at: e.at } : null;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const inr = (n: number) => `₹${Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-IN')}`;

export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** 'December 2026' for '2026-12'. */
export function monthLabel(key: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
}

/** 'Dec' for '2026-12'. */
export const monthShort = (key: string | null | undefined) => monthLabel(key).slice(0, 3);

/** The month before or after `key` ('2026-12' + 1 = '2027-01'). */
export function shiftMonth(key: string, by: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return monthKey(d);
}

/** Savings put in each month: your share plus the company's (pension kept apart). */
export const savedIn = (e: PfEntry) => e.you + e.company;

/**
 * Wage ceiling for the pension part, by month. ₹15,000 until 16 Sep 2026, ₹25,000 from
 * 17 Sep 2026 (reported, to verify against the Gazette: see the plan). September 2026 is split by days.
 */
export function pensionCeiling(dueMonth: string): number {
  return ceilingFor(dueMonth);
}

/**
 * The usual split of a month's PF from the salary it is worked out on (basic + DA):
 * you 12%; the company 12%, of which 8.33% up to the ceiling goes to pension and the rest to savings.
 */
export function splitFromSalary(salary: number, dueMonth: string): { you: number; company: number; pension: number } {
  const s = Math.max(0, Number(salary) || 0);
  const you = Math.round(s * 0.12);
  const pension = Math.min(Math.round(Math.min(s, pensionCeiling(dueMonth)) * 0.0833), you);
  return { you, company: you - pension, pension };
}

/** April to March of the financial year `now` is in, as `YYYY-MM`. */
export function financialYear(now: Date): string[] {
  const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return Array.from({ length: 12 }, (_, i) => monthKey(new Date(startYear, 3 + i, 1)));
}

export type StripState = 'added' | 'missing' | 'future' | 'before';

/**
 * One dot per month of this financial year: added (a contribution is saved), missing (a past
 * month with none, since the first one), future, or before (ahead of the first contribution).
 */
export function yearStrip(entries: PfEntry[], now: Date): { key: string; letter: string; state: StripState }[] {
  const months = new Set(entries.filter((e) => e.kind === 'contribution' && e.dueMonth).map((e) => e.dueMonth as string));
  const sorted = [...months].sort();
  const first = sorted[0];
  const latest = sorted[sorted.length - 1];
  return financialYear(now).map((key) => {
    const letter = MONTHS[Number(key.slice(5)) - 1][0];
    if (months.has(key)) return { key, letter, state: 'added' };
    if (!first || key < first) return { key, letter, state: 'before' };
    // Missing only when a later month has come and this one hasn't; after the latest, still to come
    if (key < latest) return { key, letter, state: 'missing' };
    return { key, letter, state: 'future' };
  });
}

/** Interest added this financial year (shown as "extra"). */
export function interestThisYear(entries: PfEntry[], now: Date): number {
  const fy = financialYear(now);
  const start = new Date(Number(fy[0].slice(0, 4)), 3, 1).getTime();
  return entries.filter((e) => e.kind === 'interest' && e.postedAt >= start).reduce((s, e) => s + e.amount, 0);
}

/** Where the user is on the way to 58: 0–1 from age 18, and the years left. */
export function pensionProgress(age: number | null | undefined): { share: number; yearsLeft: number } | null {
  if (!age || !Number.isFinite(age)) return null;
  const a = Math.min(Math.max(age, 18), PENSION_AGE);
  return { share: (a - 18) / (PENSION_AGE - 18), yearsLeft: PENSION_AGE - a };
}

/** Newest first: months by due month, other entries by date. */
export function sortEntries(entries: PfEntry[]): PfEntry[] {
  const keyOf = (e: PfEntry) => (e.kind === 'contribution' && e.dueMonth ? `${e.dueMonth}-99` : monthKey(new Date(e.postedAt)) + '-00');
  return [...entries].sort((a, b) => (keyOf(b) === keyOf(a) ? b.postedAt - a.postedAt : keyOf(b) < keyOf(a) ? -1 : 1));
}

/**
 * Interest rate EPFO declared for the last year (8.25% for 2025-26). A year's rate is declared
 * late, so the last one stands in until then. Update when EPFO declares 2026-27.
 */
export const PF_RATE = 0.0825;
/** This financial year's rate from the rules (the server's copy when it has arrived). */
export const rateThisYear = (now: Date) => rateFor(fyLabelOf(now));

/**
 * Interest this financial year will add by 31 March (credited later, usually June to August).
 * EPFO's way: each month earns rate ÷ 12 on the balance at its start. A month's contribution
 * starts earning the month after its due month; the balance typed in at setup earns from the
 * month after it was added (or from April); money taken out stops earning from its month.
 * Months still to come add nothing here, so the figure only grows as months arrive.
 */
export function interestEstimate(entries: PfEntry[], now: Date, rate = rateThisYear(now)): number {
  const months = financialYear(now);
  const start = (e: PfEntry): string | null => {
    if (e.kind === 'contribution') return e.dueMonth ? shiftMonth(e.dueMonth, 1) : null;
    if (e.kind === 'opening' || e.kind === 'withdrawal') {
      const k = monthKey(new Date(e.postedAt));
      return e.kind === 'opening' ? shiftMonth(k, 1) : k;
    }
    return null; // interest already credited is from earlier years' rate; left out of the base
  };
  let total = 0;
  for (const m of months) {
    let base = 0;
    for (const e of entries) {
      const s = start(e);
      if (!s || s > m) continue;
      if (e.kind === 'withdrawal') base -= e.amount;
      else base += e.you + e.company;
    }
    if (base > 0) total += (base * rate) / 12;
  }
  return Math.round(total);
}

/** Rule 9D: yearly limit on your own contributions whose interest stays tax-free (company pays in). */
export const TAX_FREE_LIMIT = 250000;
const taxFreeLimit = () => pfRules().taxFreeLimit ?? TAX_FREE_LIMIT;

/**
 * Your contributions this financial year above the Rule 9D limit (0 when under it): the
 * interest on that part is taxable. Counted by the month the money is for.
 */
export function taxableContribution(entries: PfEntry[], now: Date): number {
  const months = new Set(financialYear(now));
  const you = entries
    .filter((e) => e.kind === 'contribution' && e.dueMonth && months.has(e.dueMonth))
    .reduce((s, e) => s + (Number(e.you) || 0), 0);
  return Math.max(0, Math.round(you - taxFreeLimit()));
}

export interface CreditLike {
  id: string;
  amount: number;
  timestamp: number;
  category?: string;
  source?: string;
  merchant?: string;
  bankProfileId: string | null;
}

const DAY = 24 * 60 * 60 * 1000;
const PF_WORDS = /\b(epfo?|e\.?p\.?f|provident|pf\b|pf\s*(settle|claim|advance|withdraw))/i;

/**
 * The bank credit that a PF withdrawal most likely became: within 3 days before to 30 days
 * after it, for the same amount (±₹1), or for 80–100% of it when the credit names EPFO / PF
 * (tax can be held back). Never a credit already marked as moving between own accounts, or
 * one the user said is not it. Null when nothing fits.
 */
export function withdrawalCredit(
  withdrawal: Pick<PfEntry, 'id' | 'amount' | 'postedAt'>,
  credits: CreditLike[],
  dismissed: ReadonlySet<string> = new Set(),
): CreditLike | null {
  const w = Number(withdrawal.amount) || 0;
  if (w <= 0) return null;
  let best: { c: CreditLike; score: number } | null = null;
  for (const c of credits) {
    if (!c || dismissed.has(`${withdrawal.id}:${c.id}`)) continue;
    if (c.category === 'self_transfer') continue;
    const dt = c.timestamp - withdrawal.postedAt;
    if (dt < -3 * DAY || dt > 30 * DAY) continue;
    const a = Number(c.amount) || 0;
    const named = PF_WORDS.test(`${c.source || ''} ${c.merchant || ''}`);
    const exact = Math.abs(a - w) <= 1;
    if (!exact && !(named && a >= w * 0.8 && a <= w + 1)) continue;
    const score = (named ? 100 : 0) + (exact ? 50 : 0) - Math.abs(dt) / DAY;
    if (!best || score > best.score) best = { c, score };
  }
  return best?.c ?? null;
}

/**
 * One month's figures from a salary slip: the slip's own PF amounts where it shows them, the
 * usual split for the rest. The company total on a slip is EPF + pension together.
 */
export function monthFromSlip(
  slip: { month: string | null; pfSalary: number | null; you: number | null; companyTotal: number | null },
  fallbackMonth: string,
  latestMonth: string,
): { dueMonth: string; salary: number; you: number; company: number; pension: number } | null {
  const dueMonth = slip.month && slip.month <= latestMonth ? slip.month : fallbackMonth;
  const salary = slip.pfSalary && slip.pfSalary > 0 ? slip.pfSalary : slip.you && slip.you > 0 ? Math.round(slip.you / 0.12) : 0;
  if (salary <= 0) return null;
  const split = splitFromSalary(salary, dueMonth);
  const you = slip.you && slip.you > 0 ? slip.you : split.you;
  const companyTotal = slip.companyTotal && slip.companyTotal > 0 ? slip.companyTotal : you;
  const pension = Math.min(split.pension, companyTotal);
  return { dueMonth, salary, you, company: Math.round((companyTotal - pension) * 100) / 100, pension };
}

const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

/** Months with no PF between the first and the latest month added (any year), oldest first. */
export function missedMonths(entries: PfEntry[]): string[] {
  const months = [...new Set(entries.filter((e) => e.kind === 'contribution' && e.dueMonth).map((e) => e.dueMonth as string))].sort();
  if (months.length < 2) return [];
  const have = new Set(months);
  const out: string[] = [];
  for (let m = months[0]; m < months[months.length - 1]; m = shiftMonth(m, 1)) if (!have.has(m)) out.push(m);
  return out;
}

/**
 * The latest month added, when nothing newer has come for two months or more (a month's PF is
 * usually in by the 15th of the next): time to check the balance. Null otherwise.
 */
export function quietSince(entries: PfEntry[], now: Date): string | null {
  const months = entries.filter((e) => e.kind === 'contribution' && e.dueMonth).map((e) => e.dueMonth as string).sort();
  const latest = months[months.length - 1];
  if (!latest) return null;
  return monthsBetween(latest, monthKey(now)) >= 3 || (monthsBetween(latest, monthKey(now)) === 2 && now.getDate() > 15) ? latest : null;
}

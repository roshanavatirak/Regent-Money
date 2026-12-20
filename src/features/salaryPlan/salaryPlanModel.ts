// Salary plan (50/30/20 and friends): the salary split into Needs, Wants and Savings.
//
// - Needs and Wants are spending, grouped by category (each category is a need or a want;
//   the user can move one). Savings is not a spending limit: it fills from money put into
//   Goals and from investments (SIP) during the cycle.
// - It sits on top of the existing budgets and never changes them.
// Pure functions only (rupees, epoch ms), so they can be tested without the app.

import { getCategory } from '../../constants/categories';

/** The plan part a category counts in. */
export type Bucket = 'need' | 'want' | 'save';

export interface Split {
  needs: number;
  wants: number;
  savings: number;
}

export interface SalaryPlan {
  /** Percent of the salary for each part; adds up to 100. */
  split: Split;
  /** The user's own split, kept so it shows as "My split" even after picking a preset. */
  customSplit: Split | null;
  /** How the user typed their own split. */
  customMode: 'percent' | 'amount';
  /** The rupees typed for their own split (₹ mode), shown exactly while the salary is the same. */
  customAmounts?: Split | null;
  /** Salary the user typed (no salary seen, or the seen one was wrong); null = use the seen one. */
  salary: number | null;
  /** Categories the user moved: category id → need / want. Everything else uses the default. */
  buckets: Record<string, Bucket>;
  /** When the set-up card was dismissed (epoch ms); null = not dismissed. */
  dismissedAt: number | null;
  /** True once the user started the plan. */
  active: boolean;
}

export const PRESETS: Split[] = [
  { needs: 50, wants: 30, savings: 20 },
  { needs: 60, wants: 20, savings: 20 },
  { needs: 70, wants: 20, savings: 10 },
];

export const emptyPlan = (): SalaryPlan => ({
  split: { ...PRESETS[0] },
  customSplit: null,
  customMode: 'percent',
  customAmounts: null,
  salary: null,
  buckets: {},
  dismissedAt: null,
  active: false,
});

export const sameSplit = (a: Split | null | undefined, b: Split | null | undefined) =>
  !!a && !!b && a.needs === b.needs && a.wants === b.wants && a.savings === b.savings;

export const splitLabel = (s: Split) => `${s.needs}·${s.wants}·${s.savings}`;

/** A split is usable when every part is a whole percent from 0 to 100 and they add up to 100. */
export function isValidSplit(s: Split | null | undefined): s is Split {
  if (!s) return false;
  const parts = [s.needs, s.wants, s.savings];
  return parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 100) && parts.reduce((a, b) => a + b, 0) === 100;
}

/** Rupees for each part of the salary. Savings takes the rounding, so the parts add up. */
export function splitAmounts(salary: number, s: Split): Split {
  const needs = Math.round((salary * s.needs) / 100);
  const wants = Math.round((salary * s.wants) / 100);
  return { needs, wants, savings: Math.max(0, Math.round(salary) - needs - wants) };
}

/**
 * Rupees for each part of this plan. A split the user typed in rupees keeps their exact
 * amounts while they still add up to the salary; otherwise (salary changed, or a preset is in
 * use) the amounts come from the percents.
 */
export function planAmounts(
  plan: Pick<SalaryPlan, 'split' | 'customSplit' | 'customMode' | 'customAmounts'>,
  salary: number,
): Split {
  return typedAmountsFor(plan, plan.split, salary) ?? splitAmounts(salary, plan.split);
}

/** The user's typed rupees for `split`, if that is their own ₹ split and still fits `salary`. */
export function typedAmountsFor(
  plan: Pick<SalaryPlan, 'customSplit' | 'customMode' | 'customAmounts'>,
  split: Split,
  salary: number,
): Split | null {
  const a = plan.customAmounts;
  if (plan.customMode !== 'amount' || !a || !sameSplit(split, plan.customSplit)) return null;
  return Math.abs(a.needs + a.wants + a.savings - salary) < 1 ? { ...a } : null;
}

/**
 * A split typed in rupees, as whole percents that add up to 100 (largest remainders get the
 * leftover points), so a later salary change keeps the same proportions.
 */
export function percentsFromAmounts(salary: number, amounts: Split): Split {
  if (!(salary > 0)) return { needs: 0, wants: 0, savings: 0 };
  const raw = [amounts.needs, amounts.wants, amounts.savings].map((a) => (Math.max(0, a) / salary) * 100);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem);
  for (const o of order) {
    if (left <= 0) break;
    floors[o.i] += 1;
    left -= 1;
  }
  return { needs: floors[0], wants: floors[1], savings: floors[2] };
}

/** Category ids that are needs unless the user moves them. Everything else is a want (or savings, below). */
const DEFAULT_NEEDS = new Set([
  'rent', 'groceries', 'utilities', 'household_help', 'bills', 'recharge', 'services', 'medical',
  'education', 'family_support', 'fuel', 'transport', 'emi_loans', 'insurance', 'tax',
]);
/** Saving, not spending: counts toward Savings unless the user moves it. */
export const SAVINGS_CATEGORIES = new Set(['investment', 'investments', 'sip', 'mutual_funds']);
/** Money moving, not a need or a want: left out of the plan. */
const NOT_PLANNED = new Set(['money_transfer', 'money_received', 'salary', 'interest', 'cashback', 'refund', 'self_transfer']);

/** One id per category: old names map to the current one ("bill_payments" → "bills"). */
export const planCategory = (c: string | null | undefined): string => (c ? getCategory(String(c)).id : '');

/** True when payments in this category count in the plan (Needs, Wants or Savings), not money moving. */
export const isPlannedSpending = (c: string | null | undefined): boolean => {
  const id = planCategory(c);
  return !!id && !NOT_PLANNED.has(id);
};

/** The part a category counts in: the user's move, else its default. */
export function bucketOf(category: string | null | undefined, overrides: Record<string, Bucket> = {}): Bucket {
  const id = planCategory(category);
  const moved = overrides[id];
  if (moved === 'need' || moved === 'want' || moved === 'save') return moved;
  return SAVINGS_CATEGORIES.has(id) ? 'save' : DEFAULT_NEEDS.has(id) ? 'need' : 'want';
}

/** The plan's overrides after moving `category` to `side`. Only moves away from the default are kept. */
export function movedBuckets(overrides: Record<string, Bucket>, category: string, side: Bucket): Record<string, Bucket> {
  const id = planCategory(category);
  const next = { ...overrides };
  if (bucketOf(id) === side) delete next[id];
  else next[id] = side;
  return next;
}

/**
 * The salary to plan with: the one the user typed, else the salary credits seen this cycle
 * (two salaries add up), else the latest one in the 45 days before it. null = none seen.
 */
export function plannedSalary(
  plan: Pick<SalaryPlan, 'salary'>,
  credits: { timestamp: number; amount: number }[],
  cycleStart: number,
): { amount: number; seenAt: number | null } | null {
  if (plan.salary && plan.salary > 0) return { amount: plan.salary, seenAt: null };
  const inCycle = credits.filter((c) => c.timestamp >= cycleStart);
  if (inCycle.length) {
    return { amount: inCycle.reduce((a, c) => a + c.amount, 0), seenAt: Math.max(...inCycle.map((c) => c.timestamp)) };
  }
  const recent = credits
    .filter((c) => c.timestamp < cycleStart && c.timestamp >= cycleStart - 45 * 86_400_000)
    .sort((a, b) => b.timestamp - a.timestamp)[0];
  return recent ? { amount: recent.amount, seenAt: recent.timestamp } : null;
}

export interface BucketTotals {
  needs: number;
  wants: number;
  savings: number;
}

/**
 * What went to each part this cycle. `spend` and `excluded` are the app's own rules (split
 * bills count only the user's share; transfers and loans are left out). Goal entries count
 * as saved when they are deposits in the cycle.
 */
export function bucketTotals(args: {
  transactions: readonly any[];
  goalEntries: readonly { amount: number; at: string; type: string }[];
  start: number;
  end: number;
  overrides?: Record<string, Bucket>;
  spend: (tx: any) => number;
  excluded: (tx: any) => boolean;
}): BucketTotals {
  const { transactions, goalEntries, start, end, overrides = {}, spend, excluded } = args;
  let needs = 0;
  let wants = 0;
  let savings = 0;
  for (const tx of transactions) {
    if (!tx || tx.isDeleted || tx.type === 'credit') continue;
    const ts = Number(tx.timestamp);
    if (!(ts >= start && ts <= end)) continue;
    const cat = planCategory(tx.category);
    if (!isPlannedSpending(cat)) continue;
    const side = bucketOf(cat, overrides);
    if (side === 'save') {
      // Investments are often left out of spending, but they are still savings
      if (SAVINGS_CATEGORIES.has(cat) || !excluded(tx)) savings += spend(tx);
      continue;
    }
    if (excluded(tx)) continue;
    if (side === 'need') needs += spend(tx);
    else wants += spend(tx);
  }
  for (const e of goalEntries) {
    if (e.type !== 'save') continue;
    const t = new Date(e.at.length <= 10 ? `${e.at}T12:00:00` : e.at).getTime();
    if (t >= start && t <= end) savings += Math.max(0, Number(e.amount) || 0);
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { needs: r(needs), wants: r(wants), savings: r(savings) };
}

/**
 * What this cycle's Needs or Wants spending is made of, by category, largest first.
 * Same rules as bucketTotals, so the amounts add up to its needs / wants.
 */
export function bucketCategorySpend(args: {
  transactions: readonly any[];
  start: number;
  end: number;
  overrides?: Record<string, Bucket>;
  spend: (tx: any) => number;
  excluded: (tx: any) => boolean;
  side: 'need' | 'want';
}): { category: string; amount: number }[] {
  const { transactions, start, end, overrides = {}, spend, excluded, side } = args;
  const by = new Map<string, number>();
  for (const tx of transactions) {
    if (!tx || tx.isDeleted || tx.type === 'credit') continue;
    const ts = Number(tx.timestamp);
    if (!(ts >= start && ts <= end)) continue;
    const cat = planCategory(tx.category);
    if (!isPlannedSpending(cat) || bucketOf(cat, overrides) !== side || excluded(tx)) continue;
    by.set(cat, (by.get(cat) ?? 0) + spend(tx));
  }
  return [...by.entries()]
    .map(([category, amount]) => ({ category, amount: Math.round(amount * 100) / 100 }))
    .filter((x) => x.amount > 0)
    .sort((x, y) => y.amount - x.amount);
}

/* ---------------- monthly budget limit ---------------- */

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/**
 * Most the monthly budget can be. With a salary plan on: Needs + Wants, so budget + savings
 * never comes to more than the salary. Without one: the salary. null = no salary known.
 */
export function budgetLimit(
  plan: Pick<SalaryPlan, 'active'> | null | undefined,
  amounts: Split | null | undefined,
  salary: number | null | undefined,
): { max: number; withPlan: boolean; savings: number; salary: number } | null {
  if (!(salary && salary > 0)) return null;
  if (plan?.active && amounts) {
    return { max: amounts.needs + amounts.wants, withPlan: true, savings: amounts.savings, salary };
  }
  return { max: salary, withPlan: false, savings: 0, salary };
}

/** Why `amount` can't be the monthly budget, or null when it fits. */
export function budgetLimitError(amount: number, limit: ReturnType<typeof budgetLimit>): string | null {
  if (!limit || !(amount > limit.max)) return null;
  if (limit.withPlan) {
    return (
      `${rupees(amount)} is more than your Needs + Wants (${rupees(limit.max)}). ` +
      `Budget plus ${rupees(limit.savings)} savings can't be more than your ${rupees(limit.salary)} salary.`
    );
  }
  return `${rupees(amount)} is more than your ${rupees(limit.salary)} salary.`;
}

/**
 * Why `split` can't be used with the current monthly budget, or null when it fits. A split
 * that leaves less than the budget for Needs + Wants would push budget + savings past the salary.
 */
export function splitLimitError(parts: Split, salary: number, budget: number | null | undefined): string | null {
  if (!(budget && budget > 0) || !(salary > 0)) return null;
  const room = parts.needs + parts.wants;
  if (budget <= room) return null;
  return (
    `This split leaves ${rupees(room)} for Needs + Wants, less than your ${rupees(budget)} budget. ` +
    `Lower the budget or pick a split with less savings.`
  );
}

/**
 * Category budgets must fit the plan part they belong to: Needs categories add up to no more
 * than Needs, Wants categories to no more than Wants. Returns why not, or null when they fit.
 * `items` are the month's category budgets (category id + rupees); savings and money-moving
 * categories are left out, as in the plan.
 */
export function bucketBudgetError(
  items: { category: string; amount: number }[],
  parts: Split | null | undefined,
  overrides: Record<string, Bucket> = {},
  /** Check only this part (moving a category: only the part it moves into can overflow). */
  only?: Bucket,
): string | null {
  if (!parts) return null;
  const sum = { need: 0, want: 0, save: 0 };
  for (const it of items) {
    if (!isPlannedSpending(it.category) || !(it.amount > 0)) continue;
    sum[bucketOf(it.category, overrides)] += it.amount;
  }
  const check = (side: Bucket) => !only || only === side;
  if (check('save') && sum.save > parts.savings) {
    return `Savings categories add up to ${rupees(sum.save)}, more than your ${rupees(parts.savings)} for Savings. Lower them or move one to Needs or Wants.`;
  }
  if (check('need') && sum.need > parts.needs) {
    return `Needs categories add up to ${rupees(sum.need)}, more than your ${rupees(parts.needs)} for Needs. Lower them or move one to Wants.`;
  }
  if (check('want') && sum.want > parts.wants) {
    return parts.wants === 0
      ? `Your plan gives ₹0 to Wants, so Wants categories can't have a budget (they add up to ${rupees(sum.want)}). Remove them, move them to Needs, or pick a split with Wants.`
      : `Wants categories add up to ${rupees(sum.want)}, more than your ${rupees(parts.wants)} for Wants. Lower them or pick a split with more Wants.`;
  }
  return null;
}

/**
 * A budget carried into a new cycle, made to fit the plan: the overall amount is capped at
 * Needs + Wants (or the salary without a plan), and category budgets are kept, in order,
 * only while they fit their part and the overall amount. A month that broke the rule is not
 * copied forward as it was. Without a salary or plan there is nothing to fit, so all is kept.
 */
export function fitBudgetsToPlan<T extends { category?: string | null; limitAmount?: number | null }>(
  overall: number,
  children: T[],
  limit: ReturnType<typeof budgetLimit>,
  parts: Split | null | undefined,
  overrides: Record<string, Bucket> = {},
): { overall: number; children: T[]; dropped: T[] } {
  const capped = limit ? Math.min(overall, limit.max) : overall;
  const room = { need: parts?.needs ?? Infinity, want: parts?.wants ?? Infinity, save: parts?.savings ?? Infinity };
  let total = 0;
  const kept: T[] = [];
  const dropped: T[] = [];
  for (const c of children) {
    const amt = Number(c.limitAmount) || 0;
    const planned = parts && isPlannedSpending(c.category);
    const side = planned ? bucketOf(c.category, overrides) : null;
    if (total + amt > capped || (side && amt > room[side])) {
      dropped.push(c);
      continue;
    }
    total += amt;
    if (side) room[side] -= amt;
    kept.push(c);
  }
  return { overall: capped, children: kept, dropped };
}

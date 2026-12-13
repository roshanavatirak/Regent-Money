// Milestone stops on a goal's line (25%, 50%, 75%, the goal): the day each was reached, from the
// goal's own entries, or the month it's due at the monthly plan. Kept free of React for tests.

import type { SavingsEntry } from './services/goalPacingService';

export interface MilestoneStop {
  /** 25, 50, 75 or 100. */
  pct: number;
  amount: number;
  reached: boolean;
  /** Reached: the day the saved total first got there (null if the entries don't show it). */
  reachedAt: Date | null;
  /** Not reached: the month it's due at the plan (null without a plan). */
  dueAt: Date | null;
  /** Not reached: the month it actually arrives at the pace you're really saving (null when unknown). */
  actualAt: Date | null;
  /** Arrives after the plan's month. */
  late: boolean;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const saved0 = (goal: { currentAmount: number }) => Number(goal.currentAmount) || 0;

/** The month `months` calendar months after `from` (the 1st). The plan ticket uses the same. */
export const addMonths = (from: Date, months: number): Date => new Date(from.getFullYear(), from.getMonth() + months, 1);

/**
 * Money saved this calendar month (saves less withdrawals). An opening balance is money you
 * already had, not this month's saving, so it isn't counted.
 */
export const savedThisMonth = (entries: SavingsEntry[] | undefined, now: Date = new Date()): number =>
  (entries || []).reduce((sum, e) => {
    if (e.type === 'opening') return sum;
    const d = parseDay(e.at);
    if (!d || d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth()) return sum;
    return sum + (e.type === 'withdraw' ? -Number(e.amount) : Number(e.amount));
  }, 0);

/** This month's saving is already in: the next one is due next month. */
export const thisMonthCovered = (entries: SavingsEntry[] | undefined, monthly: number, now: Date = new Date()): boolean =>
  monthly > 0 && savedThisMonth(entries, now) >= monthly;

/**
 * The month the last of `savingMonths` monthly savings lands. This month is the first saving
 * month unless its saving is already in (`covered`): 5 savings from December finish in April,
 * or in May when December's is done. The card's pacing counts the same way.
 */
export const finishMonth = (savingMonths: number, from: Date = new Date(), covered = false): Date =>
  addMonths(from, Math.max(0, Math.ceil(savingMonths) - (covered ? 0 : 1)));

/** Saving months still to come from `from` through the month of `target` (at least 1). */
export const savingMonthsUntil = (target: Date, from: Date = new Date(), covered = false): number =>
  Math.max(1, (target.getFullYear() - from.getFullYear()) * 12 + (target.getMonth() - from.getMonth()) + (covered ? 0 : 1));

const parseDay = (v: string): Date | null => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00`) : new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

export function milestoneStops(
  goal: { targetAmount: number; currentAmount: number; entries?: SavingsEntry[] },
  monthly: number,
  now: Date = new Date(),
  /** What you've really been saving a month (goalPacingService actualMonthlyPace). */
  actualPace = 0,
  /**
   * Months to grow from what's saved to `amount` at `pace` a month. Pass the plan's own maths
   * (growth included) so the stations agree with the plan ticket; plain division otherwise.
   */
  monthsTo: (amount: number, pace: number) => number = (amount, pace) => Math.ceil((amount - saved0(goal)) / pace),
): MilestoneStop[] {
  const target = Number(goal.targetAmount) || 0;
  const saved = Number(goal.currentAmount) || 0;
  // Running total through the entries, oldest first: when did it first reach each amount?
  const entries = [...(goal.entries || [])]
    .map((e) => ({ e, d: parseDay(e.at) }))
    .filter((x): x is { e: SavingsEntry; d: Date } => !!x.d)
    .sort((a, b) => a.d.getTime() - b.d.getTime());
  return [25, 50, 75, 100].map((pct) => {
    const amount = Math.round((target * pct) / 100);
    const reached = target > 0 && saved >= amount;
    let reachedAt: Date | null = null;
    if (reached) {
      let run = 0;
      for (const { e, d } of entries) {
        run += e.type === 'withdraw' ? -Number(e.amount) : Number(e.amount);
        if (run >= amount) {
          reachedAt = d;
          break;
        }
      }
    }
    const monthAfter = (pace: number) => finishMonth(monthsTo(amount, pace), now, thisMonthCovered(goal.entries, pace, now));
    const dueAt = !reached && monthly > 0 ? monthAfter(monthly) : null;
    const actualAt = !reached && actualPace > 0 ? monthAfter(actualPace) : null;
    const late = !!(dueAt && actualAt && actualAt.getTime() > dueAt.getTime());
    return { pct, amount, reached, reachedAt, dueAt, actualAt, late };
  });
}

/** "2 Dec" for a reached stop (with the year when it isn't this year), "Apr '27" for a due one. */
export function stopDateLabel(stop: MilestoneStop, now: Date = new Date()): string {
  if (stop.reached) {
    const d = stop.reachedAt;
    if (!d) return 'Reached';
    return `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` \u2019${String(d.getFullYear()).slice(2)}`}`;
  }
  const d = stop.dueAt;
  return d ? `${MON[d.getMonth()]} \u2019${String(d.getFullYear()).slice(2)}` : '';
}

/** The month a late stop actually arrives, "Jun '27" (empty when it isn't late). */
export function actualDateLabel(stop: MilestoneStop): string {
  const d = stop.late ? stop.actualAt : null;
  return d ? `${MON[d.getMonth()]} \u2019${String(d.getFullYear()).slice(2)}` : '';
}

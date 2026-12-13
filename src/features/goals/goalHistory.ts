// Reached goals for the History timeline: when each was reached, how long it took and whether it
// beat its target month. Kept free of React for tests.

import type { Goal } from './services/goalPacingService';
import { getGoalPacing, getSaved, normalizeTargetYearMonth } from './services/goalPacingService';
import { milestoneStops } from './milestones';

export interface ReachedGoal {
  goal: Goal;
  /** The day the saved total first reached the target (null when the entries don't show it). */
  reachedAt: Date | null;
  saved: number;
  /** Whole months from the first saving to reaching it (null without a reached day). */
  monthsTaken: number | null;
  /** Months before the target month (negative = after it); null for open goals or no reached day. */
  monthsEarly: number | null;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const parseDay = (v: unknown): Date | null => {
  if (!v) return null;
  const s = String(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();

/** Goals that are reached, newest first; ones with no reached day go last. */
export function reachedGoals(goals: Goal[], now: Date = new Date()): ReachedGoal[] {
  const out: ReachedGoal[] = [];
  for (const goal of goals) {
    const pacing = getGoalPacing(goal, now);
    if (pacing.status !== 'completed') continue;
    const target = pacing.effectiveTarget;
    const stop = milestoneStops({ ...goal, targetAmount: target }, 0, now).find((s) => s.pct === 100);
    const reachedAt = stop?.reachedAt ?? null;

    const days = (goal.entries || []).map((e) => parseDay(e.at)).filter((d): d is Date => !!d);
    const created = parseDay(goal.createdAt);
    if (created) days.push(created);
    const started = days.length ? new Date(Math.min(...days.map((d) => d.getTime()))) : null;
    const monthsTaken = reachedAt && started ? Math.max(0, monthIndex(reachedAt) - monthIndex(started)) : null;

    const open = goal.isMilestoneBased || goal.category === 'wealth_stash';
    const ym = open ? '' : normalizeTargetYearMonth(goal.targetDate);
    const [ty, tm] = ym.split('-').map(Number);
    const monthsEarly = !open && reachedAt && ty && tm ? ty * 12 + (tm - 1) - monthIndex(reachedAt) : null;

    out.push({ goal, reachedAt, saved: getSaved(goal), monthsTaken, monthsEarly });
  }
  return out.sort((a, b) => (b.reachedAt?.getTime() ?? -Infinity) - (a.reachedAt?.getTime() ?? -Infinity));
}

/** "2 NOV 2026", or "REACHED" when the day isn't known. */
export const reachedDayLabel = (d: Date | null): string =>
  d ? `${d.getDate()} ${MON[d.getMonth()].toUpperCase()} ${d.getFullYear()}` : 'REACHED';

/** "9 months", "1 month", "Under a month". */
export const takenLabel = (months: number | null): string =>
  months === null ? '' : months === 0 ? 'Under a month' : `${months} month${months === 1 ? '' : 's'}`;

/** "2 mo early", "On time", "1 mo late"; empty for open goals. */
export const paceLabel = (monthsEarly: number | null): string =>
  monthsEarly === null ? '' : monthsEarly > 0 ? `${monthsEarly} mo early` : monthsEarly === 0 ? 'On time' : `${-monthsEarly} mo late`;

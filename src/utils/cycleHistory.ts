// Past cycles for the "Where it went" stepper: ‹ This cycle ›, Oct cycle, Sep cycle…
// Built on resolveCycle, so a past cycle has exactly the dates the app used at the time
// (salary that landed early or late, weekly pay, calendar months).

import { resolveCycle, cycleMonthFor, type MoneyCycle, type SalaryCredit } from './moneyCycle';

export interface CycleRange {
  /** 0 = the current cycle, 1 = the one before, … */
  offset: number;
  start: number;
  /** Last millisecond of the cycle (the current one: its expected end). */
  end: number;
  mode: MoneyCycle['mode'];
  anchor: number;
  payday: number | null;
}

const toRange = (c: MoneyCycle, offset: number, end: number): CycleRange => ({
  offset,
  start: c.start,
  end,
  mode: c.mode,
  anchor: c.anchor,
  payday: c.payday,
});

/** The current cycle and up to `count - 1` before it, newest first. */
export function cyclesBack(cycle: MoneyCycle, count: number, credits: SalaryCredit[] = []): CycleRange[] {
  const out: CycleRange[] = [toRange(cycle, 0, cycle.end)];
  let next = cycle;
  for (let i = 1; i < count; i++) {
    const c = resolveCycle(next.start - 1, cycle.payday, credits, cycle.schedule);
    if (!(c.start < next.start)) break; // never loop on a cycle that doesn't move back
    out.push(toRange(c, i, next.start - 1));
    next = c;
  }
  return out;
}

// Fixed names: locales differ ("Sept" vs "Sep"), and the card should read the same everywhere
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = (d: Date) => SHORT[d.getMonth()];
const MONTH_LONG = (d: Date) => LONG[d.getMonth()];

/** "This cycle", "Oct cycle", "October", "Week of 3 Nov". */
export function cycleName(r: CycleRange, now: number = Date.now()): string {
  if (r.offset === 0) return 'This cycle';
  if (r.mode === 'salary' && r.payday) return `${MONTH_SHORT(cycleMonthFor(r.anchor, r.payday))} cycle`;
  if (r.mode === 'calendar') {
    const d = new Date(r.start);
    return d.getFullYear() === new Date(now).getFullYear() ? MONTH_LONG(d) : `${MONTH_LONG(d)} ${d.getFullYear()}`;
  }
  if (r.mode === 'weekly') return `Week of ${new Date(r.start).getDate()} ${MONTH_SHORT(new Date(r.start))}`;
  return cycleRangeLabel(r);
}

/** Short name of a cycle for "vs Sep": the month for salary and calendar cycles, else "last cycle". */
export function cycleShortName(r: CycleRange): string {
  if (r.mode === 'salary' && r.payday) return MONTH_SHORT(cycleMonthFor(r.anchor, r.payday));
  if (r.mode === 'calendar') return MONTH_SHORT(new Date(r.start));
  return 'last cycle';
}

/** "1–30 Nov", "28 Oct–27 Nov", "28 Dec 2025–27 Jan". */
export function cycleRangeLabel(r: Pick<CycleRange, 'start' | 'end'>, now: number = Date.now()): string {
  const a = new Date(r.start);
  const b = new Date(r.end);
  const thisYear = new Date(now).getFullYear();
  const day = (d: Date) => d.getDate();
  const yearOf = (d: Date) => (d.getFullYear() !== thisYear ? ` ${d.getFullYear()}` : '');
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    return `${day(a)}–${day(b)} ${MONTH_SHORT(b)}${yearOf(b)}`;
  }
  return `${day(a)} ${MONTH_SHORT(a)}${a.getFullYear() !== b.getFullYear() ? ` ${a.getFullYear()}` : ''}–${day(b)} ${MONTH_SHORT(b)}${yearOf(b)}`;
}

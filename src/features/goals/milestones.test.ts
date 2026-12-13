import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { actualDateLabel, finishMonth, milestoneStops, savingMonthsUntil, stopDateLabel, thisMonthCovered } from './milestones';
import { getGoalPacing } from './services/goalPacingService';

const now = new Date(2026, 11, 10);
const goal = {
  targetAmount: 100000,
  currentAmount: 30000,
  entries: [
    { id: 'a', amount: 10000, at: '2026-11-01', type: 'opening' as const },
    { id: 'b', amount: 20000, at: '2026-12-02', type: 'save' as const },
  ],
};

describe('Milestone stops', () => {
  it('dates a reached stop by when the total first got there', () => {
    const s = milestoneStops(goal, 5000, now);
    assert.equal(s[0].reached, true);
    assert.equal(stopDateLabel(s[0], now), '2 Dec');
  });
  it('dates the next stops at the monthly plan', () => {
    const s = milestoneStops(goal, 5000, now);
    assert.equal(s[1].reached, false);
    assert.equal(stopDateLabel(s[1], now), 'Apr \u201927'); // ₹20,000 more at ₹5,000 → 4 months, December's saving already in
    assert.equal(stopDateLabel(s[3], now), 'Feb \u201928'); // ₹70,000 → 14 months
  });
  it('a withdrawal pushes the reached day later', () => {
    const g = { ...goal, currentAmount: 30000, entries: [...goal.entries, { id: 'c', amount: 10000, at: '2026-12-03', type: 'withdraw' as const }, { id: 'd', amount: 10000, at: '2026-12-08', type: 'save' as const }] };
    const s = milestoneStops(g, 5000, now);
    assert.equal(stopDateLabel(s[0], now), '2 Dec');
  });
  it('no plan: no due date', () => {
    assert.equal(stopDateLabel(milestoneStops(goal, 0, now)[1], now), '');
  });
});

describe('Running late', () => {
  it('saving slower than the plan: the actual month shows, later', () => {
    const s = milestoneStops(goal, 5000, now, 2500);
    assert.equal(s[1].late, true);
    assert.equal(stopDateLabel(s[1], now), 'Apr \u201927'); // plan: ₹20,000 at ₹5,000
    assert.equal(actualDateLabel(s[1]), 'Aug \u201927'); // really: ₹20,000 at ₹2,500 → 8 months
  });
  it('on or ahead of the plan: nothing extra', () => {
    const s = milestoneStops(goal, 5000, now, 6000);
    assert.equal(s[1].late, false);
    assert.equal(actualDateLabel(s[1]), '');
  });
  it('reached stops are never late', () => {
    assert.equal(milestoneStops(goal, 5000, now, 100)[0].late, false);
  });
});

describe('Plan maths passed in', () => {
  it('stations use the months it gives', () => {
    const s = milestoneStops(goal, 5000, now, 0, () => 3);
    assert.equal(stopDateLabel(s[3], now), 'Mar \u201927');
  });
});

describe('This month counts as the first saving month', () => {
  it('5 saving months from December finish in April', () => {
    assert.equal(finishMonth(5, now).getMonth(), 3);
    assert.equal(finishMonth(1, now).getMonth(), 11);
  });
  it('a target month round-trips to the same number of saving months', () => {
    assert.equal(savingMonthsUntil(finishMonth(5, now), now), 5);
    assert.equal(savingMonthsUntil(new Date(2026, 11, 28), now), 1);
  });
  it('the goal card agrees with the plan line', () => {
    const today = new Date('2026-12-11T12:00:00+05:30');
    const plan = { id: 'g', name: 'Stash', targetAmount: 100000, currentAmount: 30000, committedMonthly: 15000, createdAt: '2026-12-01',
      entries: [{ id: 'o', amount: 30000, at: '2026-12-06', type: 'opening' as const }] };
    const finish = finishMonth(Math.ceil(70000 / 15000), today);
    const targetDate = `${finish.getFullYear()}-${String(finish.getMonth() + 1).padStart(2, '0')}-11`;
    const p = getGoalPacing({ ...plan, targetDate } as any, today);
    assert.equal(p.monthsDelta, 0);
    assert.equal(p.status, 'on_pace');
  });
});

describe('This month already saved', () => {
  const today = new Date('2026-12-11T12:00:00+05:30');
  const stash = {
    id: 'g', name: 'Stash', targetAmount: 100000, currentAmount: 30000, committedMonthly: 15000, createdAt: '2026-11-01',
    entries: [
      { id: 'n', amount: 15000, at: '2026-11-05', type: 'save' as const },
      { id: 'd', amount: 15000, at: '2026-12-06', type: 'save' as const },
    ],
  };
  it('₹15,000 in Nov and Dec at ₹15,000 a month reaches ₹1L in May', () => {
    const s = milestoneStops(stash, 15000, today);
    assert.equal(stopDateLabel(s[1], today), 'Feb \u201927'); // ₹50,000: Jan, Feb
    assert.equal(stopDateLabel(s[2], today), 'Mar \u201927'); // ₹75,000
    assert.equal(stopDateLabel(s[3], today), 'May \u201927'); // ₹1L: Jan, Feb, Mar, Apr, May
  });
  it('the card agrees: on pace for May', () => {
    const p = getGoalPacing({ ...stash, targetDate: '2027-05-11' } as any, today);
    assert.equal(p.projectedFinish, '2027-05');
    assert.equal(p.status, 'on_pace');
  });
  it('part of this month saved: this month still counts', () => {
    assert.equal(thisMonthCovered([{ id: 'x', amount: 5000, at: '2026-12-02', type: 'save' }], 15000, today), false);
  });
  it('an opening balance is not this month\'s saving', () => {
    assert.equal(thisMonthCovered([{ id: 'o', amount: 30000, at: '2026-12-02', type: 'opening' }], 15000, today), false);
  });
});

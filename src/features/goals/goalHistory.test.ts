import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { paceLabel, reachedDayLabel, reachedGoals, takenLabel } from './goalHistory';
import type { Goal } from './services/goalPacingService';

const now = new Date(2026, 11, 10);
const make = (over: Partial<Goal>): Goal => ({
  id: 'g',
  name: 'Goal',
  targetAmount: 60000,
  currentAmount: 60000,
  committedMonthly: 10000,
  targetDate: '2026-09',
  entries: [],
  createdAt: '2026-02-20',
  ...over,
});

describe('Goal history', () => {
  const trip = make({
    id: 'trip',
    name: 'Goa Trip',
    entries: [
      { id: 'a', amount: 30000, at: '2026-03-05', type: 'save' },
      { id: 'b', amount: 30000, at: '2026-08-14', type: 'save' },
    ],
  });
  const bike = make({
    id: 'bike',
    name: 'Bike',
    targetAmount: 90000,
    currentAmount: 90000,
    targetDate: '2026-10',
    entries: [
      { id: 'c', amount: 45000, at: '2025-12-01', type: 'save' },
      { id: 'd', amount: 45000, at: '2026-10-18', type: 'save' },
    ],
    createdAt: '2025-12-01',
  });
  const active = make({ id: 'live', currentAmount: 10000, entries: [{ id: 'e', amount: 10000, at: '2026-11-01', type: 'save' }] });

  it('lists only reached goals, newest first', () => {
    const list = reachedGoals([trip, active, bike], now);
    assert.deepEqual(list.map((r) => r.goal.id), ['bike', 'trip']);
  });
  it('dates each by when the total first reached the target', () => {
    const [bikeRow, tripRow] = reachedGoals([trip, bike], now);
    assert.equal(reachedDayLabel(tripRow.reachedAt), '14 AUG 2026');
    assert.equal(reachedDayLabel(bikeRow.reachedAt), '18 OCT 2026');
  });
  it('counts months from the first saving', () => {
    const [bikeRow, tripRow] = reachedGoals([trip, bike], now);
    assert.equal(takenLabel(tripRow.monthsTaken), '6 months'); // created Feb, reached Aug
    assert.equal(takenLabel(bikeRow.monthsTaken), '10 months');
  });
  it('compares the reached month with the target month', () => {
    const [bikeRow, tripRow] = reachedGoals([trip, bike], now);
    assert.equal(paceLabel(tripRow.monthsEarly), '1 mo early');
    assert.equal(paceLabel(bikeRow.monthsEarly), 'On time');
    assert.equal(paceLabel(-2), '2 mo late');
  });
  it('open goals have no pace', () => {
    const stash = make({ ...trip, id: 'stash', category: 'wealth_stash', isMilestoneBased: true });
    const row = reachedGoals([stash], now)[0];
    assert.equal(row ? paceLabel(row.monthsEarly) : '', '');
  });
  it('short labels', () => {
    assert.equal(takenLabel(0), 'Under a month');
    assert.equal(takenLabel(1), '1 month');
    assert.equal(reachedDayLabel(null), 'REACHED');
  });
});

import assert from 'node:assert';
import { test } from 'node:test';
import { flowPeriodLabel } from './cycleLabels.ts';

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();

test('calendar month: the month name, so far', () => {
  assert.strictEqual(flowPeriodLabel({ mode: 'calendar', start: day(2026, 12, 1) }), 'December so far');
});

test('salary cycles show only where they started, never an end date', () => {
  // Month-end salary: never "1 Dec – 30 Dec"
  assert.strictEqual(flowPeriodLabel({ mode: 'salary', start: day(2026, 12, 1) }), 'Since 1 Dec');
  assert.strictEqual(flowPeriodLabel({ mode: 'salary', start: day(2026, 11, 15) }), 'Since 15 Nov');
});

test('weekly and every two weeks start at the last payout; irregular pay is the last 30 days', () => {
  assert.strictEqual(flowPeriodLabel({ mode: 'weekly', start: day(2026, 12, 18) }), 'Since 18 Dec');
  assert.strictEqual(flowPeriodLabel({ mode: 'fortnightly', start: day(2026, 12, 11) }), 'Since 11 Dec');
  assert.strictEqual(flowPeriodLabel({ mode: 'rolling', start: day(2026, 11, 19) }), 'Last 30 days');
});

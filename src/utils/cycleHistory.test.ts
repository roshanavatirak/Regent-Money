import assert from 'node:assert';
import { test } from 'node:test';
import { resolveCycle } from './moneyCycle.ts';
import { cycleName, cycleRangeLabel, cycleShortName, cyclesBack } from './cycleHistory.ts';

const NOW = new Date(2026, 10, 28, 12).getTime(); // 28 Nov 2026

test('calendar months: this month, then whole earlier months', () => {
  const cycle = resolveCycle(NOW, null, []);
  const list = cyclesBack(cycle, 3);
  assert.strictEqual(list.length, 3);
  assert.strictEqual(new Date(list[1].start).getDate(), 1);
  assert.strictEqual(new Date(list[1].start).getMonth(), 9); // October
  assert.strictEqual(list[1].end, list[0].start - 1);
  assert.strictEqual(cycleName(list[0], NOW), 'This cycle');
  assert.strictEqual(cycleName(list[1], NOW), 'October');
  assert.strictEqual(cycleShortName(list[2]), 'Sep');
  assert.strictEqual(cycleRangeLabel(list[1], NOW), '1–31 Oct');
});

test('salary cycles step back one payday at a time, with no gaps', () => {
  const cycle = resolveCycle(NOW, 1, []);
  const list = cyclesBack(cycle, 4);
  assert.strictEqual(list.length, 4);
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i].start < list[i - 1].start);
    assert.strictEqual(list[i].end, list[i - 1].start - 1);
    assert.match(cycleName(list[i], NOW), /^[A-Z][a-z]{2} cycle$/);
  }
});

test('ranges across months and years', () => {
  const a = new Date(2026, 9, 28).getTime();
  const b = new Date(2026, 10, 27, 23, 59).getTime();
  assert.strictEqual(cycleRangeLabel({ start: a, end: b }, NOW), '28 Oct–27 Nov');
  const c = new Date(2025, 11, 28).getTime();
  const d = new Date(2026, 0, 27).getTime();
  assert.strictEqual(cycleRangeLabel({ start: c, end: d }, NOW), '28 Dec 2025–27 Jan');
});

import assert from 'node:assert';
import { test } from 'node:test';
import { ledgerChange, ledgerChangeProblem } from './syncGuards.ts';

const rows = (n: number, amount = 100) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, amount }));

test('rows the server named as deleted may go', () => {
  const before = rows(10);
  const c = ledgerChange(before, before.slice(5), ['t0', 't1', 't2', 't3', 't4']);
  assert.strictEqual(c.unexplainedDrops, 0);
  assert.strictEqual(ledgerChangeProblem('transactions', c), null);
});

test('a few unexplained drops are tolerated (old tombstones), many are refused', () => {
  const before = rows(100);
  assert.strictEqual(ledgerChangeProblem('t', ledgerChange(before, before.slice(2), [])), null); // 2 rows
  assert.strictEqual(ledgerChangeProblem('t', ledgerChange(before, before.slice(5), [])), null); // exactly 5%
  assert.match(ledgerChangeProblem('t', ledgerChange(before, before.slice(6), []))!, /6 of 100 rows would disappear/);
});

test('the 30 Nov failure: known amounts turning into 0 is refused', () => {
  const before = rows(51);
  const after = before.map((r, i) => (i < 48 ? { ...r, amount: 0 } : r));
  assert.match(ledgerChangeProblem('t', ledgerChange(before, after, []))!, /48 of 51 amounts would turn into 0/);
});

test('a small phone (under 3 rows changed) is never blocked by the share alone', () => {
  const before = rows(2);
  assert.strictEqual(ledgerChangeProblem('t', ledgerChange(before, [], [])), null);
});

test('a row that was already 0 staying 0 is not counted', () => {
  const before = rows(10, 0);
  assert.strictEqual(ledgerChange(before, before, []).zeroed, 0);
});

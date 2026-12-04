import assert from 'node:assert';
import { test } from 'node:test';
import { billCandidates, FORGOT_SPLIT_WINDOW_MS } from './forgotSplit.ts';

const NOW = Date.UTC(2026, 10, 29, 6);
const DAY = 86_400_000;
const tx = (id: string, amount: number, daysAgo: number, extra: any = {}) => ({ id, amount, timestamp: NOW - daysAgo * DAY, category: 'food', type: 'debit', ...extra });

test('offers recent, bigger spends, newest first', () => {
  const list = [tx('a', 1000, 1), tx('b', 840, 2), tx('c', 620, 2), tx('d', 400, 1)];
  const got = billCandidates(list, { amount: 50000, timestamp: NOW }, new Map());
  assert.deepStrictEqual(got.map((t) => t.id), ['a', 'b', 'c']);
});

test('skips loans, transfers, ATM, later payments, old ones, and bills already shared out', () => {
  const list = [
    tx('loan', 1000, 1, { category: 'peer_lent' }),
    tx('xfer', 1000, 1, { category: 'self_transfer' }),
    tx('atm', 1000, 1, { category: 'cash_withdrawals' }),
    tx('later', 1000, -1),
    tx('old', 1000, 31),
    tx('full', 1000, 1),
    tx('ok', 1000, 3),
  ];
  const owed = new Map([['full', 60000]]);
  assert.deepStrictEqual(billCandidates(list, { amount: 50000, timestamp: NOW }, owed).map((t) => t.id), ['ok']);
  assert.ok(FORGOT_SPLIT_WINDOW_MS === 30 * DAY);
});

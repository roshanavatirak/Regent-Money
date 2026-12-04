import assert from 'node:assert';
import { test } from 'node:test';
import { idsHash, toPaise, syncReplyProblems } from './syncManifest.ts';

const ledger = (rows: { id: string; amount: number }[]) => {
  let paise = 0n;
  for (const r of rows) paise += BigInt(Math.round(r.amount * 100));
  return { count: rows.length, paise: paise.toString(), idsHash: idsHash(rows.map((r) => r.id)) };
};

const reply = (txs: any[], inc: any[], manifest?: any) => ({
  transactions: txs,
  incomeRecords: inc,
  manifest: manifest ?? { v: 1, transactions: ledger(txs), incomeRecords: ledger(inc) },
});

test('shared vector: the same as the server (backend/src/sync/sync-manifest.spec.ts)', () => {
  assert.strictEqual(idsHash(['tx_b', 'inc_1', 'tx_a']), '0ed0b54e');
  assert.strictEqual(toPaise('2469.9'), 246990n);
  assert.strictEqual(toPaise(null), null);
});

test('a reply that matches its manifest can be applied', () => {
  const r = reply([{ id: 'a', amount: 3000 }, { id: 'b', amount: 12 }], [{ id: 'i', amount: 2500 }]);
  assert.deepStrictEqual(syncReplyProblems(r), []);
});

test('the 30 Nov failure: rows that arrive with no amount are rejected', () => {
  const good = [{ id: 'a', amount: 3000 }, { id: 'b', amount: 40 }];
  const sent = [{ id: 'a', amount: 3000 }, { id: 'b', amount: null }];
  assert.match(syncReplyProblems(reply(sent, [], { v: 1, transactions: ledger(good), incomeRecords: ledger([]) }))[0], /no amount/);
});

test('amounts that add up differently (zeroed rows) are rejected', () => {
  const good = [{ id: 'a', amount: 3000 }, { id: 'b', amount: 40 }];
  const sent = [{ id: 'a', amount: 3000 }, { id: 'b', amount: 0 }];
  assert.match(syncReplyProblems(reply(sent, [], { v: 1, transactions: ledger(good), incomeRecords: ledger([]) }))[0], /add up/);
});

test('a cut-off reply (fewer rows) or swapped rows are rejected', () => {
  const good = [{ id: 'a', amount: 1 }, { id: 'b', amount: 2 }];
  const m = { v: 1, transactions: ledger(good), incomeRecords: ledger([]) };
  assert.match(syncReplyProblems(reply([good[0]], [], m))[0], /1 rows arrived/);
  assert.match(syncReplyProblems(reply([{ id: 'a', amount: 1 }, { id: 'c', amount: 2 }], [], m))[0], /ids differ/);
});

test('an older server with no manifest: only blank amounts are refused', () => {
  assert.deepStrictEqual(syncReplyProblems({ transactions: [{ id: 'a', amount: 5 }], incomeRecords: [] }), []);
  assert.match(syncReplyProblems({ transactions: [{ id: 'a', amount: null }], incomeRecords: [] })[0], /without an amount/);
});

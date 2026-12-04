import assert from 'node:assert';
import { test } from 'node:test';
import { equalSplit, myShareRupees, splitOwedIndex, splitProblem } from './splitModel.ts';

const lend = (txnId: string, amount: number, extra: any = {}) => ({ kind: 'LEND', amount, source: { type: 'split', txnId }, ...extra });

test('owed amount per payment counts only active split loans', () => {
  const idx = splitOwedIndex([
    lend('tx1', 50000),
    lend('tx1', 30000),
    lend('tx1', 10000, { deletedAt: 1 }),
    lend('tx1', 5000, { notExpectedBack: true }),
    { kind: 'LEND', amount: 99900, source: { type: 'txn', txnId: 'tx1' } },
    { kind: 'REPAY_RECEIVED', amount: 50000, source: { type: 'split', txnId: 'tx1' } },
    lend('tx2', 25000),
  ]);
  assert.strictEqual(idx.get('tx1'), 80000);
  assert.strictEqual(idx.get('tx2'), 25000);
  assert.strictEqual(idx.has('tx3'), false);
});

test('my share is the bill minus what friends owe, never negative', () => {
  assert.strictEqual(myShareRupees(1000, 50000), 500);
  assert.strictEqual(myShareRupees(-1000, 50000), 500);
  assert.strictEqual(myShareRupees(1000, 0), 1000);
  assert.strictEqual(myShareRupees(300, 50000), 0);
});

test('equal split: the parts always add up, the user keeps the odd paisa', () => {
  assert.deepStrictEqual(equalSplit(100000, 1), { mine: 50000, each: 50000 });
  assert.deepStrictEqual(equalSplit(100000, 2), { mine: 33334, each: 33333 });
  const { mine, each } = equalSplit(120000, 3);
  assert.strictEqual(mine + each * 3, 120000);
});

test('a split needs a friend and shares that fit in the bill', () => {
  assert.strictEqual(splitProblem(100000, []), 'Add at least one friend.');
  assert.strictEqual(splitProblem(100000, [0]), 'Every friend needs a share above ₹0.');
  assert.strictEqual(splitProblem(100000, [60000, 50000]), 'Friends’ shares add up to more than the bill.');
  assert.strictEqual(splitProblem(100000, [50000]), null);
  assert.strictEqual(splitProblem(100000, [100000]), null);
});

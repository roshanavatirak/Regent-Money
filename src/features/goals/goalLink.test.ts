import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyPaymentLink, currentLink, defaultGoalAmount, findSavedPayment, freeInAccount, goalLinkTarget, offeredGoals, savedOf, validGoalLink } from './goalLink';

const goal = (id: string, bank: string | undefined, entries: any[] = []): any => ({
  id, name: id, targetAmount: 100000, currentAmount: 0, linkedBankId: bank, entries, createdAt: '2026-01-01',
});

const stash = goal('stash', 'bob', []);
const goa = goal('goa', 'bob', [{ id: 'o', amount: 12000, at: '2026-12-01', type: 'save' }]);
const car = goal('car', 'sbi', []);
const goals = [stash, goa, car];

describe('Which goals the tag sheet offers', () => {
  it('money in: the payment\'s own account', () => {
    assert.deepEqual(goalLinkTarget({ type: 'credit', ownAccountId: 'bob', goals }), { accountId: 'bob', direction: 'add' });
    assert.equal(goalLinkTarget({ type: 'credit', ownAccountId: 'hdfc', goals }), null);
  });

  it('self transfer out into a goal account: added there', () => {
    assert.deepEqual(goalLinkTarget({ type: 'debit', ownAccountId: 'hdfc', tag: 'self_transfer', transferTo: 'sbi', goals }), { accountId: 'sbi', direction: 'add' });
  });

  it('money out of a goal account: taken out, only from goals with money', () => {
    assert.deepEqual(goalLinkTarget({ type: 'debit', ownAccountId: 'bob', tag: 'shopping', goals }), { accountId: 'bob', direction: 'take' });
    assert.equal(goalLinkTarget({ type: 'debit', ownAccountId: 'sbi', tag: 'shopping', goals }), null);
    assert.deepEqual(offeredGoals(goals, 'bob', 'take').map((g) => g.id), ['goa']);
    assert.deepEqual(offeredGoals(goals, 'bob', 'add').map((g) => g.id), ['stash', 'goa']);
  });

  it('never takes out more than is saved', () => {
    assert.equal(defaultGoalAmount(30000, goa, 'take'), 12000);
    assert.equal(defaultGoalAmount(-8000, goa, 'take'), 8000);
    assert.equal(defaultGoalAmount(30000, stash, 'add'), 30000);
  });
});

describe('Linking a payment', () => {
  const linked = applyPaymentLink(goals, 'inc_1', { goalId: 'stash', amount: 30000, direction: 'add', entryId: 'e1', kind: 'income', at: '2026-12-10' });

  it('adds an entry that remembers the payment', () => {
    const s = linked.find((g) => g.id === 'stash')!;
    assert.equal(s.currentAmount, 30000);
    assert.equal(s.entries[0].sourceTxnId, 'inc_1');
    assert.deepEqual(currentLink(linked, 'inc_1'), { goalId: 'stash', amount: 30000, direction: 'add' });
  });

  it('moves it to another goal', () => {
    const moved = applyPaymentLink(linked, 'inc_1', { goalId: 'goa', amount: 10000, direction: 'add', entryId: 'e2', kind: 'income', at: '2026-12-10' });
    assert.equal(savedOf(moved.find((g) => g.id === 'stash')!), 0);
    assert.equal(moved.find((g) => g.id === 'goa')!.currentAmount, 22000);
  });

  it('takes it off', () => {
    const off = applyPaymentLink(linked, 'inc_1', null);
    assert.equal(currentLink(off, 'inc_1'), null);
    assert.equal(off.find((g) => g.id === 'stash')!.currentAmount, 0);
    assert.equal(off.find((g) => g.id === 'car'), car); // untouched goals stay the same object
  });

  it('a withdrawal lowers the saved amount', () => {
    const out = applyPaymentLink(goals, 'txn_9', { goalId: 'goa', amount: 8000, direction: 'take', entryId: 'w', kind: 'transaction', at: '2026-12-12' });
    assert.equal(out.find((g) => g.id === 'goa')!.currentAmount, 4000);
  });
});

describe('Goal pick still fits', () => {
  const link = { goalId: 'goa', amount: 30000, direction: 'add' as const };
  it('keeps a pick that fits and caps it at the payment', () => {
    assert.deepEqual(validGoalLink(goals, { type: 'credit', accountId: 'bob', amount: 20000 }, link), { ...link, amount: 20000, accountId: 'bob' });
  });
  it('drops a pick when the account or type changed', () => {
    assert.equal(validGoalLink(goals, { type: 'credit', accountId: 'hdfc', amount: 30000 }, link), null);
    assert.equal(validGoalLink(goals, { type: 'debit', accountId: 'bob', amount: 30000 }, link), null);
  });
  it('caps a take-out at what is saved', () => {
    const take = { goalId: 'goa', amount: 50000, direction: 'take' as const };
    assert.deepEqual(validGoalLink(goals, { type: 'debit', accountId: 'bob', tag: 'shopping', amount: 50000 }, take), { ...take, amount: 12000, accountId: 'bob' });
  });
});

describe('Finding the row an import saved', () => {
  const rows = [
    { id: 'a', amount: 500, timestamp: 1000, bankProfileId: 'bob' },
    { id: 'b', amount: 500, timestamp: 5000, bankProfileId: 'bob' },
    { id: 'c', amount: 500, timestamp: 1000, bankProfileId: 'sbi' },
  ];
  it('picks the closest in time in that account', () => {
    assert.equal(findSavedPayment(rows, { accountId: 'bob', amount: 500, timestamp: 4000 }), 'b');
  });
  it('skips rows already taken', () => {
    assert.equal(findSavedPayment(rows, { accountId: 'bob', amount: 500, timestamp: 4000 }, new Set(['b'])), 'a');
  });
  it('finds nothing for another amount', () => {
    assert.equal(findSavedPayment(rows, { accountId: 'bob', amount: 501, timestamp: 1000 }), null);
  });
});

describe('Free money in an account', () => {
  it('is the balance minus what its goals hold', () => {
    assert.equal(freeInAccount(goals, 'bob', 30000), 18000); // Goa trip holds 12,000
    assert.equal(freeInAccount(goals, 'bob', 10000), 0);
  });
  it('leaves out what this payment already put in', () => {
    const linked = applyPaymentLink(goals, 'inc_1', { goalId: 'stash', amount: 10000, direction: 'add', entryId: 'e', kind: 'income', at: '2026-12-10' });
    assert.equal(freeInAccount(linked, 'bob', 30000), 8000);
    assert.equal(freeInAccount(linked, 'bob', 30000, 'inc_1'), 18000);
  });
  it('caps an add at what is free', () => {
    const link = { goalId: 'stash', amount: 30000, direction: 'add' as const };
    assert.deepEqual(validGoalLink(goals, { type: 'credit', accountId: 'bob', amount: 30000 }, link, { balanceOf: () => 30000 }), { ...link, amount: 18000, accountId: 'bob' });
    assert.equal(validGoalLink(goals, { type: 'credit', accountId: 'bob', amount: 30000 }, link, { balanceOf: () => 12000 }), null);
  });
});

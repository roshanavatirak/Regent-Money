import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NOT_LINKED, freeInAccount, heldByPlace, normalizePlaces, placeIncreases, placesOf } from './goalAccounts';
import { goalLinkTarget, offeredGoals, applyPaymentLink, validGoalLink } from './goalLink';
import { validateBankDeposit } from './services/goalBankAllocationService';

const e = (id: string, amount: number, type: 'save' | 'withdraw' | 'opening', bankId?: string | null) => ({ id, amount, at: '2026-12-01', type, ...(bankId !== undefined ? { bankId } : {}) });
const goal = (id: string, extra: any): any => ({ id, name: id, targetAmount: 100000, currentAmount: 0, committedMonthly: 0, createdAt: '2026-11-01', entries: [], ...extra });

describe('A goal kept in several accounts', () => {
  const stash = goal('g1', {
    keptIn: ['bob', 'cash_1', NOT_LINKED],
    entries: [e('o', 15000, 'opening'), e('a', 10000, 'save', 'cash_1'), e('b', 2000, 'withdraw', 'cash_1'), e('c', 3000, 'save', NOT_LINKED)],
  });
  const other = goal('g2', { linkedBankId: 'bob', entries: [e('x', 7000, 'save')] });

  it('keeps each saving in its own account; older entries count in the first', () => {
    assert.deepEqual(heldByPlace(stash), { bob: 15000, cash_1: 8000, none: 3000 });
  });

  it('an older goal with one account keeps everything there', () => {
    assert.deepEqual(placesOf(other), ['bob']);
    assert.deepEqual(heldByPlace(other), { bob: 7000 });
  });

  it('free money in an account counts every goal kept there', () => {
    assert.equal(freeInAccount(25000, [stash, other], 'bob'), 3000);
    assert.equal(freeInAccount(8000, [stash, other], 'cash_1'), 0);
  });

  it('adding more than is free is blocked, with the free amount', () => {
    const bob = { id: 'bob', bankName: 'Bank of Baroda', accountNumberSuffix: '6002', currentBalance: 25000 } as any;
    assert.equal(validateBankDeposit(bob, [stash, other], 3000).valid, true);
    const v = validateBankDeposit(bob, [stash, other], 3001);
    assert.equal(v.valid, false);
    assert.equal(v.maxAllowed, 3000);
  });

  it('taking an account off moves its share to the first place, which must have room', () => {
    assert.deepEqual(placeIncreases(stash, ['bob', NOT_LINKED]), { bob: 8000 });
    assert.deepEqual(placeIncreases(stash, ['bob', 'cash_1', NOT_LINKED, 'sbi']), {});
  });

  it('only "not linked" is not linked at all', () => {
    assert.deepEqual(normalizePlaces([NOT_LINKED]), []);
    assert.deepEqual(normalizePlaces(['bob', 'bob', NOT_LINKED]), ['bob', NOT_LINKED]);
  });
});

describe('Tagging a payment into a goal kept in several accounts', () => {
  const stash = goal('g1', { keptIn: ['bob', 'sbi'], entries: [e('a', 20000, 'save', 'bob')] });

  it('a payment into SBI offers the goal, and its money lands in SBI', () => {
    const t = goalLinkTarget({ type: 'credit', ownAccountId: 'sbi', goals: [stash] });
    assert.deepEqual(t, { accountId: 'sbi', direction: 'add' });
    const link = validGoalLink([stash], { type: 'credit', accountId: 'sbi', amount: 5000 }, { goalId: 'g1', amount: 5000, direction: 'add' });
    assert.equal(link?.accountId, 'sbi');
    const [after] = applyPaymentLink([stash], 'txn_1', { ...link!, entryId: 'l1', kind: 'income', at: '2026-12-10' });
    assert.deepEqual(heldByPlace(after), { bob: 20000, sbi: 5000 });
  });

  it('money out of SBI can only take what the goal keeps in SBI', () => {
    assert.equal(goalLinkTarget({ type: 'debit', ownAccountId: 'sbi', goals: [stash] }), null);
    assert.deepEqual(offeredGoals([stash], 'bob', 'take').map((g) => g.id), ['g1']);
  });
});

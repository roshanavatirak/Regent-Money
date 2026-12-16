import assert from 'node:assert';
import { test } from 'node:test';
import {
  balanceForOwed,
  cleanDueDay,
  daysUntil,
  dueInWords,
  isCreditCardProfile,
  limitUsedPercent,
  nextBill,
  nextDueDate,
  owedOn,
  totalOwed,
} from './creditCardLogic';

test('isCreditCardProfile: by account type or id', () => {
  assert.equal(isCreditCardProfile({ accountType: 'Credit Card' }), true);
  assert.equal(isCreditCardProfile({ accountType: 'credit card' }), true);
  assert.equal(isCreditCardProfile({ id: 'cc_123' }), true);
  assert.equal(isCreditCardProfile({ accountType: 'Savings', id: 'bank_1' }), false);
  assert.equal(isCreditCardProfile(null), false);
});

test('owed is the negative balance, never below 0', () => {
  assert.equal(owedOn({ currentBalance: -5000.5 }), 5000.5);
  assert.equal(owedOn({ currentBalance: 200 }), 0);
  assert.equal(owedOn({ currentBalance: '-120' }), 120);
  assert.equal(totalOwed([{ currentBalance: -100 }, { currentBalance: -50.25 }, { currentBalance: 10 }]), 150.25);
  assert.equal(balanceForOwed(5000), -5000);
  assert.equal(balanceForOwed(-3), -0);
});

test('limit used counts only cards with a limit', () => {
  assert.equal(limitUsedPercent([{ currentBalance: -100 }]), null);
  assert.equal(limitUsedPercent([{ currentBalance: -2500, creditLimit: 10000 }, { currentBalance: -9000 }]), 25);
  assert.equal(limitUsedPercent([{ currentBalance: -20000, creditLimit: 10000 }]), 100);
});

test('cleanDueDay keeps 1-31 only', () => {
  assert.equal(cleanDueDay('18'), 18);
  assert.equal(cleanDueDay(0), null);
  assert.equal(cleanDueDay(32), null);
  assert.equal(cleanDueDay('x'), null);
});

test('nextDueDate: today counts, past days roll to next month, short months clamp', () => {
  const now = new Date(2026, 11, 14, 20, 0); // 14 Dec 2026, evening
  assert.deepEqual(nextDueDate(18, now), new Date(2026, 11, 18));
  assert.deepEqual(nextDueDate(14, now), new Date(2026, 11, 14));
  assert.deepEqual(nextDueDate(5, now), new Date(2027, 0, 5));
  assert.deepEqual(nextDueDate(31, new Date(2027, 1, 10)), new Date(2027, 1, 28));
  assert.equal(daysUntil(new Date(2026, 11, 18), now), 4);
});

test('nextBill: soonest card that owes and has a due day', () => {
  const now = new Date(2026, 11, 14);
  const cards = [
    { id: 'a', currentBalance: -100, billDueDay: 2 },
    { id: 'b', currentBalance: -8200, billDueDay: 18 },
    { id: 'c', currentBalance: 0, billDueDay: 15 },
    { id: 'd', currentBalance: -50 },
  ];
  const bill = nextBill(cards, now);
  assert.equal(bill?.card.id, 'b');
  assert.equal(bill?.days, 4);
  assert.equal(bill?.owed, 8200);
  assert.equal(nextBill([{ currentBalance: -1 }], now), null);
  assert.equal(dueInWords(0), 'today');
  assert.equal(dueInWords(1), 'tomorrow');
  assert.equal(dueInWords(4), 'in 4 days');
});

import assert from 'node:assert';
import { test } from 'node:test';
import {
  bucketCategorySpend,
  bucketOf,
  budgetLimit,
  budgetLimitError,
  bucketBudgetError,
  movedBuckets,
  fitBudgetsToPlan,
  splitLimitError,
  bucketTotals,
  isPlannedSpending,
  planAmounts,
  planCategory,
  emptyPlan,
  isValidSplit,
  percentsFromAmounts,
  plannedSalary,
  splitAmounts,
  splitLabel,
} from './salaryPlanModel.ts';

test('splits are whole percents adding up to 100', () => {
  assert.ok(isValidSplit({ needs: 50, wants: 30, savings: 20 }));
  assert.ok(!isValidSplit({ needs: 50, wants: 30, savings: 25 }));
  assert.ok(!isValidSplit({ needs: 50.5, wants: 29.5, savings: 20 }));
  assert.ok(!isValidSplit(null));
  assert.strictEqual(splitLabel({ needs: 60, wants: 20, savings: 20 }), '60·20·20');
});

test('rupee amounts always add up to the salary', () => {
  assert.deepStrictEqual(splitAmounts(60000, { needs: 50, wants: 30, savings: 20 }), { needs: 30000, wants: 18000, savings: 12000 });
  const odd = splitAmounts(33333, { needs: 33, wants: 33, savings: 34 });
  assert.strictEqual(odd.needs + odd.wants + odd.savings, 33333);
});

test('rupees typed for my split are shown exactly, until the salary changes', () => {
  const plan = {
    split: { needs: 34, wants: 15, savings: 51 },
    customSplit: { needs: 34, wants: 15, savings: 51 },
    customMode: 'amount' as const,
    customAmounts: { needs: 10000, wants: 4500, savings: 14792 },
  };
  assert.deepStrictEqual(planAmounts(plan, 29292), { needs: 10000, wants: 4500, savings: 14792 });
  // New salary: same proportions
  assert.deepStrictEqual(planAmounts(plan, 40000), { needs: 13600, wants: 6000, savings: 20400 });
  // A preset in use: from its percents
  const preset = { needs: 50, wants: 30, savings: 20 };
  assert.deepStrictEqual(planAmounts({ ...plan, split: preset }, 29292), splitAmounts(29292, preset));
});

test('a split typed in rupees becomes percents that add to 100', () => {
  assert.deepStrictEqual(percentsFromAmounts(60000, { needs: 35000, wants: 12000, savings: 13000 }), { needs: 58, wants: 20, savings: 22 });
  const p = percentsFromAmounts(70000, { needs: 23333, wants: 23333, savings: 23334 });
  assert.strictEqual(p.needs + p.wants + p.savings, 100);
});

test('categories default to needs or wants, and the user can move them', () => {
  assert.strictEqual(bucketOf('rent'), 'need');
  assert.strictEqual(bucketOf('Groceries'), 'need');
  assert.strictEqual(bucketOf('food'), 'want');
  assert.strictEqual(bucketOf('custom_haircut_123'), 'want');
  assert.strictEqual(bucketOf('food', { food: 'need' }), 'need');
  assert.strictEqual(bucketOf('rent', { rent: 'want' }), 'want');
  // Old names use the current category, and its move
  assert.strictEqual(planCategory('bill_payments'), 'bills');
  assert.strictEqual(bucketOf('bill_payments'), 'need');
  assert.strictEqual(bucketOf('bill_payments', { bills: 'want' }), 'want');
});

test('money sent to people is not in the plan', () => {
  assert.ok(!isPlannedSpending('transfer'));
  assert.ok(!isPlannedSpending('money_transfer'));
  // Investments are in the plan, under Savings (they can be moved like any category)
  assert.ok(isPlannedSpending('sip'));
  assert.ok(isPlannedSpending('food'));
  assert.ok(isPlannedSpending('bill_payments'));
});

test('salary: typed beats seen; two salaries this cycle add up; else the latest recent one', () => {
  const start = Date.UTC(2026, 9, 31);
  const DAY = 86_400_000;
  assert.deepStrictEqual(plannedSalary({ salary: 55000 }, [{ timestamp: start + DAY, amount: 60000 }], start), { amount: 55000, seenAt: null });
  assert.strictEqual(plannedSalary({ salary: null }, [{ timestamp: start + DAY, amount: 60000 }, { timestamp: start + 15 * DAY, amount: 20000 }], start)!.amount, 80000);
  assert.strictEqual(plannedSalary({ salary: null }, [{ timestamp: start - 2 * DAY, amount: 58000 }], start)!.amount, 58000);
  assert.strictEqual(plannedSalary({ salary: null }, [{ timestamp: start - 60 * DAY, amount: 58000 }], start), null);
  assert.strictEqual(emptyPlan().active, false);
});

test('this cycle: needs, wants, and savings from goals and SIP', () => {
  const start = Date.UTC(2026, 9, 31);
  const end = Date.UTC(2026, 10, 29, 23);
  const at = (d: number) => Date.UTC(2026, 10, d);
  const txs = [
    { id: '1', amount: 15000, category: 'rent', timestamp: at(2) },
    { id: '2', amount: 3548, category: 'food', timestamp: at(5) },
    { id: '3', amount: 4000, category: 'investment', timestamp: at(6) },
    { id: '4', amount: 5000, category: 'self_transfer', timestamp: at(7) },
    { id: '5', amount: 900, category: 'groceries', timestamp: at(8), type: 'credit' },
    { id: '6', amount: 700, category: 'food', timestamp: at(8), isDeleted: true },
    { id: '7', amount: 1000, category: 'shopping', timestamp: Date.UTC(2026, 9, 20) },
    { id: '8', amount: 2000, category: 'transfer', timestamp: at(9) },
  ];
  const goals = [
    { amount: 3000, at: '2026-11-10', type: 'save' },
    { amount: 500, at: '2026-11-11', type: 'withdraw' },
    { amount: 2000, at: '2026-10-01', type: 'save' },
  ];
  const t = bucketTotals({
    transactions: txs,
    goalEntries: goals,
    start,
    end,
    spend: (tx) => Math.abs(Number(tx.amount)),
    excluded: (tx) => tx.category === 'self_transfer',
  });
  assert.deepStrictEqual(t, { needs: 15000, wants: 3548, savings: 7000 });
});

test('monthly budget + savings can never be more than the salary', () => {
  // The case on screen: ₹26,968 salary, 44·0·56 → ₹11,968 needs + wants, ₹15,000 savings
  const amounts = { needs: 11968, wants: 0, savings: 15000 };
  const limit = budgetLimit({ active: true }, amounts, 26968);
  assert.strictEqual(limit?.max, 11968);
  assert.ok(budgetLimitError(20000, limit)?.includes('Needs + Wants'));
  assert.strictEqual(budgetLimitError(11968, limit), null);
  // No plan on: the salary is the limit
  const noPlan = budgetLimit({ active: false }, amounts, 26968);
  assert.strictEqual(noPlan?.max, 26968);
  assert.strictEqual(budgetLimitError(20000, noPlan), null);
  assert.ok(budgetLimitError(30000, noPlan)?.includes('salary'));
  // No salary known: nothing to check against
  assert.strictEqual(budgetLimitError(1e6, budgetLimit({ active: true }, amounts, null)), null);
});

test('a split must leave room for the monthly budget', () => {
  assert.ok(splitLimitError({ needs: 11968, wants: 0, savings: 15000 }, 26968, 20000));
  assert.strictEqual(splitLimitError({ needs: 13484, wants: 8090, savings: 5394 }, 26968, 20000), null);
  assert.strictEqual(splitLimitError({ needs: 1, wants: 0, savings: 26967 }, 26968, null), null);
});

test('category budgets must fit their plan part', () => {
  const parts = { needs: 11968, wants: 0, savings: 15000 };
  // The case on screen: Wants is ₹0 but Food & Dining and Google Play have budgets
  const items = [
    { category: 'rent', amount: 3000 },
    { category: 'groceries', amount: 1800 },
    { category: 'food', amount: 4000 },
  ];
  assert.ok(bucketBudgetError(items, parts)?.includes('₹0 to Wants'));
  // Moved to Needs, they fit
  assert.strictEqual(bucketBudgetError(items, parts, { food: 'need' }), null);
  // Needs over its part
  assert.ok(bucketBudgetError([{ category: 'rent', amount: 12000 }], parts)?.includes('Needs categories'));
  // No plan: nothing to check
  assert.strictEqual(bucketBudgetError(items, null), null);
});

test('moving a category out of an overflowing part is allowed', () => {
  const parts = { needs: 11968, wants: 0, savings: 15000 };
  const items = [
    { category: 'food', amount: 4000 },
    { category: 'entertainment', amount: 2500 },
  ];
  // Food moves to Needs: Wants still overflows (entertainment), but Needs is fine
  assert.strictEqual(bucketBudgetError(items, parts, { food: 'need' }, 'need'), null);
  // Moving into Wants when Wants is ₹0 is blocked
  assert.ok(bucketBudgetError([{ category: 'rent', amount: 3000 }], parts, { rent: 'want' }, 'want'));
});

test('a new cycle never copies a budget that breaks the plan', () => {
  const parts = { needs: 11968, wants: 0, savings: 15000 };
  const limit = budgetLimit({ active: true }, parts, 26968);
  const children = [
    { category: 'rent', limitAmount: 3000 },
    { category: 'groceries', limitAmount: 1800 },
    { category: 'food', limitAmount: 4000 },
  ];
  const fit = fitBudgetsToPlan(20000, children, limit, parts);
  assert.strictEqual(fit.overall, 11968);
  assert.deepStrictEqual(fit.children.map((c) => c.category), ['rent', 'groceries']);
  assert.deepStrictEqual(fit.dropped.map((c) => c.category), ['food']);
  // No salary known: copied as it was
  const asIs = fitBudgetsToPlan(20000, children, null, null);
  assert.strictEqual(asIs.overall, 20000);
  assert.strictEqual(asIs.children.length, 3);
});

test('categories can be moved to Savings too', () => {
  // Investments default to Savings; anything can be moved there
  assert.strictEqual(bucketOf('sip'), 'save');
  assert.strictEqual(bucketOf('food', { food: 'save' }), 'save');
  // Moving back to the default drops the override
  assert.deepStrictEqual(movedBuckets({ food: 'save' }, 'food', 'want'), {});
  assert.deepStrictEqual(movedBuckets({}, 'rent', 'want'), { rent: 'want' });
  // Savings categories must fit the Savings part
  const parts = { needs: 11968, wants: 0, savings: 15000 };
  assert.ok(bucketBudgetError([{ category: 'sip', amount: 16000 }], parts, {}, 'save')?.includes('Savings categories'));
  assert.strictEqual(bucketBudgetError([{ category: 'food', amount: 4000 }], parts, { food: 'save' }, 'save'), null);
});

test('bucketCategorySpend lists a part\'s categories, largest first', () => {
  const day = Date.UTC(2026, 11, 5);
  const txs = [
    { type: 'debit', amount: 500, category: 'food', timestamp: day },
    { type: 'debit', amount: 260, category: 'shopping', timestamp: day },
    { type: 'debit', amount: 40, category: 'food', timestamp: day },
    { type: 'credit', amount: 999, category: 'food', timestamp: day },
  ];
  const args = { transactions: txs, start: day - 1, end: day + 1, spend: (tx: any) => tx.amount, excluded: () => false };
  const wants = bucketCategorySpend({ ...args, side: 'want' });
  const total = bucketTotals({ ...args, goalEntries: [] });
  assert.equal(wants.reduce((n, r) => n + r.amount, 0), total.wants);
  assert.ok(wants.length >= 1 && wants[0].amount >= (wants[1]?.amount ?? 0));
});

import assert from 'node:assert';
import { test } from 'node:test';
import { categoryForTransaction, prepareRules } from './categoryEngine.ts';
import { ALL_BRANDS } from './merchantDictionary.ts';
import { getCategory } from '../constants/categories.ts';
import { predictTagForTransaction } from '../constants/transactionTags.ts';

// Phase 5: SMS, scans and manual entry use the same engine as voice (categoryForTransaction).

const cat = (merchant: string, more: Partial<Parameters<typeof categoryForTransaction>[0]> = {}) =>
  categoryForTransaction({ merchant, ...more }).category;

test('every dictionary brand, written the way an SMS or statement writes it', () => {
  const wrong = ALL_BRANDS.filter((b) => getCategory(cat(`${b.name.toUpperCase()} PVT LTD`)).id !== getCategory(b.category).id);
  assert.deepStrictEqual(wrong.map((b) => b.name), []);
});

test("the person's saved rule always wins", () => {
  const rules = prepareRules([{ merchant: 'swiggy', category: 'groceries' }]);
  const r = categoryForTransaction({ merchant: 'SWIGGY BANGALORE', rules });
  assert.deepStrictEqual([r.category, r.source], ['groceries', 'rule']);
  assert.strictEqual(predictTagForTransaction('SWIGGY BANGALORE', undefined, 'debit', { swiggy: 'groceries' }), 'groceries');
});

test('what the message says beats the name', () => {
  assert.strictEqual(cat('CRED', { body: 'Rs 5000 paid towards your HDFC Credit Card via CRED' }), 'card_bill');
  assert.strictEqual(cat('ACME TECHNOLOGIES', { type: 'credit', isSalary: true }), 'salary');
  assert.strictEqual(cat('SBI ATM S1BW000123', { kind: 'cash_withdrawal' }), 'cash_withdrawals');
});

test("the person's own tags and clear words in the name", () => {
  const customTags = [{ id: 'gym', label: 'Gym' }];
  assert.strictEqual(cat('GYM MEMBERSHIP', { customTags }), 'gym');
  assert.strictEqual(cat('Sharma Medical Store'), 'medical');
});

test('no guess stays Misc, or Money in for a credit; a refund from a brand is still money in', () => {
  assert.strictEqual(cat('XYZ ENTERPRISES'), 'miscellaneous');
  assert.strictEqual(cat(''), 'miscellaneous');
  assert.strictEqual(cat('XYZ', { type: 'credit' }), 'money_received');
  assert.notStrictEqual(cat('AMAZON', { type: 'credit' }), 'shopping');
});

test('never throws, whatever arrives', () => {
  const junk = [null, undefined, '😀'.repeat(500), 'स्विग्गी'.repeat(100), '\u0000‮', 'a'.repeat(10_000)];
  for (const m of junk) {
    const r = categoryForTransaction({ merchant: m as string, body: m as string });
    assert.ok(typeof r.category === 'string' && r.category.length > 0);
  }
  assert.ok(categoryForTransaction(null as never).category);
});

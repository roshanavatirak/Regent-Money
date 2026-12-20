import assert from 'node:assert';
import { test } from 'node:test';
import { ownTags, paymentCount, placeOwnTags, NEVER_COUNTED, SWITCHABLE_MONEY_IN, SWITCHABLE_MONEY_OUT } from './whatCounts.ts';

test('own tags: once each, by stored id, built-in names left out, sorted', () => {
  const tags = ownTags(['Office reimbursement', 'Food', 'freelance', 'Freelance'], [{ id: 'custom_haircut_mhx2k9a1', label: 'Haircut' }]);
  assert.deepStrictEqual(
    tags.map((t) => [t.id, t.title]),
    [
      ['freelance', 'freelance'],
      ['custom_haircut_mhx2k9a1', 'Haircut'],
      ['office_reimbursement', 'Office reimbursement'],
    ],
  );
});

test('nothing is both switchable and never counted', () => {
  const fixed = new Set(NEVER_COUNTED.map((t) => t.id));
  for (const t of [...SWITCHABLE_MONEY_OUT, ...SWITCHABLE_MONEY_IN]) assert.ok(!fixed.has(t.id), t.id);
});

test('own tags sit where they are used: mostly out, mostly in, or not used yet', () => {
  const tags = ownTags(['Laptop', 'Freelance', 'Haircut', 'Google Play Console']);
  const debits = [{ category: 'Laptop' }, { category: 'laptop' }, { category: 'haircut' }, { category: 'freelance' }, { category: 'Laptop', isDeleted: true }];
  const credits = [{ category: 'Freelance' }, { category: 'freelance' }, { category: 'food' }];
  const placed = placeOwnTags(tags, debits, credits);
  assert.deepStrictEqual(placed.out.map((t) => [t.title, t.outCount]), [['Haircut', 1], ['Laptop', 2]]);
  assert.deepStrictEqual(placed.in.map((t) => [t.title, t.inCount, t.outCount]), [['Freelance', 2, 1]]);
  assert.deepStrictEqual(placed.unused.map((t) => t.title), ['Google Play Console']);
  assert.strictEqual(paymentCount(1), '1 payment');
  assert.strictEqual(paymentCount(12), '12 payments');
});

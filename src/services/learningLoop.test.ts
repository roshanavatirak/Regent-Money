import assert from 'node:assert';
import { test } from 'node:test';
import { mmkvStorage } from '../db/mmkv.ts';
import { classifyCategory, findSavedRule, prepareRules } from './categoryEngine.ts';
import { getCategoryHistory, recordCategoryChoice } from './categoryHistory.ts';
import { predictTagForTransaction } from '../constants/transactionTags.ts';
import { withEngineCategory } from '../features/voice/draftCategory.ts';

const rule = (merchant: string, category = 'food') => ({ merchant, category });
const find = (name: string, ...rules: Array<{ merchant: string; category: string }>) =>
  findSavedRule([name], prepareRules(rules))?.rule.merchant ?? null;

test('saved rules: same name, same sound, or every word, never part of a word', () => {
  assert.strictEqual(find('Swiggy', rule('swiggy')), 'swiggy');
  assert.strictEqual(find('SWIGGY BANGALORE', rule('swiggy')), 'swiggy');
  assert.strictEqual(find('sviggy', rule('swiggy')), 'swiggy');
  assert.strictEqual(find('swiggyupi', rule('swiggy')), 'swiggy');
  assert.strictEqual(find('maharash sbin ticket', rule('maharash sbin')), 'maharash sbin');
  assert.strictEqual(find('शर्मा स्टोर', rule('sharma store')), 'sharma store');
  // Not part of a word, and not a longer saved name inside a shorter one
  assert.strictEqual(find('Coca Cola', rule('ola')), null);
  assert.strictEqual(find('kumarsharma', rule('sharma')), null);
  // A one-word UPI-style name may start with a saved name of 5+ letters
  assert.strictEqual(find('sharmaji', rule('sharma')), 'sharma');
  assert.strictEqual(find('swiggy', rule('swiggy instamart')), null);
  assert.strictEqual(find('ab', rule('ab')), 'ab');
  assert.strictEqual(find('ab store', rule('ab')), null);
  // The most specific saved name wins
  assert.strictEqual(find('swiggy instamart order', rule('swiggy'), rule('swiggy instamart', 'groceries')), 'swiggy instamart');
});

test('the SMS path uses the same matching', () => {
  const learned = { ola: 'transport', swiggy: 'groceries' };
  assert.strictEqual(predictTagForTransaction('Coca Cola Bottlers', undefined, 'debit', learned), predictTagForTransaction('Coca Cola Bottlers'));
  assert.strictEqual(predictTagForTransaction('SWIGGY BANGALORE', undefined, 'debit', learned), 'groceries');
});

test('a name the person gave a payee is used next time, and always shown', () => {
  const aliases = { 'स्विग्गी': 'Swiggy Food', 'movie tickets rahul': 'Rahul' };
  const r = classifyCategory({ sentence: 'स्विग्गी पर 400', aliases });
  assert.deepStrictEqual([r.merchant.display, r.merchant.fromAlias, r.category], ['Swiggy Food', true, 'food']);
  const d = withEngineCategory(
    { type: 'debit' as const, merchant: 'Movie Tickets Rahul', category: 'miscellaneous' },
    'movie tickets rahul ko 500',
    { rules: [], customTags: [], fromAi: false, namesAsSaid: true, aliases },
  );
  assert.strictEqual(d.merchant, 'Rahul');
  // A blank chosen name stays blank
  assert.strictEqual(classifyCategory({ sentence: 'xyz 200', merchant: 'xyz', aliases: { xyz: '' } }).merchant.display, '');
});

test('what the person picked before is the next guess, and a new habit overtakes an old one', () => {
  mmkvStorage.delete?.('merchant_category_history_v1');
  recordCategoryChoice('Sharma Store', 'groceries');
  recordCategoryChoice('Sharma Store', 'groceries');
  const history = getCategoryHistory();
  assert.deepStrictEqual(history['sharma store'], { groceries: 2 });
  const r = classifyCategory({ sentence: 'sharma store 640', merchant: 'sharma store', history });
  assert.deepStrictEqual([r.category, r.source], ['groceries', 'history']);

  recordCategoryChoice('Sharma Store', 'medical');
  recordCategoryChoice('Sharma Store', 'medical');
  recordCategoryChoice('Sharma Store', 'medical');
  assert.deepStrictEqual(getCategoryHistory()['sharma store'], { medical: 3 });
});

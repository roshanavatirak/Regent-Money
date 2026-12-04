import assert from 'node:assert';
import { test } from 'node:test';
import { withEngineCategory, type EngineContext } from './draftCategory.ts';

const ctx = (over: Partial<EngineContext> = {}): EngineContext => ({
  rules: [],
  customTags: [],
  fromAi: false,
  namesAsSaid: false,
  ...over,
});
const draft = (merchant: string, category = 'miscellaneous', type: 'debit' | 'credit' = 'debit') => ({
  type,
  merchant,
  category,
  amount: 400,
});

test('a payee said in Hindi shows in English, unless the setting keeps it as said', () => {
  const d = withEngineCategory(draft('स्विग्गी'), 'स्विग्गी पर ₹400', ctx());
  assert.deepStrictEqual([d.merchant, d.category, d.categoryBand, d.spokenMerchant], ['Swiggy', 'food', 'sure', 'स्विग्गी']);
  assert.strictEqual(d.categoryReason, 'Swiggy is Food');
  const kept = withEngineCategory(draft('स्विग्गी'), 'स्विग्गी पर ₹400', ctx({ namesAsSaid: true }));
  assert.deepStrictEqual([kept.merchant, kept.category], ['स्विग्गी', 'food']);
});

test("the person's saved rule and custom tags are used", () => {
  const ruled = withEngineCategory(draft('Swiggy'), 'swiggy 300', ctx({ rules: [{ merchant: 'swiggy', category: 'groceries' }] }));
  assert.deepStrictEqual([ruled.category, ruled.categoryReason], ['groceries', 'You always tag Swiggy as Groceries']);
  const gym = withEngineCategory(draft(''), 'gym 1500', ctx({ customTags: [{ id: 'gym', label: 'Gym' }] }));
  assert.strictEqual(gym.category, 'gym');
});

test("the AI's category counts only with a word that was said", () => {
  // Only the AI knows "birthday" means a gift: set, but marked for checking
  const withWord = withEngineCategory({ ...draft('Xyz', 'gifts'), categoryEvidence: 'birthday' }, 'xyz birthday 300', ctx({ fromAi: true }));
  assert.deepStrictEqual([withWord.category, withWord.categoryBand], ['gifts', 'check']);
  // The AI and a word said agree: sure
  const agreed = withEngineCategory({ ...draft('Xyz', 'medical'), categoryEvidence: 'dawai' }, 'xyz dawai 300', ctx({ fromAi: true }));
  assert.deepStrictEqual([agreed.category, agreed.categoryBand], ['medical', 'sure']);
  const noWord = withEngineCategory({ ...draft('Xyz', 'medical'), categoryEvidence: 'dawai' }, 'xyz 300', ctx({ fromAi: true }));
  assert.deepStrictEqual([noWord.category, noWord.categoryBand], ['miscellaneous', 'choose']);
  assert.strictEqual(noWord.categoryOptions?.length, 3);
});

test('no guess for money in is "money in", not misc', () => {
  const d = withEngineCategory(draft('Xyz', 'miscellaneous', 'credit'), 'xyz 300 aaye', ctx());
  assert.strictEqual(d.category, 'money_received');
});

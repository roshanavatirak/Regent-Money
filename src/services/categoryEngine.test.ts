import assert from 'node:assert';
import { test } from 'node:test';
import { BUILT_IN_LABELS, classifyCategory, type CategoryInput } from './categoryEngine.ts';
import { ALL_BRANDS, brandByAlias } from './merchantDictionary.ts';
import { soundKey, transliterate } from './transliterate.ts';

const pick = (sentence: string, extra: Partial<CategoryInput> = {}) => classifyCategory({ sentence, ...extra });

test('Hindi words in English letters', () => {
  const cases: Array<[string, string]> = [
    ['स्विग्गी', 'swiggi'], ['शर्मा जनरल स्टोर', 'sharma general store'], ['राहुल', 'rahul'], ['कमला', 'kamla'],
    ['पेट्रोल', 'petrol'], ['हिंदी', 'hindi'], ['मम्मी को', 'mummy ko'], ['विकास', 'vikas'], ['द्वारका', 'dwarka'],
    ['चाय', 'chai'], ['संपत', 'sampat'],
  ];
  for (const [hindi, english] of cases) assert.strictEqual(transliterate(hindi), english, hindi);
  // Untouched when there is no Hindi
  assert.strictEqual(transliterate('Swiggy 400'), 'Swiggy 400');
});

test('spellings that sound alike share a sound key', () => {
  assert.strictEqual(soundKey('swiggy'), soundKey('sviggy'));
  assert.strictEqual(soundKey('swiggy'), soundKey('swigy'));
  assert.strictEqual(soundKey('swiggy'), soundKey('स्विग्गी'));
  assert.strictEqual(soundKey('pharmeasy'), soundKey('farmeasy'));
  assert.notStrictEqual(soundKey('tomato'), soundKey('zomato'));
});

test('every case in the plan', () => {
  const cases: Array<[string, Partial<CategoryInput>, string, string | null]> = [
    // sentence, extra input, merchant shown, category (null = "choose")
    ['स्विग्गी पर ₹400', {}, 'Swiggy', 'food'],
    ['swiggy pe 400 diye', {}, 'Swiggy', 'food'],
    ['swigy 300', {}, 'Swiggy', 'food'],
    ['zomoto 250', {}, 'Zomato', 'food'],
    ['ज़ोमैटो 300', {}, 'Zomato', 'food'],
    ['amezon 999', {}, 'Amazon', 'shopping'],
    ['ola se ghar aaya 250', {}, 'Ola', 'transport'],
    ['उबर पे 250', {}, 'Uber', 'transport'],
    ['dawai 300', {}, '', 'medical'],
    ['petrol 500', {}, '', 'fuel'],
    ['kiraya 8000', {}, '', 'rent'],
    ['Amazon pe dawai 300', {}, 'Amazon', 'medical'],
    ['Rahul ko 2000 bheje', { merchant: 'Rahul' }, 'Rahul', 'money_transfer'],
    ['मम्मी को 500', {}, 'Mummy', 'money_transfer'],
    ['Rahul ko kiraya 8000', { merchant: 'Rahul' }, 'Rahul', 'rent'],
    ['Rahul se 500 mile', { type: 'credit', merchant: 'Rahul' }, 'Rahul', 'money_received'],
    ['Amazon refund 499 aaya', { type: 'credit' }, 'Amazon', 'cashback'],
    ['salary aayi 45000', { type: 'credit' }, '', 'salary'],
    ['SBI se Kotak 5000 dale', { ownAccountsNamed: 2 }, '', 'self_transfer'],
    ['gym 1500', { customTags: [{ id: 'tag_gym', label: 'Gym' }] }, '', 'tag_gym'],
    ['xyz 200', { merchant: 'xyz' }, 'Xyz', null],
    ['शर्मा जनरल स्टोर 640', { merchant: 'शर्मा जनरल स्टोर' }, 'Sharma General Store', 'groceries'],
    ['चाय ४०', { merchant: 'चाय' }, 'Chai', 'food'],
    ['big basket 1200', {}, 'BigBasket', 'groceries'],
    ['blinkit se doodh 60', {}, 'Blinkit', 'groceries'],
    ['Metro Cash and Carry 3000', {}, 'Metro Cash and Carry', 'groceries'],
    ['फ्लिपकार्ट से जूते 2000', {}, 'Flipkart', 'shopping'],
    ['paid 300 to simple store', { merchant: 'simple store' }, 'Simple Store', null],
  ];
  for (const [sentence, extra, merchant, category] of cases) {
    const r = pick(sentence, extra);
    assert.deepStrictEqual({ merchant: r.merchant.display, category: r.category }, { merchant, category }, sentence);
  }
});

test('a brand that is also a word is not matched by its Hindi word or a near word', () => {
  assert.strictEqual(pick('ओला पड़ा').merchant.kind, 'none');
  assert.notStrictEqual(pick('tomato 40').merchant.display, 'Zomato');
  assert.notStrictEqual(pick('coca cola 40').merchant.display, 'Ola');
});

test('the saved rule wins over what was said, which is offered as a chip', () => {
  const r = pick('Amazon pe dawai 300', { rules: [{ merchant: 'amazon', category: 'shopping' }] });
  assert.strictEqual(r.category, 'shopping');
  assert.strictEqual(r.band, 'sure');
  assert.strictEqual(r.reason, 'You always tag Amazon as Shopping');
  assert.strictEqual(r.options[0], 'medical');
});

test('saved rules match exactly, by sound, or by all their words, never by a fragment', () => {
  const rules = [{ merchant: 'Sharma Store', category: 'groceries' }];
  assert.strictEqual(pick('sharma store 640', { merchant: 'sharma store', rules }).category, 'groceries');
  assert.strictEqual(pick('शर्मा स्टोर 640', { merchant: 'शर्मा स्टोर', rules }).category, 'groceries');
  assert.strictEqual(pick('sharma general store 640', { merchant: 'sharma general store', rules }).source, 'rule');
  // A one-word rule matches it as a whole word ("swiggy" in "swiggy bangalore"), never part of a word
  const short = [{ merchant: 'ola', category: 'rent' }];
  assert.notStrictEqual(pick('coca cola 300', { merchant: 'coca cola', rules: short }).source, 'rule');
  assert.strictEqual(pick('ola cabs 300', { merchant: 'ola cabs', rules: short }).source, 'rule');
  // A rule for a category that no longer exists is ignored
  assert.strictEqual(pick('swiggy 300', { rules: [{ merchant: 'swiggy', category: 'deleted_tag' }] }).category, 'food');
});

test('what the person picked before is used next time', () => {
  const r = pick('swiggy 300', { history: { swiggy: { groceries: 3, food: 1 } } });
  assert.strictEqual(r.category, 'groceries');
  assert.strictEqual(r.source, 'history');
});

test("the AI's pick counts only when the word it relied on was said", () => {
  assert.strictEqual(pick('xyz 200', { merchant: 'xyz', ai: { category: 'medical', evidence: 'dawai' } }).category, null);
  const r = pick('xyz dawai 200', { merchant: 'xyz', ai: { category: 'medical', evidence: 'dawai' } });
  assert.strictEqual(r.category, 'medical');
  assert.strictEqual(pick('xyz 200', { merchant: 'xyz', ai: { category: 'made_up', evidence: 'xyz' } }).category, null);
});

test('confidence bands: sure, check, choose', () => {
  assert.strictEqual(pick('swiggy 300').band, 'sure');
  assert.strictEqual(pick('Rahul ko 2000 bheje', { merchant: 'Rahul' }).band, 'check');
  const none = pick('xyz 200', { merchant: 'xyz' });
  assert.strictEqual(none.band, 'choose');
  assert.strictEqual(none.options.length, 3);
});

test('every brand in the dictionary lands in its own category', () => {
  const wrong: string[] = [];
  for (const b of ALL_BRANDS) {
    const r = pick(`${b.name} 499`);
    // A brand under Misc (CRED) is named but gets no guess: the person chooses
    const want = b.category === 'miscellaneous' ? null : b.category;
    if (r.merchant.display !== b.name || r.category !== want) {
      wrong.push(`${b.name}: ${r.merchant.display} / ${r.category}, should be ${b.category}`);
    }
  }
  assert.deepStrictEqual(wrong, []);
  assert.ok(ALL_BRANDS.length >= 500, `${ALL_BRANDS.length} brands`);
  for (const b of ALL_BRANDS) assert.ok(b.category in BUILT_IN_LABELS, b.name);
});

test('Hindi and misheard spellings of brands', () => {
  const cases: Array<[string, string]> = [
    ['स्विगी', 'Swiggy'], ['जोमैटो', 'Zomato'], ['अमेजॉन', 'Amazon'], ['फ्लिपकार्ट', 'Flipkart'], ['नेटफ्लिक्स', 'Netflix'],
    ['डोमिनोज', "Domino's"], ['रैपिडो', 'Rapido'], ['ब्लिंकिट', 'Blinkit'], ['mcdonalds', "McDonald's"],
    ['book my show', 'BookMyShow'], ['urban clap', 'Urban Company'], ['lal path labs', 'Dr Lal PathLabs'],
  ];
  for (const [said, name] of cases) {
    assert.strictEqual(brandByAlias(said)?.name ?? pick(`${said} 300`).merchant.display, name, said);
  }
});

test('a saved rule always wins (property test)', () => {
  let seed = 7;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const words = ['swiggy', 'amazon', 'dawai', 'petrol', 'sharma', 'store', 'rahul', 'ko', 'kiraya', 'zomato', 'स्विग्गी', 'चाय', 'gym', 'xyz'];
  const categories = Object.keys(BUILT_IN_LABELS).filter((c) => c !== 'miscellaneous');
  for (let i = 0; i < 2000; i++) {
    const n = 1 + rand(4);
    const merchant = Array.from({ length: n }, () => words[rand(words.length)]).join(' ');
    const category = categories[rand(categories.length)];
    const type = rand(2) ? 'credit' : 'debit';
    const r = pick(`${merchant} ${rand(5000) + 1}`, { merchant, type, rules: [{ merchant, category }] });
    if (r.merchant.kind === 'brand') continue; // the brand's own name is the merchant then
    assert.strictEqual(r.category, category, `${merchant} -> ${category}`);
  }
});

test('never throws, always a valid answer (fuzz)', () => {
  let seed = 42;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const pieces = ['स्', 'वि', 'ग्', 'गी', '्', 'ं', '़', 'क़', 'a', 'Z', '9', '४', ' ', '😀', '\u0000', '₹', 'ko', 'को', '-', '.', 'é', '\n', 'जी', 'se'];
  const valid = new Set([...Object.keys(BUILT_IN_LABELS), 'tag_x']);
  for (let i = 0; i < 10000; i++) {
    const len = rand(i % 100 === 0 ? 400 : 12);
    const s = Array.from({ length: len }, () => pieces[rand(pieces.length)]).join('');
    const r = classifyCategory({
      sentence: s,
      merchant: rand(2) ? s.slice(0, 10) : null,
      type: rand(2) ? 'credit' : 'debit',
      rules: rand(3) ? [] : [{ merchant: s.slice(0, 5), category: 'food' }],
      customTags: [{ id: 'tag_x', label: s.slice(0, 3) || 'x' }],
    });
    assert.ok(!r.failed, JSON.stringify(s));
    assert.ok(r.category === null || valid.has(r.category), JSON.stringify(s));
    assert.ok(r.options.every((o) => valid.has(o)), JSON.stringify(s));
  }
  // Even nonsense input types don't break it
  assert.strictEqual(classifyCategory(null as unknown as CategoryInput).band, 'choose');
  assert.strictEqual(classifyCategory({ sentence: 42 as unknown as string }).band, 'choose');
});

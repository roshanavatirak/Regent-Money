// The voice category benchmark: 1,500+ labelled spoken payments, the same every run.
// See docs/plans/voice-category-engine.md (Phase 4) and src/services/categoryBenchmark.test.ts.
//
// Most cases are built from templates: every brand said in different sentences, their Hindi
// spellings and common mishearings, every category word, people, and saved rules. Those check
// the whole pipeline (voice reader + engine) around the dictionary, not the dictionary's own
// choices. The handwritten cases at the end are independent of it: mixed, tricky sentences.
// All sentences are written by us; none come from users.

import { ALL_ALIASES, ALL_BRANDS } from '../merchantDictionary';
import { CATEGORY_WORDS, type SavedRule } from '../categoryEngine';

export type BenchmarkGroup =
  | 'brand'
  | 'brand_hindi'
  | 'brand_misheard'
  | 'category_word'
  | 'person'
  | 'saved_rule'
  | 'custom_tag'
  | 'handwritten';

export interface BenchmarkCase {
  id: string;
  group: BenchmarkGroup;
  sentence: string;
  /** The category expected; null = the engine should not guess ("choose"). */
  category: string | null;
  /** The merchant name expected on the review screen, when the case checks it. */
  merchant?: string;
  rules?: SavedRule[];
  customTags?: Array<{ id: string; label: string }>;
}

export const BENCHMARK_ACCOUNTS = ['HDFC Bank ••1234', 'State Bank of India ••0918', 'Kotak Mahindra Bank ••6341', 'Cash'];

const AMOUNTS = [450, 1200, 99, 2500, 75, 640, 3000, 18000, 320, 5999];
let n = 0;
const amount = () => AMOUNTS[n++ % AMOUNTS.length];
const pick = <T,>(list: T[], i: number) => list[i % list.length];

/** How speech-to-text writes a brand name: lower case, no apostrophes or dots. */
const spoken = (name: string) =>
  name
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const cases: BenchmarkCase[] = [];
/** A brand listed under Misc (CRED: used for anything) gets no guess: the person chooses. */
const guess = (category: string) => (category === 'miscellaneous' ? null : category);
const add = (c: Omit<BenchmarkCase, 'id'>) => cases.push({ ...c, id: `${c.group}: ${c.sentence}` });

/* ---- 1. Every brand, in English and Hinglish sentences ---- */
const BRAND_TEMPLATES = [
  (b: string, a: number) => `${b} pe ₹${a} diye`,
  (b: string, a: number) => `paid ₹${a} to ${b}`,
  (b: string, a: number) => `spent ₹${a} on ${b} from hdfc`,
  (b: string, a: number) => `kal ${b} ka ₹${a} ka payment kiya`,
  (b: string, a: number) => `₹${a} ${b} sbi card se diye`,
];
ALL_BRANDS.forEach((b, i) => {
  add({ group: 'brand', sentence: pick(BRAND_TEMPLATES, i)(spoken(b.name), amount()), category: guess(b.category), merchant: b.name });
});

/* ---- 2. Brands said in Hindi ---- */
const HINDI_TEMPLATES = [
  (b: string, a: number) => `${b} पर ₹${a} दिए`,
  (b: string, a: number) => `${b} पे ${a} रुपये खर्च किए`,
  (b: string, a: number) => `कल ${b} से ₹${a} का ऑर्डर किया`,
];
ALL_ALIASES.filter((a) => /[ऀ-ॿ]/.test(a.alias) && !a.alias.includes(' ')).forEach((a, i) => {
  add({ group: 'brand_hindi', sentence: pick(HINDI_TEMPLATES, i)(a.alias, amount()), category: guess(a.brand.category), merchant: a.brand.name });
});

/* ---- 3. Common mishearings: a doubled letter dropped, y said as i, ph as f ---- */
const mishear = (w: string): string | null => {
  if (/(.)\1/.test(w)) return w.replace(/(.)\1/, '$1');
  if (/y$/.test(w)) return w.replace(/y$/, 'i');
  if (w.includes('ph')) return w.replace('ph', 'f');
  if (/ee/.test(w)) return w.replace('ee', 'i');
  return null;
};
ALL_BRANDS.forEach((b, i) => {
  const w = spoken(b.name);
  if (w.includes(' ') || w.length < 6 || /\d/.test(w)) return;
  const slip = mishear(w);
  if (!slip || slip === w) return;
  add({ group: 'brand_misheard', sentence: pick(BRAND_TEMPLATES, i + 2)(slip, amount()), category: guess(b.category), merchant: b.name });
});

/* ---- 4. Every category word ---- */
const CREDIT_WORD_CATEGORIES = new Set(['salary', 'cashback', 'refund', 'interest']);
for (const [category, words] of CATEGORY_WORDS) {
  words.forEach((w, i) => {
    const hindi = /[ऀ-ॿ]/.test(w);
    const a = amount();
    const sentence = CREDIT_WORD_CATEGORIES.has(category)
      ? hindi
        ? `${w} के ₹${a} आए`
        : `${w} ₹${a} aaya account mein`
      : hindi
        ? pick([`${w} के लिए ₹${a} दिए`, `₹${a} ${w} पर खर्च किए`], i)
        : pick([`${w} ₹${a}`, `₹${a} ka ${w} liya`, `paid ₹${a} for ${w}`], i);
    add({ group: 'category_word', sentence, category });
  });
}

/* ---- 5. People ---- */
const PEOPLE: Array<[string, string]> = [
  ['rahul', 'Rahul'], ['priya', 'Priya'], ['amit', 'Amit'], ['neha', 'Neha'], ['suresh', 'Suresh'], ['pooja', 'Pooja'],
  ['vikram', 'Vikram'], ['anjali', 'Anjali'], ['ramesh', 'Ramesh'], ['sunita', 'Sunita'], ['arjun', 'Arjun'],
  ['kavita', 'Kavita'], ['rohit', 'Rohit'], ['sneha', 'Sneha'], ['manoj', 'Manoj'], ['deepa', 'Deepa'], ['ajay', 'Ajay'],
  ['ritu', 'Ritu'], ['sanjay', 'Sanjay'], ['meena', 'Meena'], ['mummy', 'Mummy'], ['papa', 'Papa'], ['bhaiya', 'Bhaiya'],
  ['didi', 'Didi'], ['राहुल', 'Rahul'], ['प्रिया', 'Priya'], ['अमित', 'Amit'], ['नेहा', 'Neha'], ['सुरेश', 'Suresh'],
  ['मम्मी', 'Mummy'], ['पापा', 'Papa'], ['भैया', 'Bhaiya'], ['दीदी', 'Didi'],
];
PEOPLE.forEach(([said, name], i) => {
  const hindi = /[ऀ-ॿ]/.test(said);
  const a = amount();
  const out = hindi ? `${said} को ₹${a} दिए` : pick([`${said} ko ₹${a} diye`, `${said} ko ₹${a} bheje`, `sent ₹${a} to ${said}`], i);
  add({ group: 'person', sentence: out, category: 'money_transfer', merchant: name });
  const inn = hindi ? `${said} से ₹${amount()} मिले` : pick([`${said} se ₹${amount()} mile`, `received ₹${amount()} from ${said}`], i);
  add({ group: 'person', sentence: inn, category: 'money_received', merchant: name });
});

/* ---- 6. Saved rules: always win, whatever else was said ---- */
const SHOPS = [
  'gupta store', 'sharma general store', 'balaji traders', 'shree ganesh dairy', 'new india medical', 'raju tea stall',
  'krishna tailors', 'om sai enterprises', 'patel brothers', 'lucky mobile shop', 'royal bakery', 'jain kirana',
  'mahalaxmi sweets', 'city hardware', 'apna dhaba', 'green valley school', 'sunrise gym', 'star photo studio',
  'yadav milk centre', 'anand book depot',
];
const RULE_CATEGORIES = ['groceries', 'shopping', 'food', 'medical', 'services', 'education', 'fitness', 'household_help', 'gifts', 'business_expense'];
SHOPS.forEach((shop, i) => {
  const category = pick(RULE_CATEGORIES, i * 3 + 1);
  const rules = [{ merchant: shop, category }, { merchant: 'unrelated shop', category: 'rent' }];
  for (const t of [
    (s: string, a: number) => `${s} ₹${a}`,
    (s: string, a: number) => `${s} pe ₹${a} diye`,
    (s: string, a: number) => `paid ₹${a} at ${s} with hdfc card`,
    (s: string, a: number) => `kal ${s} se ₹${a} ka saman liya`,
    (s: string, a: number) => `${s} ko ₹${a} cash diye`,
  ]) {
    add({ group: 'saved_rule', sentence: t(shop, amount()), category, rules });
  }
});
// A rule saved in English, the name said in Hindi
for (const [said, shop, category] of [
  ['गुप्ता स्टोर', 'gupta store', 'shopping'],
  ['शर्मा जनरल स्टोर', 'sharma general store', 'household_help'],
  ['पटेल ब्रदर्स', 'patel brothers', 'groceries'],
  ['रॉयल बेकरी', 'royal bakery', 'gifts'],
]) {
  add({ group: 'saved_rule', sentence: `${said} पर ₹${amount()} दिए`, category, rules: [{ merchant: shop, category }] });
}
// A brand with the person's own rule
for (const [brand, category] of [['swiggy', 'groceries'], ['amazon', 'business_expense'], ['uber', 'business_expense'], ['zomato', 'gifts']]) {
  add({ group: 'saved_rule', sentence: `${brand} pe ₹${amount()} diye`, category, rules: [{ merchant: brand, category }] });
  add({ group: 'saved_rule', sentence: `${brand} pe dawai ₹${amount()}`, category, rules: [{ merchant: brand, category }] });
}

/* ---- 7. Custom tags ---- */
const TAGS = [{ id: 'gym', label: 'Gym' }, { id: 'pet care', label: 'Pet care' }, { id: 'cricket', label: 'Cricket' }, { id: 'office lunch', label: 'Office lunch' }];
for (const t of TAGS) {
  add({ group: 'custom_tag', sentence: `${t.label.toLowerCase()} ₹${amount()}`, category: t.id, customTags: TAGS });
  add({ group: 'custom_tag', sentence: `₹${amount()} ${t.label.toLowerCase()} ke liye diye`, category: t.id, customTags: TAGS });
}

/* ---- 8. Handwritten: mixed and tricky ---- */
const HAND: Array<[string, string | null, string?]> = [
  ['स्विग्गी पर ₹400 एचडीएफसी से', 'food', 'Swiggy'],
  ['swiggy pe 450 rupaye kharch kiye HDFC se', 'food', 'Swiggy'],
  ['amazon pe dawai 300', 'medical', 'Amazon'],
  ['flipkart se joote 2499 liye', 'shopping', 'Flipkart'],
  ['blinkit se doodh aur bread 140', 'groceries', 'Blinkit'],
  ['zomato se biryani 380 mangayi', 'food', 'Zomato'],
  ['uber auto 120 office tak', 'transport', 'Uber'],
  ['ola se ghar aaya 250', 'transport', 'Ola'],
  ['rapido bike 60 rupees', 'transport', 'Rapido'],
  ['irctc train ticket 1450', 'travel', 'IRCTC'],
  ['indigo flight 5600 book kiya', 'travel', 'IndiGo'],
  ['netflix ka 649 kat gaya', 'subscriptions', 'Netflix'],
  ['jio recharge 299 kiya', 'recharge', 'Jio'],
  ['airtel postpaid bill 599', 'bills', 'Airtel Postpaid'],
  ['bijli ka bill 1840 bhara', 'utilities'],
  ['kiraya 15000 diya makan malik ko', 'rent'],
  ['dawai 340 chemist se', 'medical'],
  ['doctor ki fees 500', 'medical'],
  ['petrol 500 ka dalwaya', 'fuel'],
  ['cng 300', 'fuel'],
  ['chai 20 rupees cash', 'food', 'Chai'],
  ['sabzi 80 ki li', 'groceries'],
  ['school fees 12000 bhari', 'education'],
  ['gym ki membership 1500', 'fitness'],
  ['salon mein haircut 250', 'personal'],
  ['maid ko 3000 diye', 'household_help'],
  ['diwali ki shopping 4500', 'festivals'],
  ['mandir mein daan 501', 'donation'],
  ['bhai ke birthday ka gift 1200', 'gifts'],
  ['lic premium 8400 bhara', 'insurance', 'LIC'],
  ['home loan emi 22000 kati', 'emi_loans'],
  ['sip 5000 groww se', 'investment', 'Groww'],
  ['income tax 12000 bhara', 'tax'],
  ['washing machine repair 650', 'services'],
  ['चाय ४०', 'food', 'Chai'],
  ['पेट्रोल 500 का डलवाया', 'fuel', 'Petrol'],
  ['दवाई 300 की ली', 'medical'],
  ['किराया 8000 दिया', 'rent'],
  ['बिजली का बिल 1200', 'utilities'],
  ['सब्जी 60 की', 'groceries'],
  ['मम्मी को 2000 भेजे', 'money_transfer', 'Mummy'],
  ['राहुल को 500 दिए', 'money_transfer', 'Rahul'],
  ['ज़ोमैटो पर 300 का खाना', 'food', 'Zomato'],
  ['अमेज़न से किताब 450', 'education', 'Amazon'],
  ['उबर से ऑफिस 180', 'transport', 'Uber'],
  ['नेटफ्लिक्स 649', 'subscriptions', 'Netflix'],
  ['rahul ko kiraya 8000', 'rent', 'Rahul'],
  ['priya ko 500 diye movie ke', 'entertainment', 'Priya'],
  ['swigy se pizza 399', 'food', 'Swiggy'],
  ['zomoto 250', 'food', 'Zomato'],
  ['amezon 999 ka order', 'shopping', 'Amazon'],
  ['big basket 1650 groceries', 'groceries', 'BigBasket'],
  ['dominos pizza 549', 'food', "Domino's"],
  ['mcdonalds burger 189', 'food', "McDonald's"],
  ['book my show 2 ticket 600', 'entertainment', 'BookMyShow'],
  ['pharmeasy se medicines 820', 'medical', 'PharmEasy'],
  ['urban company cleaning 1299', 'personal', 'Urban Company'],
  ['xyz 200', null],
  ['abcd ko 300', 'money_transfer'],
  ['ओला पड़ा तो छाता 250 का लिया', 'shopping'],
  ['tomato 40 ke', 'groceries'],
  ['coca cola 40', 'food'],
];
for (const [sentence, category, merchant] of HAND) {
  add({ group: 'handwritten', sentence, category, ...(merchant !== undefined ? { merchant } : {}) });
}

export const BENCHMARK: readonly BenchmarkCase[] = cases;

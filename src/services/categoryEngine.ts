/**
 * The category engine: from a spoken payment to its merchant (in English) and category, with how
 * sure it is and why. No network, no AI, no clock: the same input always gives the same answer,
 * offline too. The AI's pick, when there is one, is only one more source, and it is checked.
 *
 * Two identical copies: src/services/categoryEngine.ts (app) and backend/src/ai/category-engine.ts
 * (server). Edit the app copy, then run `node scripts/sync-voice-parser.mjs`.
 * Plan: docs/plans/voice-category-engine.md.
 *
 * Sources, strongest first (a saved rule always wins):
 *   rule 1.00 > history 0.97 > custom tag said 0.94 > category word said 0.93 > brand 0.92 >
 *   self transfer 0.90 > shared merchant rules 0.85 > person 0.80 > direction 0.65-0.88 > AI 0.70
 * Two different sources agreeing lift the score to at least 0.95.
 * Bands: 0.90+ "sure", 0.60-0.90 "check", below 0.60 "choose" (no guess).
 */
import { looksLikePerson, predictTag } from '../constants/merchantTagRules';
import { aliasForm, brandByAlias, FUZZY_ALIASES, type Brand } from './merchantDictionary';
import { editDistance, hasDevanagari, soundKey, transliterate } from './transliterate';

export type CategorySource =
  | 'rule'
  | 'history'
  | 'custom'
  | 'said'
  | 'brand'
  | 'self'
  | 'shared_rules'
  | 'person'
  | 'direction'
  | 'ai';

export interface SavedRule {
  /** The merchant as the person saved it, any form: "Swiggy", "sharma store", "शर्मा स्टोर". */
  merchant: string;
  category: string;
}

export interface CustomTag {
  id: string;
  label: string;
}

export interface CategoryInput {
  /** What was said, as heard. */
  sentence: string;
  type?: 'debit' | 'credit';
  /** The payee the voice reader picked, if any. */
  merchant?: string | null;
  /** The person's "Always tag" rules. */
  rules?: SavedRule[];
  /** Categories the person picked before, per merchant: { "swiggy": { "food": 4 } }. */
  history?: Record<string, Record<string, number>>;
  /** Tags the person made ("Gym"). Valid answers like the built-in ones. */
  customTags?: CustomTag[];
  /**
   * Names the person gave payees before: the key is how it was said or read (merchantKey), the
   * value the name they want ("" = leave it blank). Wins over the brand list.
   */
  aliases?: Record<string, string>;
  /** How many of the person's own accounts were named: 2 or more is a self transfer. */
  ownAccountsNamed?: number;
  /** The AI's pick, if it was asked: used only when its evidence word was really said. */
  ai?: { category: string; evidence?: string | null } | null;
}

export interface CategoryCandidate {
  category: string;
  score: number;
  source: CategorySource;
  /** Short and plain, shown under the category: "You always tag Swiggy as Food". */
  reason: string;
}

export interface MerchantReading {
  /** The name to show, in English: "Swiggy", "Sharma General Store", "Rahul". */
  display: string;
  /** The words as said: "स्विग्गी". */
  spoken: string;
  /** The key saved rules and history are stored under (same as normalizeMerchantName). */
  key: string;
  kind: 'brand' | 'person' | 'name' | 'none';
  /** How a brand was found: exactly, by sound, or allowing one slip. */
  match?: 'exact' | 'sound' | 'slip';
  /** The name is one the person chose before (an alias), not one read. */
  fromAlias?: boolean;
}

export interface CategoryResult {
  merchant: MerchantReading;
  /** null when the engine has no good guess ("choose"). */
  category: string | null;
  confidence: number;
  band: 'sure' | 'check' | 'choose';
  source: CategorySource | null;
  reason: string;
  /** Up to 3 other likely categories, best first: the chips under "Check category". */
  options: string[];
  candidates: CategoryCandidate[];
  /** The engine hit an error and fell back to "choose". */
  failed?: boolean;
}

export const BUILT_IN_LABELS: Record<string, string> = {
  food: 'Food', shopping: 'Shopping', entertainment: 'Entertainment', personal: 'Personal',
  groceries: 'Groceries', rent: 'Rent', utilities: 'Utilities', travel: 'Travel', fuel: 'Fuel',
  transport: 'Transport', subscriptions: 'Subscriptions', household_help: 'Household help',
  fitness: 'Fitness', festivals: 'Festivals', business_expense: 'Business expense', bills: 'Bills',
  recharge: 'Recharge', services: 'Services', medical: 'Medical', education: 'Education',
  donation: 'Donation', gifts: 'Gifts', family_support: 'Family support', salary: 'Salary',
  money_received: 'Money in', money_transfer: 'Sent', self_transfer: 'Self transfer',
  investment: 'Investment', interest: 'Interest', cashback: 'Cashback', refund: 'Refund', insurance: 'Insurance',
  financial_services: 'Finance', emi_loans: 'EMI & loans', tax: 'Tax', card_bill: 'Card bill',
  cash_withdrawals: 'Cash withdrawal', peer_lent: 'Lent to friend',
  peer_lent_repaid: 'Friend repaid', peer_borrowed: 'Borrowed', peer_borrow_repaid: 'Repaid friend',
  miscellaneous: 'Misc',
};

/** Only money coming in can be these. */
const CREDIT_ONLY = new Set(['salary', 'cashback', 'refund', 'interest', 'money_received', 'peer_lent_repaid', 'peer_borrowed']);
/** Money coming in can be these; anything else said for a credit is about what it was for, not what it is. */
const CREDIT_OK = new Set([...CREDIT_ONLY, 'self_transfer', 'investment']);

/**
 * Words that say the category, in English, Hinglish and Hindi. Checked as whole words or phrases
 * against what was said and its English-letter form. Earlier in the sentence wins over later.
 */
export const CATEGORY_WORDS: Array<[string, string[]]> = [
  ['food', [
    'food', 'khana', 'khaana', 'lunch', 'dinner', 'breakfast', 'nashta', 'chai', 'coffee', 'tea', 'snacks', 'restaurant',
    'dhaba', 'pizza', 'biryani', 'samosa', 'momos', 'burger', 'thali', 'mithai', 'sweets', 'juice', 'lassi', 'paratha',
    'dosa', 'idli', 'vada pav', 'pani puri', 'golgappe', 'chaat', 'ice cream', 'cake', 'bakery', 'canteen', 'mess',
    'tiffin', 'party', 'cold drink', 'coke', 'coca cola', 'pepsi', 'soft drink', 'खाना', 'चाय', 'नाश्ता', 'कॉफी', 'लंच', 'डिनर', 'समोसा', 'मिठाई', 'जूस', 'ढाबा', 'होटल', 'hotel',
  ]],
  ['groceries', [
    'grocery', 'groceries', 'kirana', 'sabzi', 'sabji', 'doodh', 'milk', 'vegetables', 'fruits', 'phal', 'ration', 'rashan',
    'atta', 'chawal', 'dal', 'eggs', 'anda', 'bread', 'general store', 'supermarket', 'tomato', 'tamatar', 'pyaz', 'pyaaz',
    'onion', 'aloo', 'potato', 'kela', 'banana', 'किराना', 'सब्जी', 'सब्ज़ी', 'दूध', 'राशन', 'फल', 'आटा', 'चावल', 'दाल',
    'अंडे', 'टमाटर', 'प्याज', 'आलू',
  ]],
  ['fuel', ['petrol', 'diesel', 'fuel', 'cng', 'petrol pump', 'पेट्रोल', 'डीजल', 'डीज़ल']],
  ['transport', [
    'auto', 'rickshaw', 'riksha', 'cab', 'taxi', 'bus', 'metro', 'toll', 'parking', 'ऑटो', 'रिक्शा', 'टैक्सी', 'बस', 'मेट्रो',
    'पार्किंग', 'टोल',
  ]],
  ['recharge', ['recharge', 'mobile recharge', 'dth', 'रिचार्ज']],
  ['rent', ['rent', 'kiraya', 'kiraaya', 'house rent', 'pg', 'किराया']],
  ['utilities', [
    'bijli', 'electricity', 'light bill', 'water bill', 'gas bill', 'paani bill', 'cylinder', 'gas cylinder', 'बिजली', 'सिलेंडर',
  ]],
  ['bills', ['bill', 'wifi', 'broadband', 'internet bill', 'बिल']],
  ['medical', [
    'medicine', 'medicines', 'medical', 'dawai', 'dawa', 'davai', 'doctor', 'hospital', 'pharmacy', 'chemist', 'checkup',
    'blood test', 'dentist', 'clinic', 'दवाई', 'दवा', 'डॉक्टर', 'अस्पताल',
  ]],
  ['entertainment', ['movie', 'film', 'cinema', 'picture', 'game', 'concert', 'मूवी', 'फिल्म']],
  ['shopping', [
    'shopping', 'kapde', 'clothes', 'shoes', 'joote', 'shirt', 'jeans', 'saree', 'kurta', 'laptop', 'gadget', 'umbrella',
    'chhata', 'कपड़े', 'शॉपिंग', 'जूते', 'छाता',
  ]],
  ['education', [
    'fees', 'fee', 'school', 'college', 'tuition', 'coaching', 'course', 'books', 'kitab', 'फीस', 'स्कूल', 'कॉलेज', 'किताब',
    'ट्यूशन',
  ]],
  ['fitness', ['gym', 'yoga', 'fitness', 'जिम', 'योगा']],
  ['personal', ['salon', 'haircut', 'parlour', 'parlor', 'spa', 'barber', 'naai', 'सैलून', 'पार्लर']],
  ['household_help', ['maid', 'bai', 'kaamwali', 'naukrani', 'cook', 'बाई', 'कामवाली']],
  ['festivals', ['diwali', 'holi', 'rakhi', 'eid', 'christmas', 'दिवाली', 'होली', 'राखी']],
  ['donation', ['donation', 'daan', 'chanda', 'mandir', 'temple', 'gurudwara', 'church', 'charity', 'दान', 'चंदा', 'मंदिर']],
  ['gifts', ['gift', 'tohfa', 'shagun', 'gift card', 'गिफ्ट', 'शगुन', 'उपहार']],
  ['insurance', ['insurance', 'premium', 'bima', 'बीमा']],
  ['emi_loans', ['emi', 'loan', 'kist', 'किस्त', 'लोन']],
  ['investment', ['sip', 'mutual fund', 'investment', 'shares', 'stocks', 'निवेश']],
  ['tax', ['tax', 'income tax', 'gst', 'टैक्स']],
  ['travel', ['flight', 'train', 'ticket', 'trip', 'tour', 'टिकट', 'ट्रेन', 'फ्लाइट']],
  ['services', ['repair', 'plumber', 'electrician', 'carpenter', 'laundry', 'dhobi', 'courier', 'mistri', 'प्लंबर', 'धोबी', 'मिस्त्री']],
  ['salary', ['salary', 'tankhwah', 'सैलरी', 'तनख्वाह']],
  ['refund', ['refund', 'refunded', 'reversal', 'रिफंड']],
  ['cashback', ['cashback', 'कैशबैक']],
  ['interest', ['interest', 'byaj', 'ब्याज']],
];

/** Category words that fit many things: "bookmyshow ticket" is still entertainment. */
const WEAK_WORDS = new Set(['ticket', 'bill', 'trip', 'game', 'बिल', 'टिकट']);

/** Everyday words that are never a brand, even by sound: kept out of fuzzy brand matching. */
const NOT_BRANDS = new Set([
  ...CATEGORY_WORDS.flatMap(([, words]) => words),
  'rupees', 'rupee', 'rupaye', 'rupaiye', 'rupay', 'kharch', 'kharcha', 'kharche', 'diye', 'diya', 'paid', 'spent', 'from',
  'account', 'cash', 'liye', 'bheje', 'bheja', 'transfer', 'payment', 'mile', 'mila', 'aaye', 'aaya', 'aayi', 'kiya', 'kiye',
  'yesterday', 'today', 'kal', 'parso', 'aaj', 'subah', 'shaam', 'raat', 'bought', 'kharida', 'kharide', 'order', 'ordered',
  'thousand', 'hazar', 'hazaar', 'hundred', 'sau', 'lakh', 'fifty', 'twenty', 'thirty', 'forty', 'sixty', 'seventy',
  'eighty', 'ninety', 'paanch', 'chaar', 'teen', 'card', 'credit', 'debit', 'wallet', 'bank', 'mummy', 'papa', 'bhaiya',
  'sharma', 'verma', 'gupta', 'store', 'stores', 'market', 'shop', 'dukan', 'general', 'medical', 'other', 'water',
  'light', 'something', 'friend', 'dost', 'paisa', 'paise', 'money',
  // Little words: "at balaji" must not sound like "ALTBalaji"
  'at', 'to', 'on', 'for', 'in', 'of', 'the', 'and', 'with', 'ka', 'ki', 'ke', 'ko', 'se', 'pe', 'par', 'me', 'mein', 'aur',
]);

const KIN = new Set([
  'mummy', 'mumma', 'mom', 'mother', 'maa', 'papa', 'dad', 'father', 'bhai', 'bhaiya', 'bhaiyya', 'didi', 'behen', 'sister',
  'brother', 'chacha', 'chachi', 'mama', 'mami', 'nana', 'nani', 'dada', 'dadi', 'beta', 'beti', 'wife', 'husband', 'pati',
  'patni', 'bhabhi', 'uncle', 'aunty', 'dost', 'friend',
]);

/** Words after a name that say it is a person: "Rahul ko", "मम्मी को", "Sharma ji". */
const PERSON_MARKERS = new Set(['ko', 'को', 'ne', 'ने', 'ji', 'जी', 'ke', 'के']);

const SCORE = {
  rule: 1,
  ruleBySound: 0.99,
  ruleByWords: 0.98,
  history: 0.97,
  // Above two sources agreeing (0.95): a tag the person made beats the built-in it resembles (Gym > Fitness)
  custom: 0.96,
  said: 0.93,
  saidLater: 0.88,
  /** Words that fit many things ("ticket", "bill"): never above a brand. */
  saidWeak: 0.86,
  brand: 0.92,
  brandBySound: 0.9,
  brandBySlip: 0.86,
  self: 0.9,
  shared: 0.85,
  person: 0.8,
  directionNamed: 0.88,
  directionPerson: 0.8,
  directionPlain: 0.65,
  ai: 0.7,
  agreement: 0.95,
};

const SOURCE_ORDER: CategorySource[] = [
  'rule', 'history', 'custom', 'said', 'brand', 'self', 'shared_rules', 'person', 'direction', 'ai',
];

const DEFAULT_OPTIONS = {
  debit: ['food', 'groceries', 'shopping', 'transport', 'bills'],
  credit: ['money_received', 'cashback', 'salary', 'self_transfer'],
};

const titleCase = (s: string) => s.replace(/(^|\s)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** Same as normalizeMerchantName: the key rules and history are stored under. */
export const merchantKey = (name: string): string =>
  String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9_\s\u00C0-\u024F\u0900-\u0963\u0966-\u097F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const englishLetters = (s: string): string => aliasForm(transliterate(s));

/** Does `phrase` appear as whole words in space-joined `text`? */
const hasPhrase = (text: string, phrase: string) => phrase !== '' && ` ${text} `.includes(` ${phrase} `);

let fuzzyKeys: Array<{ key: string; brand: Brand }> | null = null;
const fuzzyIndex = () =>
  (fuzzyKeys ??= FUZZY_ALIASES.map(({ alias, brand }) => ({ key: soundKey(alias), brand })).filter((f) => f.key.length >= 5));

interface BrandHit {
  brand: Brand;
  start: number;
  end: number;
  match: 'exact' | 'sound' | 'slip';
}

/** The first brand named in the sentence: exact aliases first (longest phrase wins), then by sound. */
const findBrand = (said: string[], latin: string[]): BrandHit | null => {
  // Longest name first, up to 5 words ("Tata Power EZ Charge" before "Tata Power")
  for (let n = 5; n >= 1; n--) {
    for (let i = 0; i + n <= said.length; i++) {
      const saidGram = said.slice(i, i + n);
      const latinGram = latin.slice(i, i + n);
      const anyHindi = saidGram.some(hasDevanagari);
      const forms = [saidGram.join(' '), saidGram.join('')];
      // A Hindi word only matches by its English letters when long enough: "ओला" (hail) is not Ola
      const latinForms = [latinGram.join(' '), latinGram.join('')].filter((f) => !anyHindi || f.replace(/ /g, '').length >= 5);
      for (const f of [...forms, ...latinForms]) {
        const brand = brandByAlias(f);
        if (brand) return { brand, start: i, end: i + n - 1, match: 'exact' };
      }
    }
  }
  const fuzzy = fuzzyIndex();
  for (let n = 1; n <= 2; n++) {
    for (let i = 0; i + n <= latin.length; i++) {
      const gram = latin.slice(i, i + n);
      if (gram.some((w) => NOT_BRANDS.has(w) || /\d/.test(w))) continue;
      const word = gram.join('');
      if (word.length < 5) continue;
      const key = soundKey(word);
      if (key.length < 5) continue;
      const same = fuzzy.find((f) => f.key === key);
      if (same) return { brand: same.brand, start: i, end: i + n - 1, match: 'sound' };
      // One slip allowed, but not in the first sound: "zomoto" is Zomato, "tomato" is not
      const near = fuzzy.find(
        (f) => f.key[0] === key[0] && Math.abs(f.key.length - key.length) <= 1 && editDistance(f.key, key, 1) <= 1,
      );
      if (near) return { brand: near.brand, start: i, end: i + n - 1, match: 'slip' };
    }
  }
  return null;
};

/** The merchant: a brand named anywhere, else the reader's payee, else a name before "ko". */
const readMerchant = (
  said: string[],
  latin: string[],
  hint: string,
  type: 'debit' | 'credit',
): { reading: MerchantReading; brand: BrandHit | null } => {
  // "Rahul se 500 mile": for money coming in, "se" (from) also follows a person
  const isMarker = (w: string) => PERSON_MARKERS.has(w) || (type === 'credit' && (w === 'se' || w === 'से'));
  const brand = findBrand(said, latin);
  if (brand) {
    const display = brand.brand.name;
    return {
      brand,
      reading: { display, spoken: said.slice(brand.start, brand.end + 1).join(' '), key: merchantKey(display), kind: 'brand', match: brand.match },
    };
  }

  let spoken = hint.trim();
  if (!spoken) {
    // "Rahul ko 2000 bheje": the word before a person marker
    const at = said.findIndex((w, i) => i > 0 && isMarker(w));
    const before = at > 0 ? said[at - 1] : '';
    const beforeLatin = at > 0 ? latin[at - 1] : '';
    if (KIN.has(beforeLatin) || (before && !/\d/.test(before) && !NOT_BRANDS.has(beforeLatin))) spoken = before;
  }
  if (!spoken) return { brand: null, reading: { display: '', spoken: '', key: '', kind: 'none' } };

  // "Rahul Kiraya" read from "rahul ko kiraya": a name ends at the person marker after it
  const spokenWords = spoken.split(/\s+/);
  if (spokenWords.length > 1) {
    const cut = spokenWords.findIndex((w) => {
      const k = aliasForm(w);
      return said.some((s, i) => s === k && isMarker(said[i + 1] ?? ''));
    });
    if (cut >= 0) spoken = spokenWords.slice(0, cut + 1).join(' ');
  }

  const latinName = englishLetters(spoken);
  const display = hasDevanagari(spoken) || spoken === spoken.toLowerCase() ? titleCase(latinName) : spoken;
  const words = latinName.split(' ');
  const lastWord = aliasForm(spoken).split(' ').pop() ?? '';
  const markerAfter = said.some((w, i) => w === lastWord && isMarker(said[i + 1] ?? ''));
  // "sent 500 to Amit", "received 500 from Amit": one plain word after to / from
  const firstWord = aliasForm(spoken).split(' ')[0] ?? '';
  const toName =
    words.length === 1 &&
    /^[a-z]{3,}$/.test(words[0]) &&
    !NOT_BRANDS.has(words[0]) &&
    said.some((w, i) => w === firstWord && said[i - 1] === (type === 'credit' ? 'from' : 'to'));
  const person =
    words.some((w) => KIN.has(w)) || looksLikePerson(latinName) || (markerAfter && words.length <= 2) || toName;
  return { brand: null, reading: { display, spoken, key: merchantKey(display), kind: person ? 'person' : 'name' } };
};

const labelOf = (category: string, custom: CustomTag[]) =>
  custom.find((t) => t.id === category)?.label ?? BUILT_IN_LABELS[category] ?? category;

/** A saved rule with its keys worked out once, so matching many names against it is cheap. */
export interface PreparedRule<R extends SavedRule = SavedRule> {
  rule: R;
  key: string;
  latin: string;
  sound: string;
  words: string[];
}

export const prepareRules = <R extends SavedRule>(rules: R[]): PreparedRule<R>[] =>
  (Array.isArray(rules) ? rules : [])
    .filter((r) => r && typeof r.merchant === 'string' && typeof r.category === 'string' && r.category)
    .map((rule) => {
      const key = merchantKey(rule.merchant);
      const latin = englishLetters(key);
      return { rule, key, latin, sound: soundKey(latin), words: latin.split(' ').filter(Boolean) };
    })
    .filter((p) => p.key && p.latin);

/** Rules saved as { merchantKey: category }, prepared once per map object. */
const preparedMaps = new WeakMap<object, PreparedRule[]>();
export const prepareRuleMap = (map: Record<string, string>): PreparedRule[] => {
  if (!map || typeof map !== 'object') return [];
  let list = preparedMaps.get(map);
  if (!list) {
    list = prepareRules(Object.entries(map).map(([merchant, category]) => ({ merchant, category })));
    preparedMaps.set(map, list);
  }
  return list;
};

export type RuleMatch = 'exact' | 'sound' | 'words';

/**
 * The person's saved rule for a merchant, by these steps:
 *  1. the same name ("Swiggy" = "swiggy", "स्विग्गी" = "swiggi" in English letters);
 *  2. the same sound, for names of 4+ letters ("sviggy" = "swiggy");
 *  3. every word of the saved name is a whole word of this name ("swiggy" in "swiggy bangalore");
 *     the longest such saved name wins. One-word names written as one (a UPI id like
 *     "swiggyupi") may start with a saved name of 5+ letters.
 * Never part of a word: a rule for "ola" doesn't touch "Coca Cola", nor "sharma" "sharmaji".
 */
export const findSavedRule = <R extends SavedRule>(
  names: string[],
  rules: PreparedRule<R>[],
): { rule: R; how: RuleMatch } | null => {
  const keys = [...new Set(names.map(merchantKey).filter(Boolean))];
  if (!keys.length || !rules.length) return null;
  const latin = keys.map(englishLetters).filter(Boolean);
  for (const r of rules) if (keys.includes(r.key) || latin.includes(r.latin)) return { rule: r.rule, how: 'exact' };
  const sounds = latin.map(soundKey);
  for (const r of rules) if (r.sound.length >= 4 && sounds.includes(r.sound)) return { rule: r.rule, how: 'sound' };

  let best: PreparedRule<R> | null = null;
  for (const r of rules) {
    const fits = latin.some((name) => {
      const nameWords = name.split(' ');
      if (r.words.every((w) => nameWords.includes(w)) && (r.words.length >= 2 || r.words[0].length >= 3)) return true;
      const squashed = r.words.join('');
      return nameWords.length === 1 && squashed.length >= 5 && name.length > squashed.length && name.startsWith(squashed);
    });
    if (fits && (!best || r.latin.length > best.latin.length)) best = r;
  }
  return best ? { rule: best.rule, how: 'words' } : null;
};

/** A name the person gave this payee before replaces the one read. */
const applyAlias = (m: MerchantReading, hint: string, aliases: Record<string, string> | undefined): MerchantReading => {
  if (!aliases || typeof aliases !== 'object') return m;
  for (const k of [merchantKey(m.spoken), merchantKey(hint), m.key]) {
    if (!k || !Object.prototype.hasOwnProperty.call(aliases, k)) continue;
    const name = String(aliases[k] ?? '').trim().slice(0, 50);
    const brand = name ? brandByAlias(name) : null;
    return {
      display: name,
      spoken: m.spoken || hint,
      key: merchantKey(name),
      kind: !name ? 'none' : brand ? 'brand' : m.kind === 'brand' ? 'name' : m.kind,
      match: brand ? 'exact' : undefined,
      fromAlias: true,
    };
  }
  return m;
};

const run = (input: CategoryInput): CategoryResult => {
  const type = input.type === 'credit' ? 'credit' : 'debit';
  const custom = (input.customTags ?? []).filter((t) => t && t.id && t.label);
  const valid = (c: string) => !!c && (c in BUILT_IN_LABELS || custom.some((t) => t.id === c));
  const label = (c: string) => labelOf(c, custom);

  const said = aliasForm(String(input.sentence ?? '').slice(0, 500)).split(' ').filter(Boolean);
  const latin = said.map((w) => (hasDevanagari(w) ? englishLetters(w).replace(/ /g, '') : w));
  const saidText = said.join(' ');
  const latinText = latin.join(' ');

  const hint = String(input.merchant ?? '').slice(0, 80);
  const { reading, brand: brandHit } = readMerchant(said, latin, hint, type);
  const merchant = applyAlias(reading, hint, input.aliases);
  // Words that are part of the brand's own name ("Metro Cash and Carry", "Pizza Hut") weren't said as a category
  const outsideBrand = (words: string[]) =>
    words.map((w, i) => (brandHit && i >= brandHit.start && i <= brandHit.end ? '·' : w)).join(' ');
  const saidOutside = outsideBrand(said);
  const latinOutside = outsideBrand(latin);
  const name = merchant.display;
  const candidates: CategoryCandidate[] = [];
  const add = (category: string, score: number, source: CategorySource, reason: string) => {
    if (!valid(category) || category === 'miscellaneous') return;
    if (type === 'credit' && !CREDIT_OK.has(category) && ['said', 'brand', 'shared_rules'].includes(source)) return;
    if (type === 'debit' && CREDIT_ONLY.has(category) && source !== 'rule' && source !== 'history') return;
    candidates.push({ category, score, source, reason });
  };

  // 1. The person's saved rule
  if (name) {
    // The reader's own payee too: a saved "Balaji Traders" rule must win even if a brand sounded close
    const keys = [...new Set([merchant.key, merchantKey(merchant.spoken), merchantKey(hint)].filter(Boolean))];
    const hit = findSavedRule(keys, prepareRules((input.rules ?? []).filter((r) => r && valid(r.category))));
    if (hit) {
      const score = hit.how === 'exact' ? SCORE.rule : hit.how === 'sound' ? SCORE.ruleBySound : SCORE.ruleByWords;
      add(hit.rule.category, score, 'rule', `You always tag ${name} as ${label(hit.rule.category)}`);
    }

    // 2. What they picked for this merchant before
    const history = input.history ?? {};
    const counts = keys.map((k) => history[k]).find((c) => c && typeof c === 'object');
    if (counts) {
      const best = Object.entries(counts)
        .filter(([c, n]) => valid(c) && typeof n === 'number' && n > 0)
        .sort((a, b) => b[1] - a[1])[0];
      if (best) add(best[0], SCORE.history, 'history', `You picked ${label(best[0])} for ${name} before`);
    }
  }

  // 3. A custom tag or a category word said for this payment
  for (const t of custom) {
    const l = aliasForm(t.label);
    if (hasPhrase(saidText, l) || hasPhrase(latinText, englishLetters(l))) add(t.id, SCORE.custom, 'custom', `You said "${t.label}"`);
  }
  const saidWords: Array<{ category: string; at: number; word: string }> = [];
  for (const [category, words] of CATEGORY_WORDS) {
    for (const w of words) {
      const text = hasDevanagari(w) ? saidOutside : latinOutside;
      if (!hasPhrase(text, w)) continue;
      saidWords.push({ category, at: ` ${text} `.indexOf(` ${w} `), word: w });
      break;
    }
  }
  saidWords.sort((a, b) => a.at - b.at);
  saidWords.forEach((s, i) =>
    add(s.category, WEAK_WORDS.has(s.word) ? SCORE.saidWeak : i === 0 ? SCORE.said : SCORE.saidLater, 'said', `You said "${s.word}"`),
  );

  // 4. The brand dictionary
  const brand = merchant.kind === 'brand' ? brandByAlias(merchant.display) : null;
  if (brand) {
    const score = merchant.match === 'slip' ? SCORE.brandBySlip : merchant.match === 'sound' ? SCORE.brandBySound : SCORE.brand;
    add(brand.category, score, 'brand', `${brand.name} is ${label(brand.category)}`);
  }

  // 5. Own accounts on both sides
  if ((input.ownAccountsNamed ?? 0) >= 2) add('self_transfer', SCORE.self, 'self', 'Both accounts are yours');

  // 6. The shared merchant rules (the SMS ones), on the English name and sentence
  const shared = predictTag(name ? englishLetters(name) : null, latinText, type);
  if (shared === 'self_transfer') add(shared, SCORE.self, 'self', 'Money between your own accounts');
  else if (shared === 'money_transfer' || (shared === 'money_received' && merchant.kind === 'person')) {
    add(shared, SCORE.person, 'person', `${name || 'This'} looks like a person`);
  } else if (shared === 'money_received') add(shared, SCORE.directionPlain, 'direction', 'Money came in');
  else if (type === 'credit') add(shared, SCORE.directionNamed, 'direction', `You said ${label(shared)}`);
  else if (shared !== 'miscellaneous') add(shared, SCORE.shared, 'shared_rules', `${name} is usually ${label(shared)}`);

  // 7. A person, when nothing above said so
  if (merchant.kind === 'person') {
    add(type === 'credit' ? 'money_received' : 'money_transfer', SCORE.person, 'person', `${name} looks like a person`);
  }

  // 8. The AI, only if the word it relied on was really said
  const ai = input.ai;
  if (ai && valid(ai.category) && ai.evidence) {
    const ev = aliasForm(ai.evidence);
    if (hasPhrase(saidText, ev) || hasPhrase(latinText, englishLetters(ev))) add(ai.category, SCORE.ai, 'ai', `You said "${ai.evidence}"`);
  }

  return decide(merchant, candidates, type);
};

const decide = (merchant: MerchantReading, all: CategoryCandidate[], type: 'debit' | 'credit'): CategoryResult => {
  // One entry per category: its strongest source, lifted when two different sources agree
  const byCategory = new Map<string, CategoryCandidate & { sources: Set<CategorySource> }>();
  for (const c of all) {
    const prev = byCategory.get(c.category);
    if (!prev) byCategory.set(c.category, { ...c, sources: new Set([c.source]) });
    else {
      prev.sources.add(c.source);
      if (c.score > prev.score) Object.assign(prev, { score: c.score, source: c.source, reason: c.reason });
    }
  }
  const ranked = [...byCategory.values()]
    .map(({ sources, ...c }) => {
      // The brand list and the shared rules both know brands: they count as one voice, not two
      const independent = new Set([...sources].map((s) => (s === 'shared_rules' ? 'brand' : s)));
      return { ...c, score: independent.size >= 2 ? Math.max(c.score, SCORE.agreement) : c.score };
    })
    .sort((a, b) => b.score - a.score || SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source));

  const top = ranked[0];
  const confidence = top ? top.score : 0;
  const band: CategoryResult['band'] = confidence >= 0.9 ? 'sure' : confidence >= 0.6 ? 'check' : 'choose';
  const category = band === 'choose' ? null : top.category;
  const options: string[] = [];
  for (const c of [...ranked.map((r) => r.category), ...DEFAULT_OPTIONS[type]]) {
    if (c !== category && !options.includes(c)) options.push(c);
    if (options.length === 3) break;
  }
  return {
    merchant,
    category,
    confidence,
    band,
    source: top && category ? top.source : null,
    reason: top && category ? top.reason : '',
    options,
    candidates: ranked,
  };
};

/**
 * The merchant and category for a spoken payment. Never throws: on any error the answer is
 * "choose a category" with the usual options, so saving always works.
 */
export const classifyCategory = (input: CategoryInput): CategoryResult => {
  try {
    return run(input ?? { sentence: '' });
  } catch {
    const type = input?.type === 'credit' ? 'credit' : 'debit';
    return {
      merchant: { display: '', spoken: '', key: '', kind: 'none' },
      category: null,
      confidence: 0,
      band: 'choose',
      source: null,
      reason: '',
      options: DEFAULT_OPTIONS[type].slice(0, 3),
      candidates: [],
      failed: true,
    };
  }
};

/** A payment read from an SMS, a scanned statement or typed by hand: a payee name, maybe the message. */
export interface TransactionCategoryInput {
  merchant: string | null | undefined;
  /** The SMS text, when there is one: "towards your credit card", "salary credited". */
  body?: string | null;
  type?: 'debit' | 'credit';
  isSalary?: boolean;
  /** The SMS parser's kind ("card_bill_payment", "emi_debit"...). */
  kind?: string;
  /** The person's "Always tag" rules, prepared once (prepareRules / prepareRuleMap). */
  rules?: PreparedRule[];
  /** Tags the person made ("Gym"). */
  customTags?: CustomTag[];
}

export interface TransactionCategory {
  category: string;
  /** What decided it; null when nothing did (the fallback). */
  source: CategorySource | null;
  reason: string;
}

/**
 * The one category answer for SMS, scans and manual entry, so every path agrees with voice:
 * 1. the person's saved rule (same matching as voice);
 * 2. what the message itself says (card bill, salary, EMI, ATM, self transfer) from the shared rules;
 * 3. the brand dictionary, the person's own tags and clear category words in the payee name;
 * 4. the shared rules on the name alone, else Misc (Money in for a credit).
 * Never throws.
 */
export const categoryForTransaction = (input: TransactionCategoryInput): TransactionCategory => {
  const type = input?.type === 'credit' ? 'credit' : 'debit';
  const merchant = String(input?.merchant ?? '').slice(0, 200).trim();
  try {
    if (merchant && input.rules?.length) {
      const hit = findSavedRule([merchant], input.rules);
      if (hit) {
        const label = labelOf(hit.rule.category, input.customTags ?? []);
        return { category: hit.rule.category, source: 'rule', reason: `You always tag ${hit.rule.merchant} as ${label}` };
      }
    }
    const shared = predictTag(merchant || null, input.body ?? null, type, !!input.isSalary, input.kind);
    // The message or its kind changed the answer: it knows things the name can't (a card bill to "CRED")
    if (shared !== predictTag(merchant || null, null, type)) {
      return { category: shared, source: 'shared_rules', reason: `The message says ${labelOf(shared, [])}` };
    }
    if (merchant) {
      const r = classifyCategory({ sentence: merchant, merchant, type, customTags: input.customTags });
      const trusted =
        (r.source === 'brand' && r.merchant.match !== 'slip') ||
        r.source === 'custom' ||
        (r.source === 'said' && r.band === 'sure');
      if (r.category && trusted) return { category: r.category, source: r.source, reason: r.reason };
    }
    const fallback = type === 'credit' ? 'money_received' : 'miscellaneous';
    return { category: shared, source: shared === fallback ? null : 'shared_rules', reason: '' };
  } catch {
    return { category: type === 'credit' ? 'money_received' : 'miscellaneous', source: null, reason: '' };
  }
};

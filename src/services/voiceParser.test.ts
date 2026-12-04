import assert from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { parseSpokenTransaction, amountWasSpoken, matchAccount, normalizeSpoken, cleanPayee } from './voiceParser.ts';
import { readSpokenLocally } from './voiceLocalRead.ts';

// Mirrors backend/src/ai/voice-parser.spec.ts
const ACCOUNTS = ['HDFC Bank', 'Kotak Mahindra Bank', 'State Bank of India', 'Cash'];
const NOW = Date.UTC(2026, 10, 14, 4, 30); // 14 Nov 2026, 10:00 IST
const amountOf = (s: string) => parseSpokenTransaction(s, ACCOUNTS, NOW).amount;

test('spoken amounts in digits, Hindi and English words', () => {
  const cases: Array<[string, number]> = [
    ['450 rupaye', 450],
    ['₹1,200 diye', 1200],
    ['2k bheje', 2000],
    ['dedh sau ki chai', 150],
    ['dhai hazaar kiraya', 2500],
    ['saade teen sau rupaye', 350],
    ['paune do sau rupaye', 175],
    ['do sau pachas rupaye', 250],
    ['2 hazaar 500 rupaye', 2500],
    ['two hundred and fifty rupees', 250],
    ['४५० रुपये खर्च किए', 450],
    ['पांच सौ रुपये दिए', 500],
  ];
  for (const [said, want] of cases) assert.strictEqual(amountOf(said), want, said);
  assert.strictEqual(amountOf('Rahul ko paise diye cash mein'), null);
});

test('a Hinglish expense with a bank', () => {
  const d = parseSpokenTransaction('Swiggy pe 450 rupaye kharch kiye HDFC se', ACCOUNTS, NOW);
  assert.deepStrictEqual(
    { type: d.type, amount: d.amount, merchant: d.merchant, category: d.category, account: d.account },
    { type: 'debit', amount: 450, merchant: 'Swiggy', category: 'food', account: 'HDFC Bank' },
  );
});

test('income, cash, Devanagari bank names and past days', () => {
  assert.strictEqual(parseSpokenTransaction('Rahul se 500 rupaye mile', ACCOUNTS, NOW).type, 'credit');
  assert.strictEqual(parseSpokenTransaction('chai 20 rupaye cash', ACCOUNTS, NOW).account, 'Cash');
  assert.strictEqual(parseSpokenTransaction('पेट्रोल 500 रुपये कोटक से', ACCOUNTS, NOW).account, 'Kotak Mahindra Bank');
  assert.strictEqual(parseSpokenTransaction('kal auto 80 rupaye', ACCOUNTS, NOW).date, '2026-11-13');
  assert.strictEqual(matchAccount(normalizeSpoken('I spent ₹450 at Swiggy from HDFC.'), ACCOUNTS), 'HDFC Bank');
  assert.strictEqual(parseSpokenTransaction('Amazon 999 rupaye', ACCOUNTS, NOW).account, null);
});

test('the rules know when they are enough and when the AI should look', () => {
  // Clear: one amount, a known brand
  assert.strictEqual(readSpokenLocally('Swiggy pe 450 rupaye kharch kiye HDFC se', ACCOUNTS, NOW).confident, true);
  assert.strictEqual(readSpokenLocally('petrol 500 rupaye cash', ACCOUNTS, NOW).confident, true);
  // No amount
  assert.strictEqual(readSpokenLocally('Rahul ko paise diye', ACCOUNTS, NOW).confident, false);
  // Two transactions in one sentence
  assert.strictEqual(readSpokenLocally('chai 20 aur auto 50', ACCOUNTS, NOW).confident, false);
  // Unknown purpose
  assert.strictEqual(readSpokenLocally('Sharma ji ko 300 rupaye diye', ACCOUNTS, NOW).confident, false);
  // A brand said in Hindi is read on the phone; a Hindi name it doesn't know goes to the AI
  assert.strictEqual(readSpokenLocally('स्विगी पे 450 रुपये', ACCOUNTS, NOW).confident, true);
  assert.strictEqual(readSpokenLocally('शर्मा स्टोर पे 450 रुपये', ACCOUNTS, NOW).confident, false);
});

test('amountWasSpoken', () => {
  assert.strictEqual(amountWasSpoken('dedh sau ki chai', 150), true);
  assert.strictEqual(amountWasSpoken('450 rupaye', 540), false);
});

/* ---- Banks by every name, and notes without bank or filler words ---- */

const MINE = ['Kotak Mahindra Bank ••6341', 'State Bank of India ••0918', 'Bank of Baroda ••5604', 'HDFC Bank ••4421', 'HDFC Bank ••7788', 'Cash'];
const read = (s: string) => readSpokenLocally(s, MINE).draft;

test('SBI is found by every way people say it', () => {
  for (const s of ['spent 450 on swiggy from sbi', 'maine kal sbi se 1500 rupaye ka grocery liya', 'spent 120 on auto from s b i', 'paid 200 from state bank for petrol', 'एसबीआई से 200 रुपये चाय पर खर्च किए']) {
    assert.strictEqual(read(s).account, 'State Bank of India ••0918', s);
  }
});

test('the word "bank" alone names no account', () => {
  assert.strictEqual(read('paid 500 at the bank for locker').account, null);
});

test('two accounts at one bank: the last 4 digits pick one, no digits picks none', () => {
  assert.strictEqual(read('paid 300 from hdfc 4421 for medicines').account, 'HDFC Bank ••4421');
  assert.strictEqual(read('paid 300 from hdfc 4421 for medicines').amount, 300);
  assert.strictEqual(read('bought shoes for 2499 from amazon with my hdfc card').account, null);
});

test('the note has no bank, card or filler words', () => {
  assert.strictEqual(read('paid 200 for petrol using bank of baroda').merchant, 'Petrol');
  assert.strictEqual(read('I bought shoes for 2499 from Amazon with my HDFC card').merchant, 'Amazon');
  assert.strictEqual(read('spent 450 on swiggy from sbi').merchant, 'Swiggy');
  assert.strictEqual(read('recharged jio 299 from baroda').merchant, 'Jio');
});

test('a payee from the AI is cleaned the same way', () => {
  assert.strictEqual(cleanPayee('Swiggy SBI Card', MINE), 'Swiggy');
  assert.strictEqual(cleanPayee('Rahul via GPay', MINE), 'Rahul');
  assert.strictEqual(cleanPayee('Pawar Petroleum', MINE), 'Pawar Petroleum');
});

test('the voice reader, bank module and category engine are the same on the phone and the server', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').split(String.fromCharCode(13)).join('');
  const fix = 'Run node scripts/sync-voice-parser.mjs';
  assert.strictEqual(read('../../backend/src/ai/bank-match.ts'), read('./bankMatch.ts'), fix);
  const server = read('../../backend/src/ai/voice-parser.ts')
    .replace("from '../sync/merchant-tag-rules';", "from '../constants/merchantTagRules';")
    .replace("from './bank-match';", "from './bankMatch';");
  assert.strictEqual(server, read('./voiceParser.ts'), fix);
  const fromServer = (s: string) =>
    s
      .replace("from '../sync/merchant-tag-rules';", "from '../constants/merchantTagRules';")
      .replace("from './merchant-dictionary';", "from './merchantDictionary';");
  for (const [app, srv] of [
    ['./categoryEngine.ts', '../../backend/src/ai/category-engine.ts'],
    ['./merchantDictionary.ts', '../../backend/src/ai/merchant-dictionary.ts'],
    ['./transliterate.ts', '../../backend/src/ai/transliterate.ts'],
  ]) {
    assert.strictEqual(fromServer(read(srv)), read(app), `${app}: ${fix}`);
  }
});

test('clear sentences stay on the phone; unsure ones go to the AI', () => {
  const onPhone = (s: string) => readSpokenLocally(s, MINE).confident;
  for (const s of ['spent 450 on swiggy from sbi', 'paid 200 for petrol using bank of baroda', 'chai 20 rupees cash', 'recharged jio 299 from baroda']) {
    assert.strictEqual(onPhone(s), true, s);
  }
  // A misheard bank, a payee that would be a guess, a bank with no account here
  for (const s of ['spent 450 on swiggy from esbiai', 'paid 300 to rahul for the movie tickets yesterday', 'dinner at barbeque nation 3400 from icici']) {
    assert.strictEqual(onPhone(s), false, s);
  }
});

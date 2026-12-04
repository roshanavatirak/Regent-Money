import assert from 'node:assert';
import { test } from 'node:test';
import { parseSpokenTransaction, normalizeSpoken, HINDI_BRANDS } from './voiceParser.ts';
import { normalizeMerchantName } from '../constants/transactionTags.ts';

const ACCOUNTS = ['HDFC Bank', 'Kotak Mahindra Bank', 'State Bank of India', 'Cash'];
const NOW = Date.UTC(2026, 10, 14, 4, 30);
const read = (s: string) => parseSpokenTransaction(s, ACCOUNTS, NOW);

test('a brand said in Hindi gets its English name and its category', () => {
  const d = read('स्विग्गी पर ₹400 एचडीएफसी से');
  assert.deepStrictEqual(
    { amount: d.amount, merchant: d.merchant, category: d.category },
    { amount: 400, merchant: 'Swiggy', category: 'food' },
  );
  assert.strictEqual(read('उबर पे 250 दिए').category, 'transport');
  assert.strictEqual(read('नेटफ्लिक्स 649 का रिचार्ज').merchant, 'Netflix');
});

test('the nukta dot, written either way, does not change the brand', () => {
  // ज़ as one character (U+095B) and as ज + U+093C
  assert.match(normalizeSpoken('ज़ोमैटो'), /zomato/);
  assert.match(normalizeSpoken('ज़ोमैटो'), /zomato/);
  assert.strictEqual(read('ज़ोमैटो पर 300').merchant, 'Zomato');
});

test('Hindi words that are not brands stay as they were', () => {
  assert.strictEqual(normalizeSpoken('शर्मा जी को 500'), 'शर्मा जी को 500');
});

test('every Hindi brand key is plain Devanagari with no nukta', () => {
  for (const key of Object.keys(HINDI_BRANDS)) {
    assert.match(key, /^[ऀ-ॣ०-ॿ]+$/, key);
    assert.doesNotMatch(key, /[़क़-य़]/, key);
  }
});

test('a merchant name in Hindi is kept, so saved rules can match it', () => {
  assert.strictEqual(normalizeMerchantName('शर्मा स्टोर!'), 'शर्मा स्टोर');
  assert.strictEqual(normalizeMerchantName('  Café   Coffee Day '), 'café coffee day');
  assert.strictEqual(normalizeMerchantName('SWIGGY*Order'), 'swiggy order');
});

import assert from 'node:assert';
import { test } from 'node:test';
import { mmkvStorage } from '../../db/mmkv.ts';
import { highlightSentence, learnAccountWord, learnNote, learnedAccountFor, learnedNote } from './voiceLearning.ts';

const ACCOUNTS = ['State Bank of India ••0918', 'Kotak Mahindra Bank ••6341', 'Cash'];
const marks = (s: string, d: { amount: number | null; merchant: string; account: string | null }) =>
  highlightSentence(s, d, ACCOUNTS)
    .filter((w) => w.kind)
    .map((w) => `${w.text.trim()}=${w.kind}`);

test('the heard sentence shows which words became the amount, account and note', () => {
  assert.deepStrictEqual(marks('spent ₹450 on Swiggy from SBI', { amount: 450, merchant: 'Swiggy', account: 'State Bank of India ••0918' }), [
    '₹450=amount',
    'Swiggy=payee',
    'SBI=account',
  ]);
  // Words as said are kept exactly, spaces included
  const words = highlightSentence('dhai sau ka petrol kotak se', { amount: 250, merchant: 'Petrol', account: 'Kotak Mahindra Bank ••6341' }, ACCOUNTS);
  assert.strictEqual(words.map((w) => w.text).join(''), 'dhai sau ka petrol kotak se');
  assert.deepStrictEqual(words.filter((w) => w.kind === 'amount').map((w) => w.text), ['dhai', 'sau']);
});

test('a corrected note is used next time for the same words', () => {
  mmkvStorage.clearAll();
  assert.strictEqual(learnedNote('Rahul Movie Tickets'), null);
  learnNote('Rahul Movie Tickets', 'Rahul');
  assert.strictEqual(learnedNote('rahul movie tickets'), 'Rahul');
  learnNote('Same', 'same'); // not a correction
  assert.strictEqual(learnedNote('Same'), null);
});

test('a word taught for an account is recognised in later sentences', () => {
  mmkvStorage.clearAll();
  learnAccountWord('esbiai', 'acc-sbi');
  assert.strictEqual(learnedAccountFor('spent 200 on chai from esbiai'), 'acc-sbi');
  assert.strictEqual(learnedAccountFor('spent 200 on chai'), null);
  learnAccountWord('4421', 'acc-x'); // numbers are never taught
  assert.strictEqual(learnedAccountFor('paid 4421'), null);
});

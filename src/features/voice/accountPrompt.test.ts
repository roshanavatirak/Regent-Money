import assert from 'node:assert';
import { test } from 'node:test';
import { accountPrompt, bankDisplayName } from './accountPrompt.ts';

const mine = [
  { id: 'kotak', label: 'Kotak Mahindra Bank ••5039' },
  { id: 'sbi', label: 'State Bank of India ••4020' },
  { id: 'slice', label: 'slice ••5604' },
];

test('a bank the person has no account at is named, in Hindi or English', () => {
  assert.deepEqual(accountPrompt('स्विग्गी पर ₹400 एचडीएफसी से', mine), { notHere: 'HDFC', choiceIds: [] });
  assert.deepEqual(accountPrompt('400 on swiggy from icici', mine), { notHere: 'ICICI', choiceIds: [] });
});

test('nothing to say when the account was found or nothing was named', () => {
  assert.deepEqual(accountPrompt('400 on swiggy from sbi', mine), { notHere: null, choiceIds: [] });
  assert.deepEqual(accountPrompt('400 on swiggy', mine), { notHere: null, choiceIds: [] });
  // Paytm is also a shop: "paid on Paytm" isn't "you have no Paytm account"
  assert.deepEqual(accountPrompt('200 paid on paytm', mine), { notHere: null, choiceIds: [] });
});

test('two accounts at the bank that was said: offer just those', () => {
  const twoSbi = [...mine, { id: 'sbi2', label: 'State Bank of India ••7788' }];
  assert.deepEqual(accountPrompt('500 from sbi', twoSbi), { notHere: null, choiceIds: ['sbi', 'sbi2'] });
});

test('bank names read the way people say them', () => {
  assert.equal(bankDisplayName('hdfc'), 'HDFC');
  assert.equal(bankDisplayName('kotak'), 'Kotak');
});

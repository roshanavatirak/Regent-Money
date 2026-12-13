import assert from 'node:assert';
import { test } from 'node:test';
import { isEpfoSender, isForThisAccount, looksLikeEpfoMoney, parseEpfoBalance, parseEpfoSms, readDueMonth } from './epfoSms.ts';

test('only EPFO headers count as EPFO', () => {
  assert.equal(isEpfoSender('VM-EPFOHO'), true);
  assert.equal(isEpfoSender('JD-EPFOHO-S'), true);
  assert.equal(isEpfoSender('EPFOHO'), true);
  assert.equal(isEpfoSender('AX-HDFCBK'), false);
  assert.equal(isEpfoSender('+917738299899'), false);
  assert.equal(isEpfoSender(''), false);
});

test('due months in every form EPFO uses', () => {
  assert.equal(readDueMonth('122026'), '2026-12');
  assert.equal(readDueMonth('202612'), '2026-12');
  assert.equal(readDueMonth('11/2026'), '2026-11');
  assert.equal(readDueMonth('Nov-2026'), '2026-11');
  assert.equal(readDueMonth('132026'), null);
  assert.equal(readDueMonth(''), null);
});

test('reads a contribution credit alert', () => {
  const sms =
    'Dear XXXXXXXX5458, your passbook balance against PYKRP00123450000012345 is Rs. 5,442/-. Contribution of Rs. 4,136/- for due month 122026 has been received.';
  assert.deepEqual(parseEpfoSms(sms), { dueMonth: '2026-12', contribution: 4136, balance: 5442, tail: '5458' });
});

test('loose on wording: other order, ₹, INR and passbook month form', () => {
  assert.deepEqual(parseEpfoSms('EPFO: Contribution amount INR 3600.00 credited for due month 202611. Balance Rs 1,23,456'), {
    dueMonth: '2026-11',
    contribution: 3600,
    balance: 123456,
    tail: null,
  });
  assert.equal(parseEpfoSms('Your contribution of ₹2,400 for due-month Nov-2026 has been deposited')?.dueMonth, '2026-11');
});

test('never reads OTP, KYC, claims or a balance-only reply', () => {
  assert.equal(parseEpfoSms('123456 is your OTP for EPFO login. Contribution received.'), null);
  assert.equal(parseEpfoSms('Your KYC (Aadhaar) has been approved by employer.'), null);
  assert.equal(parseEpfoSms('Your claim for Rs 50,000 has been settled.'), null);
  assert.equal(parseEpfoSms('Your EPF balance is Rs 5,442. Last contribution Rs 4,136.'), null);
  assert.equal(parseEpfoSms('Contribution of Rs. 4,136/- has been received.'), null); // no month
  assert.equal(parseEpfoSms(''), null);
});

test("someone else's PF on the same phone is left alone", () => {
  const facts = { dueMonth: '2026-12', contribution: 100, balance: null, tail: '1111' };
  assert.equal(isForThisAccount(facts, '5458'), false);
  assert.equal(isForThisAccount(facts, '1111'), true);
  assert.equal(isForThisAccount({ ...facts, tail: null }, '5458'), true);
  assert.equal(isForThisAccount(facts, null), true);
});

test('balance reply: your share plus the company share (pension left out)', () => {
  const r = parseEpfoBalance('Dear Member, UAN XXXXXXXX5458. EPF Balance: EE AMT: Rs 4,168 ER AMT: Rs 1,274 Pension AMT: Rs 2,894 -EPFO');
  assert.deepEqual(r, { balance: 5442, tail: '5458' });
});

test('balance reply with one stated balance', () => {
  assert.equal(parseEpfoBalance('Your EPF balance is Rs. 5,442.00 as on 12-12-2026')?.balance, 5442);
});

test('balance: OTP and messages without a balance are ignored', () => {
  assert.equal(parseEpfoBalance('Your OTP is 123456. Balance Rs 10'), null);
  assert.equal(parseEpfoBalance('Your claim has been settled for Rs 5,000'), null);
});

test('unreadable but about money: counted; OTP, KYC and claims are not', () => {
  assert.equal(looksLikeEpfoMoney('Dear member, an amount of Rs 5,136 has been credited to your PF account for Dec 2026'), true);
  assert.equal(looksLikeEpfoMoney('Your EPF passbook balance is INR 5,442'), true);
  assert.equal(looksLikeEpfoMoney('Your OTP for UAN activation is 123456'), false);
  assert.equal(looksLikeEpfoMoney('Your KYC has been approved'), false);
  assert.equal(looksLikeEpfoMoney('Your claim of Rs 5,000 has been settled'), false);
  assert.equal(looksLikeEpfoMoney('Welcome to EPFO services'), false);
});

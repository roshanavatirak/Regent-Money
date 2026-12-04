import assert from 'node:assert';
import { test } from 'node:test';
import { balanceFlows, buildReviewItems, buildSavePayload, itemProblem, totals } from './reviewModel.ts';

const row = (p: any) => ({
  key: 'r',
  fileIndex: 0,
  type: 'debit',
  amount: 100,
  date: '2026-11-25',
  time: '10:14',
  merchant: 'Swiggy',
  category: 'food',
  referenceId: null,
  balanceAfter: null,
  paymentMode: 'upi',
  uncertain: [],
  match: { bankProfileId: 'hdfc', confidence: 'high', reasonCode: 'account_digits', reason: 'Screenshot shows account ••4821' },
  duplicateOf: null,
  transfer: null,
  ...p,
});

const accounts = [
  { id: 'hdfc', bankName: 'HDFC Bank', accountNumberSuffix: '4821', currentBalance: 1000 },
  { id: 'sbi', bankName: 'State Bank of India', accountNumberSuffix: '1190', currentBalance: 500 },
  { id: 'cash_u1', bankName: 'Cash', accountType: 'Cash', currentBalance: 50 },
];

test('only certain, new rows start ticked', () => {
  const items = buildReviewItems([
    row({ key: 'a' }),
    row({ key: 'b', match: { bankProfileId: 'hdfc', confidence: 'medium', reasonCode: 'history', reason: '' } }),
    row({ key: 'c', match: { bankProfileId: null, confidence: 'none', reasonCode: 'none', reason: '' } }),
    row({ key: 'd', duplicateOf: { id: 'tx1', kind: 'debit' } }),
  ]);
  assert.deepStrictEqual(items.map((i) => [i.key, i.selected, i.accountState]), [
    ['a', true, 'confirmed'],
    ['b', false, 'suggested'],
    ['c', false, 'missing'],
    ['d', false, 'confirmed'],
  ]);
  assert.strictEqual(itemProblem(items[2]), 'Pick the account for Swiggy.');
});

test('both sides of a transfer become one item', () => {
  const t = (direction: string, other: string) => ({ groupKey: 'g1', kind: 'self', direction, otherAccountId: null, otherRowKey: other, existingOther: null, createOther: false, evidence: ['Both sides share reference …0131'] });
  const items = buildReviewItems([
    row({ key: 'd', amount: 5000, category: 'money_transfer', transfer: t('out', 'c') }),
    row({ key: 'c', type: 'credit', amount: 5000, match: { bankProfileId: 'sbi', confidence: 'high', reasonCode: 'x', reason: '' }, transfer: t('in', 'd') }),
  ]);
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].kind, 'transfer');
  assert.strictEqual(items[0].fromId, 'hdfc');
  assert.strictEqual(items[0].toId, 'sbi');
  assert.strictEqual(items[0].selected, true);

  const payload = buildSavePayload(items, true, []);
  assert.deepStrictEqual(payload.rows, []);
  assert.strictEqual(payload.transfers[0].fromBankProfileId, 'hdfc');
  assert.strictEqual(payload.transfers[0].toBankProfileId, 'sbi');
  assert.deepStrictEqual(totals(items), { out: 0, inn: 0 });
});

test('a Paytm "to self" row whose other side SMS already saved links it', () => {
  const items = buildReviewItems([
    row({
      key: 'd',
      amount: 5000,
      transfer: { groupKey: 'g2', kind: 'self', direction: 'out', otherAccountId: 'sbi', otherRowKey: null, existingOther: { id: 'inc_sms_9', kind: 'credit' }, createOther: false, evidence: [] },
    }),
  ]);
  const i = items[0];
  assert.strictEqual(i.fromId, 'hdfc');
  assert.strictEqual(i.toId, 'sbi');
  assert.strictEqual(i.existingCreditId, 'inc_sms_9');
  const p = buildSavePayload(items, true, []).transfers[0];
  assert.strictEqual(p.toBankProfileId, undefined);
  assert.strictEqual(p.existingCreditId, 'inc_sms_9');
  // SBI already has the money in: only HDFC moves
  assert.deepStrictEqual(balanceFlows(items, accounts).map((f) => [f.account.id, f.after]), [['hdfc', -4000]]);
});

test('"to self" with no known account waits for the user', () => {
  const items = buildReviewItems([
    row({ key: 'd', transfer: { groupKey: 'g3', kind: 'self', direction: 'out', otherAccountId: null, otherRowKey: null, existingOther: null, createOther: false, evidence: [] } }),
  ]);
  assert.strictEqual(items[0].selected, false);
  assert.strictEqual(itemProblem(items[0]), 'Pick the account the transfer went into.');
});

test('an ATM row stays a bank row and moves cash too', () => {
  const items = buildReviewItems([
    row({ key: 'a', amount: 2000, category: 'cash_withdrawals', match: { bankProfileId: 'sbi', confidence: 'high', reasonCode: 'x', reason: '' }, transfer: { groupKey: 'g4', kind: 'atm', direction: 'out', otherAccountId: 'cash_u1', otherRowKey: null, existingOther: null, createOther: false, evidence: [] } }),
  ]);
  assert.strictEqual(items[0].kind, 'row');
  assert.strictEqual(items[0].atmCashId, 'cash_u1');
  assert.deepStrictEqual(balanceFlows(items, accounts).map((f) => [f.account.id, f.after]), [['sbi', -1500], ['cash_u1', 2050]]);
  assert.strictEqual(buildSavePayload(items, true, []).rows[0].category, 'cash_withdrawals');
});

import assert from 'node:assert';
import { test } from 'node:test';
import { indexSaved, rowMoment } from '../../utils/duplicateMatch.ts';
import { balanceFlows, buildReviewItems, buildSavePayload, itemProblem, markDuplicates, totals } from './reviewModel.ts';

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

/* ---- Already saved? ---- */

const savedRow = (p: object = {}) => ({ id: 'tx_sms_1', kind: 'debit' as const, bankProfileId: 'hdfc', amount: 214, timestamp: rowMoment('2026-11-24', '09:13')!, referenceId: null, name: 'Swiggy', ...p });
const scanned = (p: object = {}) => row({ key: 'a', amount: 214, date: '2026-11-24', time: '09:13', merchant: 'Swiggy', ...p });

test('picking the right account finds the saved entry; the row is not left ticked', () => {
  const saved = indexSaved([savedRow()]);
  const start = markDuplicates(buildReviewItems([scanned({ match: { bankProfileId: null, confidence: 'none', reasonCode: 'none', reason: '' } })]), saved);
  assert.deepStrictEqual([start[0].duplicate, start[0].selected], ['possible', false]);
  const picked = markDuplicates(start.map((i) => ({ ...i, accountId: 'hdfc', accountState: 'confirmed' as const })), saved);
  assert.deepStrictEqual([picked[0].duplicate, picked[0].selected], ['certain', false]);
});

test('a changed amount clears the tag and ticks the row; changing it back marks it again', () => {
  const saved = indexSaved([savedRow()]);
  const start = markDuplicates(buildReviewItems([scanned()]), saved);
  assert.strictEqual(start[0].duplicate, 'certain');
  const edited = markDuplicates(start.map((i) => ({ ...i, amount: '250' })), saved);
  assert.deepStrictEqual([edited[0].duplicate, edited[0].selected], [null, true]);
  const back = markDuplicates(edited.map((i) => ({ ...i, amount: '214' })), saved);
  assert.deepStrictEqual([back[0].duplicate, back[0].selected], ['certain', false]);
});

test('a repeat the user ticks stays ticked and is sent as "add anyway"', () => {
  const saved = indexSaved([savedRow()]);
  const ticked = markDuplicates(markDuplicates(buildReviewItems([scanned()]), saved).map((i) => ({ ...i, selected: true })), saved);
  const payload = buildSavePayload(ticked, true, []);
  assert.strictEqual(payload.rows[0].addAnyway, true);
  // A new row never carries the field (older servers refuse it)
  assert.ok(!('addAnyway' in buildSavePayload(buildReviewItems([scanned()]), true, []).rows[0]));
});

test('an entry only the server knows is still marked, until the row is edited', () => {
  const none = indexSaved([]);
  const start = markDuplicates(buildReviewItems([scanned({ duplicateOf: { id: 'tx9', kind: 'debit' } })]), none);
  assert.strictEqual(start[0].duplicate, 'certain');
  assert.strictEqual(markDuplicates(start.map((i) => ({ ...i, amount: '9' })), none)[0].duplicate, null);
});

const selfPair = (outDup: object | null, inDup: object | null) => {
  const t = (direction: string, other: string) => ({ groupKey: 'g1', kind: 'self', direction, otherAccountId: null, otherRowKey: other, existingOther: null, createOther: false, evidence: [] });
  return [
    row({ key: 'd', amount: 5000, transfer: t('out', 'c'), duplicateOf: outDup }),
    row({ key: 'c', type: 'credit', amount: 5000, match: { bankProfileId: 'sbi', confidence: 'high', reasonCode: 'x', reason: '' }, transfer: t('in', 'd'), duplicateOf: inDup }),
  ];
};

test('a self transfer already saved is marked', () => {
  const [item] = markDuplicates(buildReviewItems(selfPair({ id: 'tx1', kind: 'debit', level: 'certain' }, { id: 'in1', kind: 'credit', level: 'certain' })), indexSaved([]));
  assert.deepStrictEqual([item.kind, item.duplicate, item.selected], ['transfer', 'certain', false]);
});

test('a self transfer with one side saved links that side', () => {
  const [item] = markDuplicates(buildReviewItems(selfPair({ id: 'tx1', kind: 'debit', level: 'certain', bankProfileId: 'hdfc' }, null)), indexSaved([]));
  assert.deepStrictEqual([item.existingDebitId, item.duplicate, item.selected], ['tx1', null, true]);
  assert.strictEqual(buildSavePayload([item], true, []).transfers[0].existingDebitId, 'tx1');
});

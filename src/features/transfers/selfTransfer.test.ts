import assert from 'node:assert';
import { test } from 'node:test';
import { accountLabel, describeOtherSide, OTHER_SIDE_WINDOW_MS, pickOtherSide } from './selfTransfer.ts';

const T = Date.UTC(2026, 10, 25, 4, 44);
const sbi = { id: 'sbi', bankName: 'State Bank of India', accountNumberSuffix: '1190' };

test('finds the other side already saved in that account', () => {
  const list = [
    { id: 'a', amount: 5000, timestamp: T + 60_000, bankProfileId: 'sbi' },
    { id: 'b', amount: 5000, timestamp: T + 3 * 60 * 60_000, bankProfileId: 'sbi' },
  ];
  assert.strictEqual(pickOtherSide(list, { accountId: 'sbi', amount: 5000, timestamp: T })?.id, 'a');
});

test('ignores other accounts, other amounts, linked entries and anything days apart', () => {
  const list = [
    { id: 'x1', amount: 5000, timestamp: T, bankProfileId: 'hdfc' },
    { id: 'x2', amount: 4999, timestamp: T, bankProfileId: 'sbi' },
    { id: 'x3', amount: 5000, timestamp: T, bankProfileId: 'sbi', transferGroupId: 'xfer_old123' },
    { id: 'x4', amount: 5000, timestamp: T + OTHER_SIDE_WINDOW_MS + 1, bankProfileId: 'sbi' },
    { id: 'self', amount: 5000, timestamp: T, bankProfileId: 'sbi' },
  ];
  assert.strictEqual(pickOtherSide(list, { accountId: 'sbi', amount: 5000, timestamp: T, excludeId: 'self' }), null);
});

test('says what will happen on save', () => {
  assert.strictEqual(describeOtherSide({ id: 'a', amount: 1, timestamp: T }, sbi, 'out', 5000), 'Already saved in State Bank of India ••1190. Both sides will be connected.');
  assert.strictEqual(describeOtherSide(null, sbi, 'out', 5000), '₹5,000 will be added to State Bank of India ••1190 as money in.');
  assert.strictEqual(describeOtherSide(null, { id: 'cash_u', bankName: 'Cash', accountType: 'Cash' }, 'in', 200), '₹200 will be taken from Cash as money out.');
});

test('short account names', () => {
  assert.strictEqual(accountLabel({ id: 'h', bankName: 'HDFC Bank', accountNumberSuffix: '4821' }), 'HDFC ••4821');
  assert.strictEqual(accountLabel({ id: 'cash_u1', bankName: 'Cash' }), 'Cash');
});

test('route chip names: short bank name and last 4 digits', async () => {
  const { chipLabel, shortBankName } = await import('./selfTransfer.ts');
  assert.strictEqual(chipLabel({ id: 's', bankName: 'State Bank of India', accountNumberSuffix: '4020' }), 'SBI •• 4020');
  assert.strictEqual(chipLabel({ id: 'b', bankName: 'Bank of Baroda', accountNumberSuffix: '6002' }), 'BoB •• 6002');
  assert.strictEqual(shortBankName('Federal Bank'), 'Federal');
  assert.strictEqual(shortBankName('Cash'), 'Cash');
  assert.strictEqual(chipLabel(null), '');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAlertLink, isAlertLink, findAlertTransaction } from './alertLink.ts';

test('reads the transaction link the native alert sends', () => {
  assert.deepEqual(parseAlertLink('regentmoney://alert/transaction?id=tx_sms_ab12cd&ledger=transactions'), {
    kind: 'transaction',
    id: 'tx_sms_ab12cd',
    ledger: 'transactions',
  });
  assert.deepEqual(parseAlertLink('regentmoney://alert/transaction?id=income_notif_x%2Fy&ledger=income'), {
    kind: 'transaction',
    id: 'income_notif_x/y',
    ledger: 'income',
  });
});

test('no id (older server) or the list link opens the transactions list', () => {
  assert.deepEqual(parseAlertLink('regentmoney://alert/transactions'), { kind: 'list' });
  assert.deepEqual(parseAlertLink('regentmoney://alert/transaction?ledger=income'), { kind: 'list' });
});

test('other links are not alert links', () => {
  assert.equal(isAlertLink('regentmoney://login'), false);
  assert.equal(isAlertLink('https://api.regentmoney.com/alert/transaction?id=1'), false);
  assert.equal(isAlertLink(null), false);
  assert.equal(parseAlertLink('regentmoney://signup'), null);
});

test('finds the row in its ledger, shaped for the detail screen', () => {
  const transactions = [{ id: 't1', amount: 50, merchant: 'Swiggy' }];
  const income = [{ id: 'i1', amount: 900, source: 'Kotak', bank_profile_id: 'b1' }];
  assert.deepEqual(findAlertTransaction({ id: 't1', ledger: 'transactions' }, transactions, income), {
    id: 't1',
    amount: 50,
    merchant: 'Swiggy',
    type: 'debit',
    bankProfileId: null,
  });
  const credit = findAlertTransaction({ id: 'i1', ledger: 'income' }, transactions, income);
  assert.equal(credit?.type, 'credit');
  assert.equal(credit?.merchant, 'Kotak');
  assert.equal(credit?.bankProfileId, 'b1');
});

test('falls back to the other ledger, skips deleted rows, null when missing', () => {
  const income = [{ id: 'x', amount: 1, source: 'A' }];
  assert.equal(findAlertTransaction({ id: 'x', ledger: 'transactions' }, [], income)?.type, 'credit');
  assert.equal(findAlertTransaction({ id: 'd', ledger: 'transactions' }, [{ id: 'd', isDeleted: true }], []), null);
  assert.equal(findAlertTransaction({ id: 'nope', ledger: 'income' }, undefined, null), null);
});

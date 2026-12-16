import test from 'node:test';
import assert from 'node:assert/strict';
import { transactionSource } from './transactionSource.ts';

test('what the server recorded wins over the row id', () => {
  assert.deepEqual(transactionSource({ id: 'tx_notif_1', detectedFrom: 'app:com.phonepe.app' }), { kind: 'app', app: 'com.phonepe.app' });
  assert.deepEqual(transactionSource({ id: 'tx_mail_1', detectedFrom: 'email:outlook' }), { kind: 'email', mailbox: 'outlook' });
  assert.deepEqual(transactionSource({ id: 'tx_manual_1', detectedFrom: 'voice' }), { kind: 'voice' });
  assert.deepEqual(transactionSource({ id: 'tx_ocr_1', detectedFrom: 'image' }), { kind: 'image' });
});

test('an app payment stays an app payment after its SMS arrives', () => {
  const row = { id: 'tx_notif_1', detectedFrom: 'app:com.phonepe.app', smsId: 'sms_1', contentId: 'sms_1' };
  assert.equal(transactionSource(row)?.kind, 'app');
  assert.equal(transactionSource({ ...row, detectedFrom: null })?.kind, 'app');
});

test('older rows are told from their id', () => {
  const kinds = ['tx_notif_1', 'income_notif_1', 'tx_mail_1', 'income_sms_1', 'tx_manual_1', 'inc_manual_1', 'income_ocr_1'].map((id) => transactionSource({ id })?.kind);
  assert.deepEqual(kinds, ['app', 'app', 'email', 'sms', 'manual', 'manual', 'statement']);
});

test('an SMS saved through the statement import is still an SMS', () => {
  assert.equal(transactionSource({ id: 'tx_ocr_1', smsId: 'sms_1' })?.kind, 'sms');
  assert.equal(transactionSource({ id: 'tx_ocr_1', smsId: 'ocr_extracted' })?.kind, 'statement');
});

test('says nothing when it does not know', () => {
  assert.equal(transactionSource({ id: 'tx_confirmed_1', smsId: 'user_confirmed_1' }), null);
  assert.equal(transactionSource({ id: 'x', detectedFrom: 'fax' }), null);
  assert.equal(transactionSource(undefined), null);
});

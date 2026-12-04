import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDoubtedRows, amountInText, contentIdOf } from './recheckModel.ts';
import { parseSMS } from '../../services/smsParser.ts';

const SLICE = {
  sender: 'AX-SLICEIT-S',
  body: 'Repayment of Rs.270.4 received for the slice credit card. The amount has been credited to your card account - slice',
  date: 1_764_750_000_000,
};
const SALARY = {
  sender: 'BP-ICICIT',
  body: 'ICICI Bank Acct XX111 credited with Rs 15,000.00 on 30-Nov-25; SALARY. Avl Bal Rs 1,20,000.00',
  date: 1_764_500_000_000,
};
const row = (over: any) => ({ id: 'income_sms_a', amount: 270.4, timestamp: SLICE.date, category: 'money_received', ...over });

test('amounts are found however the bank writes them', () => {
  assert.equal(amountInText('Rs.1,500.00 credited', 1500), true);
  assert.equal(amountInText('INR 270.40 received', 270.4), true);
  assert.equal(amountInText('Rs 270 received', 270.4), false);
});

test('a card repayment saved as money in is flagged; real income is not', () => {
  // Sanity: the current parser ignores the slice repayment and trusts the salary credit
  assert.equal(parseSMS(SLICE.sender, SLICE.body), null);
  assert.ok((parseSMS(SALARY.sender, SALARY.body)?.confidence ?? 0) >= 0.7);

  const doubts = findDoubtedRows(
    [row({}), row({ id: 'income_sms_b', amount: 15000, timestamp: SALARY.date })],
    [SLICE, SALARY],
  );
  assert.deepEqual(doubts.map((d) => [d.rowId, d.reason]), [['income_sms_a', 'ignored']]);
  assert.match(doubts[0].templateKey, /^tpl_[0-9a-f]{8}$/);
});

test('matched by SMS identity even when the time differs', () => {
  const doubts = findDoubtedRows([row({ timestamp: 1, contentId: contentIdOf(SLICE.body) })], [SLICE]);
  assert.equal(doubts.length, 1);
});

test('answered, flagged, deleted, manual and already-excluded rows are left alone', () => {
  const rows = [
    row({ id: 'income_sms_1', status: 'cleared' }),
    row({ id: 'income_sms_2', status: 'needs_review' }),
    row({ id: 'income_sms_3', isDeleted: true }),
    row({ id: 'inc_manual_4' }),
    row({ id: 'income_notif_5' }),
    row({ id: 'income_sms_6', category: 'self_transfer' }),
    row({ id: 'income_sms_7', timestamp: SLICE.date + 60_000 }), // no message at that time
  ];
  assert.deepEqual(findDoubtedRows(rows, [SLICE]), []);
});

test('a spend whose SMS is no longer read as money out is flagged; real spends are not', () => {
  const COLLECT = {
    sender: 'VM-HDFCBK',
    body: 'rohit@okaxis has requested money of Rs 500.00 from you on HDFC Bank UPI. Pay only if you know the requester.',
    date: 1_764_700_000_000,
  };
  const SPEND = {
    sender: 'AX-KOTAKB',
    body: 'Sent Rs.250.00 from Kotak Bank AC X1234 to merchant.pay@ybl on 02-12-25.UPI Ref 533612345678.',
    date: 1_764_600_000_000,
  };
  assert.equal(parseSMS(COLLECT.sender, COLLECT.body), null);
  assert.equal(parseSMS(SPEND.sender, SPEND.body)?.type, 'debit');

  const doubts = findDoubtedRows(
    [
      { id: 'tx_sms_collect', amount: 500, timestamp: COLLECT.date, category: 'miscellaneous', status: 'cleared' },
      { id: 'tx_sms_spend', amount: 250, timestamp: SPEND.date, category: 'shopping', status: 'cleared' },
      { id: 'tx_sms_review', amount: 500, timestamp: COLLECT.date, status: 'pending_review' },
      { id: 'tx_manual_x', amount: 500, timestamp: COLLECT.date, status: 'cleared' },
    ],
    [COLLECT, SPEND],
  );
  assert.deepEqual(doubts.map((d) => [d.rowId, d.ledger, d.reason]), [['tx_sms_collect', 'transaction', 'ignored']]);
});

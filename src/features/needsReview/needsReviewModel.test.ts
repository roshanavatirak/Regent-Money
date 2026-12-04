import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsReviewRows, heldTotal, reviewHint, categoryForMoneyIn, isNeedsReview } from './needsReviewModel.ts';

const row = (over: any = {}) => ({ id: 'a', amount: 100, timestamp: 1, status: 'needs_review', ...over });

test('only live needs_review rows, newest first', () => {
  const rows = needsReviewRows([
    row({ id: 'old', timestamp: 1 }),
    row({ id: 'new', timestamp: 5 }),
    row({ id: 'gone', isDeleted: true }),
    row({ id: 'ok', status: undefined }),
    row({ id: 'cleared', status: 'cleared' }),
  ]);
  assert.deepEqual(rows.map((r) => r.id), ['new', 'old']);
  assert.equal(isNeedsReview(null), false);
});

test('held total adds amounts, to the paisa', () => {
  assert.equal(heldTotal([row({ amount: 270.4 }), row({ amount: '1240' }), row({ amount: 0.2 })]), 1510.6);
  assert.equal(heldTotal([]), 0);
});

test('hint follows the guessed tag', () => {
  assert.equal(reviewHint({ category: 'emi_loans' }).tag, 'Loan?');
  assert.equal(reviewHint({ category: 'self_transfer' }).tag, 'Your own money?');
  assert.equal(reviewHint({ category: 'money_received' }).tag, 'Not sure');
});

test('a money-in answer saves an income category', () => {
  assert.equal(categoryForMoneyIn({ category: 'self_transfer' }), 'money_received');
  assert.equal(categoryForMoneyIn({ category: 'cashback' }), 'cashback');
  assert.equal(categoryForMoneyIn({ category: 'cashback' }, 'salary'), 'salary');
});

test('credits and spends are listed together, each worded its own way', async () => {
  const { reviewRowsFrom, answerWords, reviewHint } = await import('./needsReviewModel.ts');
  const rows = reviewRowsFrom(
    [row({ id: 'in', timestamp: 1 })],
    [row({ id: 'out', timestamp: 2, status: 'needs_review_counted', type: 'debit' }), row({ id: 'ok', status: 'cleared' })],
  );
  assert.deepEqual(rows.map((r) => [r.id, r.type]), [['out', 'debit'], ['in', 'credit']]);
  assert.equal(answerWords(rows[0]).no, 'Not money out');
  assert.equal(answerWords(rows[1]).yes, 'Money in');
  assert.equal(reviewHint(rows[0]).tag, 'Re-checked');
});

test('a remembered answer also settles rows waiting with the same template and ledger', async () => {
  const { sameTemplateAnswers } = await import('./needsReviewModel.ts');
  const given = [{ row: row({ id: 'g', type: 'credit', templateKey: 'tpl_1' }), answer: 'not_money_in' as const, remember: true }];
  const waiting = [
    row({ id: 'g', type: 'credit', templateKey: 'tpl_1' }),
    row({ id: 'same', type: 'credit', templateKey: 'tpl_1' }),
    row({ id: 'spend', type: 'debit', templateKey: 'tpl_1', status: 'needs_review_counted' }),
    row({ id: 'other', type: 'credit', templateKey: 'tpl_2' }),
    row({ id: 'done', type: 'credit', templateKey: 'tpl_1', status: 'cleared' }),
  ];
  assert.deepEqual(sameTemplateAnswers(given, waiting).map((f) => [f.row.id, f.answer]), [['same', 'not_money_in']]);
  // Without the box ticked nothing else is answered
  assert.deepEqual(sameTemplateAnswers([{ ...given[0], remember: false }], waiting), []);
});

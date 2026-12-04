// Saves the user's answer for a row waiting for review (see needsReviewModel.ts).
//  - Yes (money in / money out): the row is cleared and counts from now on. A credit gets an
//    income category; a spend keeps its own.
//  - No: the row is deleted. The server settles the balance: a credit it held back was never
//    added, and an older row it had counted comes off like any delete.

import { useAuthStore, useIncomeStore, useTransactionStore } from '../../store';
import { outbox } from '../../db/outbox';
import { syncService } from '../../services/syncService';
import { categoryForMoneyIn, isSpend, reviewRowsFrom, sameTemplateAnswers, type ReviewAnswer, type ReviewableRow } from './needsReviewModel';

const opKey = (kind: string) => `op_review_${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export function answerReview(
  row: ReviewableRow,
  answer: ReviewAnswer,
  pickedCategory?: string | null,
  /** Apply the same answer to every future SMS of this template (a server-side rule). */
  remember = false,
): void {
  const user = useAuthStore.getState().user;
  if (!user) throw new Error('Sign in again to save this.');
  const now = Date.now();
  const spend = isSpend(row);
  const entity = spend ? 'transaction' : 'income';
  const rule = remember && row.templateKey ? { rememberTemplate: true } : {};

  if (answer === 'money_in') {
    const category = spend ? undefined : categoryForMoneyIn(row, pickedCategory);
    outbox.enqueue({
      idemKey: opKey('yes'),
      userId: user.id,
      entity,
      op: 'upsert',
      entityId: row.id,
      payload: { status: 'cleared', ...(category ? { category } : {}), ...rule, updatedAt: now },
    });
    if (spend) useTransactionStore.getState().updateTransactionState(row.id, { status: 'cleared', updatedAt: now });
    else useIncomeStore.getState().updateIncomeRecordState(row.id, { status: 'cleared', category, updatedAt: now });
  } else {
    outbox.enqueue({
      idemKey: opKey('no'),
      userId: user.id,
      entity,
      op: 'delete',
      entityId: row.id,
      payload: { ...rule, updatedAt: now },
    });
    if (spend) useTransactionStore.getState().removeTransactionState(row.id);
    else useIncomeStore.getState().removeIncomeRecordState(row.id);
  }
}

/**
 * Answers several rows, then sends them in one go. A remembered answer also settles the other
 * rows still waiting with the same SMS template, so the user isn't asked the same thing twice.
 */
export function answerReviews(
  answers: Array<{ row: ReviewableRow; answer: ReviewAnswer; category?: string | null; remember?: boolean }>,
): void {
  for (const a of answers) answerReview(a.row, a.answer, a.category, a.remember);
  const followUps = sameTemplateAnswers(
    answers,
    reviewRowsFrom(useIncomeStore.getState().incomeRecords as any[], useTransactionStore.getState().transactions as any[]),
  );
  for (const f of followUps) answerReview(f.row, f.answer);
  syncService.flushOutbox().catch(() => {});
}

// Runs the re-check of older SMS income and spends once per RECHECK_VERSION (Android only):
// reads the last 120 days of the inbox and asks the current parser about each saved SMS row.
// Doubted rows whose answer is clear (a saved answer for the template, or a message that isn't
// a payment at all) are removed on their own and listed with an Undo; the rest are flagged for
// the user. Rows already waiting whose template has a saved answer get that answer.

import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { useAuthStore, useIncomeStore, useTransactionStore } from '../../store';
import { outbox } from '../../db/outbox';
import { mmkvStorage } from '../../db/mmkv';
import { syncService } from '../../services/syncService';
import { readInbox } from '../../services/smsCatchupService';
import { findDoubtedRows, RECHECK_VERSION, type InboxMessage } from './recheckModel';
import { answersFromRules, planRecheck, type AutoFix } from './autoFixModel';
import { savedAnswerMap } from './savedAnswers';
import { useAutoFixStore } from './autoFixStore';
import { answerReview } from './answerReview';
import { reviewRowsFrom } from './needsReviewModel';

const DONE_KEY = 'sms_recheck_version';
const LOOKBACK_MS = 120 * 24 * 60 * 60 * 1000;
let running = false;

/** Number of rows fixed or flagged; 0 when there was nothing to do or the inbox can't be read. */
export async function recheckOldRows(): Promise<number> {
  if (Platform.OS !== 'android' || running) return 0;
  if ((mmkvStorage.getNumber(DONE_KEY) ?? 0) >= RECHECK_VERSION) return 0;
  const user = useAuthStore.getState().user;
  if (!user || user.role === 'admin' || user.role === 'superadmin') return 0;
  const Sms = NativeModules.Sms;
  if (!Sms || typeof Sms.list !== 'function') return 0;
  const income = useIncomeStore.getState().incomeRecords || [];
  const spends = useTransactionStore.getState().transactions || [];
  // Nothing loaded yet (e.g. first sign-in): try again on a later start
  if (income.length === 0 && spends.length === 0) return 0;
  try {
    if (!(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS))) return 0;
  } catch {
    return 0;
  }

  running = true;
  try {
    const raw = await readInbox(Sms, Date.now() - LOOKBACK_MS, 2500);
    const messages: InboxMessage[] = raw
      .filter((m: any) => m && m.body)
      .map((m: any) => ({ sender: String(m.address || ''), body: String(m.body), date: Number(m.date) || 0 }));
    const doubts = findDoubtedRows([...(income as any[]), ...(spends as any[])], messages);
    const rules = await savedAnswerMap();
    const rowsById = new Map<string, any>();
    for (const r of income as any[]) rowsById.set(r.id, r);
    for (const r of spends as any[]) rowsById.set(r.id, r);
    const plan = planRecheck(doubts, rowsById, rules);

    const now = Date.now();
    // Clear answers: remove the row (the server takes it off the balance) and keep it for Undo
    const fixed: AutoFix[] = [];
    for (const { doubt: d, reason } of plan.remove) {
      const row = rowsById.get(d.rowId);
      if (!row) continue;
      outbox.enqueue({
        idemKey: `op_autofix_${now}_${Math.random().toString(36).slice(2, 9)}`,
        userId: user.id,
        entity: d.ledger,
        op: 'delete',
        entityId: d.rowId,
        payload: { updatedAt: now },
      });
      if (d.ledger === 'income') useIncomeStore.getState().removeIncomeRecordState(d.rowId);
      else useTransactionStore.getState().removeTransactionState(d.rowId);
      fixed.push({ rowId: d.rowId, ledger: d.ledger, reason, fixedAt: now, seen: false, row: { ...row, templateKey: d.templateKey } });
    }
    if (fixed.length) useAutoFixStore.getState().record(fixed);

    // Rows already waiting (from an earlier run or held by the server) with a saved answer
    const waiting = reviewRowsFrom(useIncomeStore.getState().incomeRecords as any[], useTransactionStore.getState().transactions as any[]);
    const byId = new Map(waiting.map((r: any) => [r.id, r]));
    const settled = answersFromRules(waiting as any[], rules);
    for (const s of settled) {
      const row = byId.get(s.rowId);
      if (row) answerReview(row as any, s.answer);
    }

    for (const d of plan.ask) {
      const isIncome = d.ledger === 'income';
      outbox.enqueue({
        idemKey: `op_recheck_${now}_${Math.random().toString(36).slice(2, 9)}`,
        userId: user.id,
        entity: d.ledger,
        op: 'upsert',
        entityId: d.rowId,
        // The template key lets a later answer be remembered for its template
        payload: { status: 'needs_review_counted', ...(d.templateKey ? { templateKey: d.templateKey } : {}), updatedAt: now },
      });
      if (isIncome) {
        useIncomeStore.getState().updateIncomeRecordState(d.rowId, {
          status: 'needs_review_counted',
          templateKey: d.templateKey,
          updatedAt: now,
        });
      } else {
        useTransactionStore.getState().updateTransactionState(d.rowId, {
          status: 'needs_review_counted',
          templateKey: d.templateKey,
          updatedAt: now,
        });
      }
    }
    const total = fixed.length + settled.length + plan.ask.length;
    if (total) syncService.flushOutbox().catch(() => {});
    mmkvStorage.setNumber(DONE_KEY, RECHECK_VERSION);
    return total;
  } catch (e: any) {
    console.warn('[Recheck] Could not re-check older SMS:', e?.message || e);
    return 0;
  } finally {
    running = false;
  }
}

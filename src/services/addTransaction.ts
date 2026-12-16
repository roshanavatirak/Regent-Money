// src/services/addTransaction.ts
//
// Saves one new transaction to an account, the same way the "Add expense" screen does:
// through the offline outbox when it is on, otherwise straight to the server.
// Used by voice entry.

import { format } from 'date-fns';
import { useBankStore, useTransactionStore, useIncomeStore, usePeerStore, useAuthStore, useGoalsStore } from '../store';
import { goalService } from './goalService';
import { linkedEntryFor, newGoalEntryId, type PaymentGoalLink } from '../features/goals/goalLink';
import { authService } from './authService';
import { syncService } from './syncService';
import { outbox, isOutboxEnabled } from '../db/outbox';
import { getBackendUrl } from '../config/api';
import { getCategory } from '../constants/categories';

export interface NewTransactionInput {
  bankProfileId: string;
  type: 'credit' | 'debit';
  amount: number;
  category: string;
  /** Merchant or person. Falls back to the category name. */
  note?: string;
  timestamp: number;
  /** Tagged into a goal kept in this account (docs/plans/payment-to-goal.md). */
  goal?: PaymentGoalLink | null;
  /** Said out loud rather than typed: shown as the source on the transaction's page. */
  detectedFrom?: 'voice';
}

export interface NewTransactionResult {
  id: string;
  updatedBalance: number;
}

import { countTypedPayment } from '../features/tour/useHomeTour';

const randomPart = () => Math.random().toString(36).substring(2, 9);

export async function addTransaction(input: NewTransactionInput): Promise<NewTransactionResult> {
  const { bankProfileId, type, category, timestamp, detectedFrom } = input;
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!(amount > 0)) throw new Error('Enter an amount above ₹0.');

  const token = authService.getAccessToken();
  if (!token) throw new Error('Sign in again to add transactions.');

  const bank = useBankStore.getState().bankProfiles.find((b) => b.id === bankProfileId);
  if (!bank) throw new Error('Choose an account for this transaction.');

  const currentBal = Number(bank.currentBalance) || 0;
  const newBal = Math.round((type === 'credit' ? currentBal + amount : currentBal - amount) * 100) / 100;
  const isPeer = category.startsWith('peer_');
  const note = (input.note || '').trim();
  const label = note || (isPeer ? 'Friend' : getCategory(category).label);
  const dateStr = format(new Date(timestamp), 'yyyy-MM-dd');

  if (isOutboxEnabled()) {
    const user = useAuthStore.getState().user;
    if (!user) throw new Error('Sign in again to add transactions.');

    const entityId = `${type === 'credit' ? 'inc_manual_' : 'tx_manual_'}${Date.now()}_${randomPart()}`;
    const goal = input.goal ? { ...input.goal, entryId: newGoalEntryId(), kind: (type === 'credit' ? 'income' : 'transaction') as 'income' | 'transaction', at: dateStr, note: label } : null;

    // 1. Persistent outbox first, so the entry survives being offline or the app closing
    outbox.enqueue({
      idemKey: `op_${Date.now()}_${randomPart()}`,
      userId: user.id,
      entity: type === 'credit' ? 'income' : 'transaction',
      op: 'upsert',
      entityId,
      payload: {
        amount,
        category,
        [type === 'credit' ? 'source' : 'merchant']: label,
        timestamp,
        bankProfileId,
        status: 'cleared',
        ...(detectedFrom ? { detectedFrom } : {}),
        ...(goal
          ? { goalLink: { goalId: goal.goalId, amount: goal.amount, type: goal.direction === 'take' ? 'withdraw' : 'save', entryId: goal.entryId, at: goal.at, note: goal.note } }
          : {}),
        updatedAt: Date.now(),
      },
    });
    if (goal) useGoalsStore.getState().linkPayment(entityId, goal);

    // 2. Show it straight away; the server applies the same change when the outbox reaches it
    useBankStore.getState().updateBankBalance(bankProfileId, newBal);
    const record: any = {
      id: entityId,
      amount,
      category,
      merchant: label,
      source: label,
      timestamp,
      bankProfileId,
      type,
      status: 'cleared',
      detectedFrom,
      updatedAt: Date.now(),
    };
    if (type === 'credit') {
      if (!isPeer) useIncomeStore.getState().addIncomeRecordState(record);
    } else {
      useTransactionStore.getState().addTransactionState(record);
    }
    usePeerStore.getState().syncWithTransactionTag(entityId, category, amount, dateStr, label);

    // 3. Send in the background (retries by itself when offline)
    syncService.flushOutbox().catch(() => {});
    // Typed payments count toward offering SMS (see features/tour/useHomeTour)
    if (type === 'debit') countTypedPayment();
    return { id: entityId, updatedBalance: newBal };
  }

  const response = await fetch(`${getBackendUrl()}/sync/manual-transaction${detectedFrom ? `?from=${detectedFrom}` : ''}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bankProfileId, type, amount, category, note: note || undefined, timestamp }),
  });
  if (!response.ok) {
    const errJson = await response.json().catch(() => ({}));
    throw new Error(errJson.message || `Could not save this transaction (error ${response.status}).`);
  }

  const result = await response.json();
  if (!result.record) throw new Error('Could not save this transaction. Try again.');
  const updatedBalance = result.updatedBalance !== undefined ? result.updatedBalance : newBal;
  useBankStore.getState().updateBankBalance(bankProfileId, updatedBalance);

  const recordTs = result.record.timestamp ? Number(result.record.timestamp) : timestamp;
  if (type === 'credit') {
    if (!isPeer) {
      useIncomeStore.getState().addIncomeRecordState({
        id: result.record.id,
        amount,
        category,
        merchant: label,
        source: label,
        timestamp: recordTs,
        bankProfileId,
        detectedFrom,
        updatedAt: Date.now(),
        type: 'credit',
      } as any);
    }
  } else {
    useTransactionStore.getState().addTransactionState({
      id: result.record.id,
      amount,
      category,
      merchant: label,
      timestamp: recordTs,
      bankProfileId,
      type: 'debit',
      status: 'confirmed',
      detectedFrom,
    } as any);
  }
  usePeerStore.getState().syncWithTransactionTag(
    result.record.id,
    category,
    amount,
    format(new Date(recordTs), 'yyyy-MM-dd'),
    note || (isPeer ? 'Friend' : undefined),
  );
  if (input.goal) {
    goalService
      .linkPayment(result.record.id, type === 'credit' ? 'income' : 'transaction', { ...input.goal, at: format(new Date(recordTs), 'yyyy-MM-dd'), note: label })
      .catch(() => {});
  }
  // Typed payments count toward offering SMS (see features/tour/useHomeTour)
  if (type === 'debit') countTypedPayment();
  return { id: result.record.id, updatedBalance };
}

/**
 * Deletes one transaction, the same way the transaction detail screen does: income comes off
 * the account's balance, a spend goes back to it.
 */
export async function deleteTransaction(input: { id: string; type: 'credit' | 'debit'; bankProfileId?: string; amount: number }): Promise<void> {
  const { id, type, bankProfileId } = input;
  const isCredit = type === 'credit';
  const amt = Math.abs(Number(input.amount) || 0);

  if (isOutboxEnabled()) {
    const user = useAuthStore.getState().user;
    if (user) {
      outbox.enqueue({
        idemKey: `op_del_${Date.now()}_${randomPart()}`,
        userId: user.id,
        entity: isCredit ? 'income' : 'transaction',
        op: 'delete',
        entityId: id,
        payload: { updatedAt: Date.now() },
      });
      syncService.flushOutbox().catch(() => {});
    }
    if (bankProfileId) {
      const acct = useBankStore.getState().bankProfiles.find((b) => b.id === bankProfileId);
      if (acct) {
        const cur = Number(acct.currentBalance) || 0;
        useBankStore.getState().updateBankBalance(bankProfileId, Math.round((isCredit ? cur - amt : cur + amt) * 100) / 100);
      }
    }
    if (isCredit) useIncomeStore.getState().removeIncomeRecordState(id);
    else useTransactionStore.getState().removeTransactionState(id);
    dropGoalEntry(id);
    return;
  }

  const token = authService.getAccessToken();
  if (!token) throw new Error('Sign in again to delete transactions.');
  const response = await fetch(`${getBackendUrl()}/sync/transaction-entry/${id}?type=${type}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.message || 'Could not delete this transaction. Try again.');
  }
  const res = await response.json();
  if (bankProfileId && res.updatedBalance !== undefined) useBankStore.getState().updateBankBalance(bankProfileId, res.updatedBalance);
  if (isCredit) useIncomeStore.getState().removeIncomeRecordState(id);
  else useTransactionStore.getState().removeTransactionState(id);
  dropGoalEntry(id);
}

/** A deleted payment leaves the goal it was tagged into (the server does the same). */
function dropGoalEntry(id: string) {
  if (linkedEntryFor(useGoalsStore.getState().goals, id)) useGoalsStore.getState().linkPayment(id, null);
}

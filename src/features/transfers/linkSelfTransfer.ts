// Store + outbox side of connecting a self transfer (the rules are in selfTransfer.ts).

import { useBankStore, useIncomeStore, useTransactionStore } from '../../store';
import { outbox } from '../../db/outbox';
import {
  accountLabel,
  describeOtherSide,
  pickOtherSide,
  type TransferAccount,
  type TransferCandidate,
} from './selfTransfer';

const idem = () => `op_xfer_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

/**
 * Where the other side lives: money OUT of the tagged account arrives as income in the other
 * account; money IN came out of the other account as a transaction.
 */
const otherSideList = (direction: 'out' | 'in'): TransferCandidate[] =>
  direction === 'out'
    ? (useIncomeStore.getState().incomeRecords as TransferCandidate[])
    : (useTransactionStore.getState().transactions as TransferCandidate[]);

export function findOtherSide(direction: 'out' | 'in', target: { accountId: string; amount: number; timestamp: number; excludeId?: string }) {
  return pickOtherSide(otherSideList(direction), target);
}

/** The line the tag sheet shows for a picked account. */
export function previewOtherSide(direction: 'out' | 'in', other: TransferAccount, amount: number, timestamp: number, excludeId?: string) {
  const match = findOtherSide(direction, { accountId: other.id, amount, timestamp, excludeId });
  return describeOtherSide(match, other, direction, amount);
}

/**
 * Links or adds the other side of a self transfer, through the outbox. Call it after queueing
 * the tagged entry itself with the same `groupId`. Returns what it did.
 */
export function connectOtherSide(args: {
  userId: string;
  groupId: string;
  /** 'out' = the tagged entry is money leaving `own`; 'in' = money arriving in `own`. */
  direction: 'out' | 'in';
  sourceId: string;
  amount: number;
  timestamp: number;
  own: TransferAccount | null;
  other: TransferAccount;
}): 'linked' | 'added' {
  const { userId, groupId, direction, sourceId, amount, timestamp, own, other } = args;
  const match = findOtherSide(direction, { accountId: other.id, amount, timestamp, excludeId: sourceId });
  const entity = direction === 'out' ? 'income' : 'transaction';
  const now = Date.now();

  if (match) {
    outbox.enqueue({
      idemKey: idem(),
      userId,
      entity,
      op: 'upsert',
      entityId: match.id,
      payload: { category: 'self_transfer', transferGroupId: groupId, updatedAt: now },
    });
    if (entity === 'income') useIncomeStore.getState().updateIncomeRecordState(match.id, { category: 'self_transfer', transferGroupId: groupId });
    else useTransactionStore.getState().updateTransactionState(match.id, { category: 'self_transfer', transferGroupId: groupId });
    return 'linked';
  }

  const label = direction === 'out' ? `From ${own ? accountLabel(own) : 'your account'}` : `To ${own ? accountLabel(own) : 'your account'}`;
  const entityId = `${entity === 'income' ? 'inc_manual_' : 'tx_manual_'}${now}_${Math.random().toString(36).slice(2, 9)}`;
  outbox.enqueue({
    idemKey: idem(),
    userId,
    entity,
    op: 'upsert',
    entityId,
    payload: {
      amount,
      category: 'self_transfer',
      [entity === 'income' ? 'source' : 'merchant']: label,
      timestamp,
      bankProfileId: other.id,
      ...(entity === 'transaction' ? { status: 'cleared' } : {}),
      transferGroupId: groupId,
      updatedAt: now,
    },
  });

  // Same optimistic update the manual screen does: the server applies the same change
  const bank = useBankStore.getState().bankProfiles.find((b) => b.id === other.id);
  if (bank) useBankStore.getState().updateBankBalance(other.id, (Number(bank.currentBalance) || 0) + (entity === 'income' ? amount : -amount));
  const record: any = {
    id: entityId,
    amount,
    category: 'self_transfer',
    merchant: label,
    source: label,
    timestamp,
    bankProfileId: other.id,
    type: entity === 'income' ? 'credit' : 'debit',
    status: 'cleared',
    transferGroupId: groupId,
    updatedAt: now,
  };
  if (entity === 'income') useIncomeStore.getState().addIncomeRecordState(record);
  else useTransactionStore.getState().addTransactionState(record);
  return 'added';
}

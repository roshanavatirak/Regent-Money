// Store + outbox side of self transfers (the display rules are in selfTransfer.ts).
//
// The server links the two sides (backend/src/sync/transfers): when the user picks the other
// account, the phone sends that choice with the edit (payload.transferAccountId) and the server
// links the entry already saved there or adds that side. The phone only previews what will
// happen. Cash is the exception: a transfer to or from the cash wallet is still paired here.

import { useBankStore, useIncomeStore, useTransactionStore } from '../../store';
import { outbox } from '../../db/outbox';
import {
  accountLabel,
  describeOtherSide,
  isCashAccount,
  newTransferGroupId,
  pickOtherSide,
  type TransferAccount,
  type TransferCandidate,
} from './selfTransfer';

const idem = () => `op_xfer_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

type Ledger = 'transaction' | 'income';

/**
 * Where the other side lives: money OUT of the tagged account arrives as income in the other
 * account; money IN came out of the other account as a transaction.
 */
const otherSideList = (direction: 'out' | 'in'): TransferCandidate[] =>
  direction === 'out'
    ? (useIncomeStore.getState().incomeRecords as TransferCandidate[])
    : (useTransactionStore.getState().transactions as TransferCandidate[]);

/** The line the tag sheet shows for a picked account (a preview: the server decides on save). */
export function previewOtherSide(direction: 'out' | 'in', other: TransferAccount, amount: number, timestamp: number, excludeId?: string) {
  const match = pickOtherSide(otherSideList(direction), { accountId: other.id, amount, timestamp, excludeId });
  return describeOtherSide(match, other, direction, amount);
}

/** The saved other side of a linked transfer, from this phone's copy. */
export function linkedOtherSide(row: { id: string; type?: string; transferGroupId?: string }): any | null {
  if (!row?.transferGroupId) return null;
  const pool: any[] =
    row.type === 'credit' ? useTransactionStore.getState().transactions : useIncomeStore.getState().incomeRecords;
  return pool.find((r) => r.transferGroupId === row.transferGroupId && r.id !== row.id && !r.isDeleted) ?? null;
}

/** The other account of a self transfer: the server's counter account, else the linked side's. */
export function otherAccountId(row: { id: string; type?: string; transferGroupId?: string; counterAccountId?: string }): string | null {
  if (row?.counterAccountId) return row.counterAccountId;
  return linkedOtherSide(row)?.bankProfileId ?? null;
}

/**
 * Fields to add to an entry's outbox upsert when Self transfer is saved with an account
 * picked: the server links or adds the other side there. Cash: paired on the phone instead
 * (see pairWithCash), so this returns the group to send.
 */
export function transferChoice(args: { pickedAccountId: string | null; ownAccountId: string | null; currentOtherId: string | null }):
  | { kind: 'none' }
  | { kind: 'server'; payload: { transferAccountId: string } }
  | { kind: 'cash'; other: TransferAccount; groupId: string } {
  const { pickedAccountId, ownAccountId, currentOtherId } = args;
  if (!pickedAccountId || pickedAccountId === ownAccountId || pickedAccountId === currentOtherId) return { kind: 'none' };
  const other = useBankStore.getState().bankProfiles.find((b) => b.id === pickedAccountId);
  if (!other) return { kind: 'none' };
  if (isCashAccount(other)) return { kind: 'cash', other, groupId: newTransferGroupId() };
  return { kind: 'server', payload: { transferAccountId: other.id } };
}

/** After the entry was queued: shows the picked account at once (the server fills in the rest). */
export function markPickedAccount(ledger: Ledger, id: string, accountId: string) {
  if (ledger === 'income') useIncomeStore.getState().updateIncomeRecordState(id, { counterAccountId: accountId });
  else useTransactionStore.getState().updateTransactionState(id, { counterAccountId: accountId });
}

/**
 * "Link account" from a list row: the entry becomes a Self transfer with that account as its
 * other side. Queued, so it works offline.
 */
export function linkToAccount(args: { userId: string; ledger: Ledger; id: string; accountId: string }) {
  const { userId, ledger, id, accountId } = args;
  outbox.enqueue({
    idemKey: idem(),
    userId,
    entity: ledger,
    op: 'upsert',
    entityId: id,
    payload: { category: 'self_transfer', transferAccountId: accountId, updatedAt: Date.now() },
  });
  if (ledger === 'income') useIncomeStore.getState().updateIncomeRecordState(id, { category: 'self_transfer', counterAccountId: accountId });
  else useTransactionStore.getState().updateTransactionState(id, { category: 'self_transfer', counterAccountId: accountId });
}

/**
 * Deletes one side of a transfer: "both" takes the other side too, "this" leaves it on its
 * own. A side the app added always goes with it. The server does the same on its copy.
 */
export function deleteTransfer(args: { userId: string; ledger: Ledger; row: any; scope: 'both' | 'this' }) {
  const { userId, ledger, row, scope } = args;
  outbox.enqueue({
    idemKey: idem(),
    userId,
    entity: ledger,
    op: 'delete',
    entityId: row.id,
    payload: { updatedAt: Date.now(), transferScope: scope },
  });

  const bank = useBankStore.getState();
  const moveBack = (accountId: string | null | undefined, amount: number, wasIncome: boolean) => {
    const acct = accountId ? bank.bankProfiles.find((b) => b.id === accountId) : undefined;
    if (!acct) return;
    const cur = Number(acct.currentBalance) || 0;
    const amt = Math.abs(Number(amount) || 0);
    bank.updateBankBalance(acct.id, Math.round((wasIncome ? cur - amt : cur + amt) * 100) / 100);
  };
  const remove = (l: Ledger, id: string) =>
    l === 'income' ? useIncomeStore.getState().removeIncomeRecordState(id) : useTransactionStore.getState().removeTransactionState(id);
  const unlink = (l: Ledger, id: string) => {
    const patch = { transferGroupId: undefined, counterAccountId: undefined };
    if (l === 'income') useIncomeStore.getState().updateIncomeRecordState(id, patch);
    else useTransactionStore.getState().updateTransactionState(id, patch);
  };

  const other = linkedOtherSide({ id: row.id, type: ledger === 'income' ? 'credit' : 'debit', transferGroupId: row.transferGroupId });
  moveBack(row.bankProfileId, row.amount, ledger === 'income');
  remove(ledger, row.id);
  if (other) {
    const otherLedger: Ledger = ledger === 'income' ? 'transaction' : 'income';
    if (scope === 'both' || other.transferOrigin === 'mirrored') {
      if (other.status !== 'needs_review') moveBack(other.bankProfileId, other.amount, otherLedger === 'income');
      remove(otherLedger, other.id);
    } else {
      unlink(otherLedger, other.id);
    }
  }
}

/**
 * Cash wallet: the other side is linked or added here, as before. Call after queueing the
 * entry itself with the same `groupId`.
 */
export function pairWithCash(args: {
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
  const match = pickOtherSide(otherSideList(direction), { accountId: other.id, amount, timestamp, excludeId: sourceId });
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

// A payment tagged into a goal (docs/plans/payment-to-goal.md).
//
// The goal keeps the link: one of its entries has `sourceTxnId` = the payment's id. Money in adds
// a 'save' entry, money out a 'withdraw' entry. The tag sheet offers it only when the payment's
// account is a goal's "Kept in" account. The server does the same in backend/src/sync/goal-link.ts.

import type { Goal, SavingsEntry } from './services/goalPacingService';
import { freeInAccount as freeForGoals, goalsInAccount, heldByPlace, placesOf } from './goalAccounts';

export type GoalLinkDirection = 'add' | 'take';
export type GoalLinkKind = 'transaction' | 'income';

export interface PaymentGoalLink {
  goalId: string;
  amount: number;
  direction: GoalLinkDirection;
  /** The account the payment is in: the goal's money is added there, or taken from there. */
  accountId?: string;
}

/** Saved amount from a goal's entries (what's added minus what's taken out). */
export function savedOf(goal: Pick<Goal, 'entries' | 'currentAmount'>): number {
  if (!Array.isArray(goal.entries)) return Math.max(0, Number(goal.currentAmount) || 0);
  const total = goal.entries.reduce((acc, e) => acc + (e.type === 'withdraw' ? -Number(e.amount) : Number(e.amount)), 0);
  return Math.max(0, Math.round(total * 100) / 100);
}

/** Goals whose money is kept in this account (one of their places). */
export function goalsForAccount(goals: Goal[], accountId?: string | null): Goal[] {
  if (!accountId) return [];
  return goalsInAccount(goals, accountId);
}

/** What this goal keeps in one account. */
const heldThere = (goal: Goal, accountId: string, skipTxnId?: string | null) => heldByPlace(goal, placesOf(goal), skipTxnId)[accountId] || 0;

/**
 * Which account's goals the tag sheet offers, and which way the money goes:
 * - money in → the payment's own account, added;
 * - a self transfer out, Moved to a goal account → that account, added;
 * - any other money out of a goal account → the payment's own account, taken out.
 */
export function goalLinkTarget(input: {
  type: 'credit' | 'debit';
  ownAccountId?: string | null;
  tag?: string;
  transferTo?: string | null;
  goals: Goal[];
}): { accountId: string; direction: GoalLinkDirection } | null {
  const { type, ownAccountId, tag, transferTo, goals } = input;
  if (type === 'credit') return ownAccountId && goalsForAccount(goals, ownAccountId).length ? { accountId: ownAccountId, direction: 'add' } : null;
  if (tag === 'self_transfer' && transferTo && goalsForAccount(goals, transferTo).length) {
    return { accountId: transferTo, direction: 'add' };
  }
  if (ownAccountId && goalsForAccount(goals, ownAccountId).some((g) => heldThere(g, ownAccountId) > 0)) {
    return { accountId: ownAccountId, direction: 'take' };
  }
  return null;
}

/** The goals to show as pills: taking out only from goals that have money saved. */
export function offeredGoals(goals: Goal[], accountId: string, direction: GoalLinkDirection): Goal[] {
  const list = goalsForAccount(goals, accountId);
  return direction === 'take' ? list.filter((g) => heldThere(g, accountId) > 0) : list;
}

/** Starting amount: the whole payment; taking out, never more than the goal holds in that account. */
export function defaultGoalAmount(paymentAmount: number, goal: Goal, direction: GoalLinkDirection, accountId?: string): number {
  const amount = Math.abs(Number(paymentAmount) || 0);
  if (direction === 'take') return Math.min(amount, accountId ? heldThere(goal, accountId) : savedOf(goal));
  return amount;
}

/** The goal entry this payment made, if any. */
export function linkedEntryFor(goals: Goal[], txnId?: string | null): { goal: Goal; entry: SavingsEntry } | null {
  if (!txnId) return null;
  for (const goal of goals) {
    const entry = (goal.entries || []).find((e) => e.sourceTxnId === txnId);
    if (entry) return { goal, entry };
  }
  return null;
}

/** The current link of a payment, in the tag sheet's terms. */
export function currentLink(goals: Goal[], txnId?: string | null): PaymentGoalLink | null {
  const hit = linkedEntryFor(goals, txnId);
  if (!hit) return null;
  return { goalId: hit.goal.id, amount: Number(hit.entry.amount), direction: hit.entry.type === 'withdraw' ? 'take' : 'add' };
}

export function sameGoalLink(a: PaymentGoalLink | null, b: PaymentGoalLink | null): boolean {
  if (!a || !b) return !a && !b;
  return a.goalId === b.goalId && a.direction === b.direction && Math.abs(a.amount - b.amount) < 0.005;
}

export const newGoalEntryId = () => `entry_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * The goals after linking a payment (or unlinking it, `link` null). Any entry the payment made
 * before is removed first, so this also moves it to another goal or changes the amount.
 */
export function applyPaymentLink(
  goals: Goal[],
  txnId: string,
  link: (PaymentGoalLink & { entryId: string; kind: GoalLinkKind; at: string; note?: string }) | null,
): Goal[] {
  return goals.map((g) => {
    const had = (g.entries || []).some((e) => e.sourceTxnId === txnId);
    const isTarget = !!link && g.id === link.goalId;
    if (!had && !isTarget) return g;
    let entries = (g.entries || []).filter((e) => e.sourceTxnId !== txnId);
    if (isTarget && link) {
      const entry: SavingsEntry = {
        id: link.entryId,
        amount: link.amount,
        at: link.at,
        type: link.direction === 'take' ? 'withdraw' : 'save',
        note: link.note,
        sourceTxnId: txnId,
        sourceKind: link.kind,
        // In the payment's account when the goal is kept there; otherwise its first place
        ...(link.accountId && placesOf(g).includes(link.accountId) ? { bankId: link.accountId } : {}),
      };
      entries = [entry, ...entries];
    }
    const currentAmount = savedOf({ entries, currentAmount: 0 });
    return { ...g, entries, currentAmount };
  });
}

/**
 * Money in an account not yet held by its goals: its balance minus what they hold, never below
 * 0. `excludeTxnId`: leave out what this payment already put in (editing a tagged payment).
 * Goals kept in one account can't hold more than it has (same rule as Add money,
 * goalBankAllocationService.validateBankDeposit; the server checks it too).
 */
export function freeInAccount(goals: Goal[], accountId: string, balance: number, excludeTxnId?: string | null): number {
  return freeForGoals(balance, goals, accountId, excludeTxnId);
}

/**
 * The goal pick from the tag sheet if it still fits the payment (its account, tag, type or
 * amount may have changed since), with the amount capped at the payment. Null otherwise.
 */
export function validGoalLink(
  goals: Goal[],
  payment: { type: 'credit' | 'debit'; accountId?: string | null; tag?: string; transferTo?: string | null; amount: number },
  link: PaymentGoalLink | null | undefined,
  /** Adding: cap at what's free in the account. `balanceOf`: an account's balance once this payment is in it. */
  room?: { balanceOf: (accountId: string) => number; txnId?: string | null },
): PaymentGoalLink | null {
  const amount = Math.abs(Number(payment.amount) || 0);
  if (!link || amount <= 0) return null;
  const target = goalLinkTarget({ type: payment.type, ownAccountId: payment.accountId, tag: payment.tag, transferTo: payment.transferTo, goals });
  if (!target || target.direction !== link.direction) return null;
  const goal = offeredGoals(goals, target.accountId, target.direction).find((g) => g.id === link.goalId);
  if (!goal) return null;
  const max =
    link.direction === 'take'
      ? Math.min(amount, heldThere(goal, target.accountId, room?.txnId))
      : room
        ? Math.min(amount, freeInAccount(goals, target.accountId, room.balanceOf(target.accountId), room.txnId))
        : amount;
  const capped = Math.min(link.amount, max);
  return capped > 0 ? { ...link, amount: capped, accountId: target.accountId } : null;
}

/**
 * After a batch import (statement, screenshot, missed SMS) the server gives the rows their ids:
 * the saved row for an imported line is the one in the same account with the same amount,
 * closest in time (within two days) and not already taken.
 */
export function findSavedPayment(
  rows: Array<{ id: string; amount: number | string; timestamp: number | string; bankProfileId?: string | null }>,
  target: { accountId: string; amount: number; timestamp: number },
  taken: Set<string> = new Set(),
): string | null {
  let best: string | null = null;
  let bestGap = Infinity;
  for (const r of rows) {
    if (taken.has(r.id) || r.bankProfileId !== target.accountId) continue;
    if (Math.abs(Math.abs(Number(r.amount)) - Math.abs(target.amount)) >= 0.01) continue;
    const gap = Math.abs(Number(r.timestamp) - target.timestamp);
    if (!(gap <= 2 * 24 * 60 * 60 * 1000) || gap >= bestGap) continue;
    best = r.id;
    bestGap = gap;
  }
  return best;
}

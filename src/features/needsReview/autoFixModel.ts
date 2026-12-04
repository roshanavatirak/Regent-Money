// What the re-check fixes on its own instead of asking. Pure: no stores, no network.
//
//  - A doubted row whose SMS template the user already answered is settled by that answer:
//    "not money in / out" removes it, "money in / out" leaves it as it is.
//  - A doubted row the current parser doesn't read as a payment at all ('ignored': an offer,
//    a due reminder, a card repayment notice) is removed, unless the user has done something
//    with it (linked a person, a transfer, a goal, a note). Those are still asked about.
//  - Everything else is asked about, as before.
// Every removal is listed under "Fixed automatically" with an Undo for UNDO_WINDOW_MS.

import type { Doubt } from './recheckModel';

export type TemplateAnswer = 'money_in' | 'not_money_in' | 'money_out' | 'not_money_out';

/** Undo stays offered for 14 days (well inside the server's 30-day purge of deleted rows). */
export const UNDO_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export type FixReason = 'rule' | 'ignored';

export interface AutoFix {
  rowId: string;
  ledger: 'income' | 'transaction';
  reason: FixReason;
  fixedAt: number;
  /** Shown on the home banner until the user opens the list. */
  seen: boolean;
  /** The row as it was, to put it back on Undo. */
  row: Record<string, any>;
}

export interface RecheckPlan {
  remove: Array<{ doubt: Doubt; reason: FixReason }>;
  ask: Doubt[];
}

const NO = { income: 'not_money_in', transaction: 'not_money_out' } as const;
const YES = { income: 'money_in', transaction: 'money_out' } as const;

/** The user linked or annotated the row: removing it on our own would lose their work. */
export function isTouched(row: Record<string, any> | undefined): boolean {
  if (!row) return true;
  return !!(row.counterpartyId || row.transferGroupId || row.goalId || (typeof row.note === 'string' && row.note.trim()));
}

/** Splits the re-check's doubts into rows to remove now and rows to ask about. */
export function planRecheck(
  doubts: readonly Doubt[],
  rowsById: ReadonlyMap<string, Record<string, any>>,
  rules: ReadonlyMap<string, TemplateAnswer>,
): RecheckPlan {
  const plan: RecheckPlan = { remove: [], ask: [] };
  for (const d of doubts) {
    const answer = d.templateKey ? rules.get(d.templateKey) : undefined;
    if (answer === NO[d.ledger]) {
      plan.remove.push({ doubt: d, reason: 'rule' });
      continue;
    }
    if (answer === YES[d.ledger]) continue;
    if (d.reason === 'ignored' && !isTouched(rowsById.get(d.rowId))) {
      plan.remove.push({ doubt: d, reason: 'ignored' });
      continue;
    }
    plan.ask.push(d);
  }
  return plan;
}

/**
 * Rows already waiting for an answer whose template now has one, from a saved answer or
 * from one just given: the answer to apply to each.
 */
export function answersFromRules(
  rows: ReadonlyArray<{ id: string; type: 'credit' | 'debit'; templateKey?: string | null }>,
  rules: ReadonlyMap<string, TemplateAnswer>,
): Array<{ rowId: string; answer: 'money_in' | 'not_money_in' }> {
  const out: Array<{ rowId: string; answer: 'money_in' | 'not_money_in' }> = [];
  for (const r of rows) {
    const a = r.templateKey ? rules.get(r.templateKey) : undefined;
    if (!a) continue;
    const ledger = r.type === 'debit' ? 'transaction' : 'income';
    // The review answer is yes/no for both ledgers ('money_in' = yes)
    if (a === YES[ledger]) out.push({ rowId: r.id, answer: 'money_in' });
    else if (a === NO[ledger]) out.push({ rowId: r.id, answer: 'not_money_in' });
  }
  return out;
}

/** Fixes still inside the undo window, newest first. */
export function liveFixes(list: readonly AutoFix[], now: number): AutoFix[] {
  return list.filter((f) => f && now - f.fixedAt < UNDO_WINDOW_MS).sort((a, b) => b.fixedAt - a.fixedAt);
}

export function unseenCount(list: readonly AutoFix[], now: number): number {
  return liveFixes(list, now).filter((f) => !f.seen).length;
}

/** One line for the list: why we removed it. */
export function fixWhy(f: Pick<AutoFix, 'reason' | 'ledger'>): string {
  if (f.reason === 'rule') return f.ledger === 'income' ? 'You said messages like this are not money in' : 'You said messages like this are not money out';
  return "The message isn't a payment";
}

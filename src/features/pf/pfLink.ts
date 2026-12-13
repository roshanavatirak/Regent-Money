// PF withdrawal ↔ the bank credit it became (docs/plans/pf-account.md, Phase 4).
//
// The withdrawal already lowers the EPFO savings, and the credit raises the bank balance, so net
// worth is right on its own. What is wrong is Money in: the credit is the user's own money moving,
// not income. Linking tags the credit as a self transfer (queued, works offline), the same tag
// the app uses between bank accounts, so Money in, budgets and the cycle leave it out.
// The other account is not sent: the transfer linker would add a row to the EPFO account.

import { mmkvStorage } from '../../db/mmkv';
import { outbox } from '../../db/outbox';
import { useAuthStore, useIncomeStore } from '../../store';

const DISMISSED_KEY = 'pf_link_dismissed';

export function dismissedPairs(): Set<string> {
  try {
    const list = mmkvStorage.getObject<string[]>(DISMISSED_KEY);
    return new Set(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}

/** "Not this": that credit is never suggested for that withdrawal again. */
export function dismissPair(withdrawalId: string, creditId: string) {
  const set = dismissedPairs();
  set.add(`${withdrawalId}:${creditId}`);
  mmkvStorage.setObject(DISMISSED_KEY, [...set].slice(-200));
}

/** Marks the bank credit as the user's own money moving (not Money in). */
export function linkWithdrawalCredit(creditId: string): boolean {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return false;
  outbox.enqueue({
    idemKey: `op_pflink_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    userId,
    entity: 'income',
    op: 'upsert',
    entityId: creditId,
    payload: { category: 'self_transfer', updatedAt: Date.now() },
  });
  useIncomeStore.getState().updateIncomeRecordState(creditId, { category: 'self_transfer' });
  return true;
}

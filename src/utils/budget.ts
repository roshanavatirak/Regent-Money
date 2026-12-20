import { isNonSpendingCategory } from '../constants/nonSpendingCategories';
import { getCategory } from '../constants/categories';
import { currentSplitIndex } from '../features/split/splitIndex';
import { myShareRupees } from '../features/split/splitModel';

/** Categories that never count as spending or income: money moving between your own accounts. */
const SELF_TRANSFER_CATEGORIES = new Set(['self_transfer', 'self transfer', 'self-transfer', 'own_account']);

// The store's excluded-id list as a Set, rebuilt only when the list itself changes.
// Summary loops call isExcludedFromBudget once per transaction, so this keeps each check O(1).
let storeIdsRef: string[] | null = null;
let storeIdsSet: Set<string> = new Set();
const storeExcludedSet = (): Set<string> => {
  try {
    const { useBudgetStore } = require('../store');
    const ids: string[] = useBudgetStore.getState().excludedTransactionIds || [];
    if (ids !== storeIdsRef) {
      storeIdsRef = ids;
      storeIdsSet = new Set(ids);
    }
  } catch {}
  return storeIdsSet;
};

// Tags switched off in Settings › What counts, as a Set rebuilt only when the list changes.
let notCountedRef: string[] | null = null;
let notCountedSet: Set<string> = new Set();
const storeNotCountedSet = (): Set<string> => {
  try {
    const { useMoneyCycleStore } = require('../store/moneyCycleStore');
    const ids: string[] = useMoneyCycleStore.getState().notCountedTags || [];
    if (ids !== notCountedRef) {
      notCountedRef = ids;
      notCountedSet = new Set(ids);
    }
  } catch {}
  return notCountedSet;
};

/**
 * Decides whether a transaction is left out of Money in / Money out and budgets.
 *
 * The decision is made from the category only (plus the user's own manual choices),
 * never from the SMS wording, the merchant name or whether it was credited or debited:
 *  - category is Self transfer (or the isSelfTransfer flag is set)
 *  - category is a Borrow & Lend entry (peer_*), which is tracked separately
 *  - category is Cash withdrawal or Card bill (money moved, not spent), unless
 *    `keepNonSpending` is set: a budget made for that category still counts it
 *  - the user switched its tag off in Settings › What counts (Investments, EMI & loans,
 *    Cashback, Interest, their own tags), unless `keepNonSpending` is set
 *  - the user excluded this transaction by hand (excludedFromBudget flag or excluded id list)
 *  - a credit still waiting for the user to say whether it is money in (status needs_review)
 */
export function isExcludedFromBudget(
  tx: any,
  explicitExcludedIds?: string[] | Set<string>,
  options?: {
    keepNonSpending?: boolean;
    /** Tags switched off in What counts; defaults to the saved setting. */
    notCounted?: Set<string>;
  },
): boolean {
  if (!tx) return false;
  if (tx.isSelfTransfer === true || tx.excludedFromBudget === true) return true;
  if (tx.status === 'needs_review' || tx.status === 'needs_review_counted') return true;

  const category = String(tx.category || tx.tag || '').toLowerCase().trim();
  if (SELF_TRANSFER_CATEGORIES.has(category) || category.startsWith('peer_')) return true;
  if (!options?.keepNonSpending && isNonSpendingCategory(category)) return true;
  if (!options?.keepNonSpending && category) {
    const off = options?.notCounted ?? storeNotCountedSet();
    if (off.size > 0 && off.has(getCategory(category).id)) return true;
  }

  if (tx.id && explicitExcludedIds) {
    const has = explicitExcludedIds instanceof Set ? explicitExcludedIds.has(tx.id) : explicitExcludedIds.includes(tx.id);
    if (has) return true;
  }

  return !!tx.id && storeExcludedSet().has(tx.id);
}

/**
 * How much of a payment counts as the user's spending: the whole amount, or only their share
 * when the bill was split with friends (what friends owe back is in Borrow & Lend). Use this,
 * not tx.amount, wherever spending, category totals or budgets are added up. Account flows
 * (balances, net worth, money moved) keep the full amount.
 */
export function spendAmount(tx: any): number {
  // Amounts can arrive as text with commas ("1,250.50")
  const amount = Math.abs(Number(String(tx?.amount ?? 0).replace(/,/g, '')) || 0);
  if (!tx?.id) return amount;
  const owed = currentSplitIndex().get(String(tx.id)) || 0;
  return owed > 0 ? myShareRupees(amount, owed) : amount;
}

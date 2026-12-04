// Split a bill: the user paid ₹1,000, their share is ₹500, a friend owes ₹500.
//
// The payment stays as it is (₹1,000 left the bank). Each friend's share is a Borrow & Lend
// "lent" entry linked to the payment with source { type: 'split' }. The user's spending on
// that payment is the amount minus what friends still are expected to pay back; a share the
// user lets go ("not expected back") counts as their spending again.
//
// Pure functions only (amounts in paise), so they can be tested without the app.

export interface SplitEntryLike {
  kind: string;
  amount: number;
  source: { type: string; txnId?: string };
  deletedAt?: number;
  notExpectedBack?: boolean;
  contactId?: string;
}

/** Paise owed back to the user per payment id, from active split entries. */
export function splitOwedIndex(entries: readonly SplitEntryLike[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (e.deletedAt || e.kind !== 'LEND' || e.source?.type !== 'split' || !e.source.txnId) continue;
    if (e.notExpectedBack) continue; // let go: it's the user's spending after all
    out.set(e.source.txnId, (out.get(e.source.txnId) || 0) + Math.max(0, Math.round(e.amount)));
  }
  return out;
}

/** The user's own part of a payment, in rupees: never below zero, never above the amount. */
export function myShareRupees(amountRupees: number, owedPaise: number): number {
  const total = Math.abs(Number(amountRupees) || 0);
  const owed = Math.max(0, owedPaise) / 100;
  return Math.max(0, Math.round((total - owed) * 100) / 100);
}

/**
 * Splits `totalPaise` equally between the user and `friends` people. Friends get the rounded
 * share; the user takes whatever paisa is left over, so the parts always add up.
 */
export function equalSplit(totalPaise: number, friends: number): { mine: number; each: number } {
  const people = Math.max(1, friends + 1);
  const each = Math.floor(totalPaise / people);
  return { mine: totalPaise - each * friends, each };
}

/** Why a split can't be saved (null = it can). Amounts in paise. */
export function splitProblem(totalPaise: number, friendShares: number[]): string | null {
  if (friendShares.length === 0) return 'Add at least one friend.';
  if (friendShares.some((s) => !(s > 0))) return 'Every friend needs a share above ₹0.';
  const owed = friendShares.reduce((a, b) => a + b, 0);
  if (owed > totalPaise) return 'Friends’ shares add up to more than the bill.';
  return null;
}

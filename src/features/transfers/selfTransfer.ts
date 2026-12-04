// Tagging a payment "Self transfer" and picking the other account connects both sides:
// money out of one account and money in to the other, sharing a transfer group, both tagged
// self_transfer, so both balances move and neither counts as spending or income.
//
// The other side is linked when it's already saved (SMS often records it: same amount, close
// in time, in that account, not in a transfer yet); otherwise it's added. Both go through the
// outbox, so this works offline and never saves a side twice.

/** The fields of a saved entry this needs (transactions and income records alike). */
export interface TransferCandidate {
  id: string;
  amount: number;
  timestamp: number;
  bankProfileId?: string | null;
  category?: string;
  transferGroupId?: string;
}

export interface TransferAccount {
  id: string;
  bankName: string;
  accountNumberSuffix?: string;
  accountType?: string;
}

/** The other side can be up to two days apart (a transfer posted the next day, an SMS late). */
export const OTHER_SIDE_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

export const newTransferGroupId = () =>
  `xfer_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export const isCashAccount = (a?: Partial<TransferAccount> | null) =>
  !!a && (String(a.accountType || '').toLowerCase() === 'cash' || String(a.id || '').startsWith('cash_'));

export const accountLabel = (a?: TransferAccount | null) => {
  if (!a) return '';
  if (isCashAccount(a)) return 'Cash';
  // "HDFC Bank Ltd" → "HDFC"; "State Bank of India" stays whole
  const name = a.bankName.replace(/(\s+(bank|ltd\.?|limited))+\s*$/i, '').trim() || a.bankName;
  return a.accountNumberSuffix ? `${name} ••${a.accountNumberSuffix}` : name;
};

/** The saved entry in `accountId` that is the other side of this transfer, if any (closest in time). */
export function pickOtherSide(
  candidates: TransferCandidate[],
  target: { accountId: string; amount: number; timestamp: number; excludeId?: string },
): TransferCandidate | null {
  let best: TransferCandidate | null = null;
  let bestGap = Infinity;
  for (const c of candidates) {
    if (c.id === target.excludeId || c.bankProfileId !== target.accountId) continue;
    if (c.transferGroupId) continue; // already one side of another transfer
    if (Math.abs(Number(c.amount) - target.amount) >= 0.01) continue;
    const gap = Math.abs(Number(c.timestamp) - target.timestamp);
    if (gap > OTHER_SIDE_WINDOW_MS || gap >= bestGap) continue;
    best = c;
    bestGap = gap;
  }
  return best;
}

/** One line under the account picker: what happens on save. */
export function describeOtherSide(
  match: TransferCandidate | null,
  other: TransferAccount,
  direction: 'out' | 'in',
  amount: number,
) {
  const where = accountLabel(other);
  if (match) return `Already saved in ${where}. Both sides will be connected.`;
  const money = `₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  return direction === 'out' ? `${money} will be added to ${where} as money in.` : `${money} will be taken from ${where} as money out.`;
}

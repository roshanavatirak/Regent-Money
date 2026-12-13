// Tagging a payment "Self transfer" and picking the other account connects both sides:
// money out of one account and money in to the other, sharing a transfer group, both tagged
// self_transfer, so both balances move and neither counts as spending or income.
//
// The server links the other side (backend/src/sync/transfers); this file only previews it on
// the tag sheet ("Already saved in…" / "will be added…") and names accounts for the screens.
// The cash wallet is still paired on the phone (linkSelfTransfer.ts, pairWithCash).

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

export interface ChipAccount {
  id: string;
  bankName: string;
  accountNumberSuffix?: string;
  accountType?: string;
}

const SHORT: Array<[RegExp, string]> = [
  // The EPFO account is stored as "EPF"; people know it as EPFO
  [/^epfo?$/i, 'EPFO'],
  [/state bank|\bsbi\b/i, 'SBI'],
  [/baroda|\bbob\b/i, 'BoB'],
  [/hdfc/i, 'HDFC'],
  [/icici/i, 'ICICI'],
  [/kotak/i, 'Kotak'],
  [/axis/i, 'Axis'],
  [/punjab national|\bpnb\b/i, 'PNB'],
  [/idfc/i, 'IDFC'],
  [/yes bank/i, 'Yes Bank'],
  [/union bank/i, 'Union Bank'],
  [/canara/i, 'Canara'],
];

/** "State Bank of India" → "SBI", "Bank of Baroda" → "BoB"; other names keep their first word. */
export const shortBankName = (name?: string) => {
  const n = String(name || '').trim();
  if (!n) return 'Account';
  if (/^cash$/i.test(n)) return 'Cash';
  return SHORT.find(([re]) => re.test(n))?.[1] || n.split(/\s+/)[0];
};

/** "SBI •• 4020" */
export const chipLabel = (a?: ChipAccount | null) =>
  a ? `${shortBankName(a.bankName)}${a.accountNumberSuffix ? ` •• ${a.accountNumberSuffix}` : ''}` : '';

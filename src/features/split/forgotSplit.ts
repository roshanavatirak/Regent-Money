// "Was this for a shared bill?": money tagged Friend repaid from someone with nothing open is
// probably their share of a bill the user paid and forgot to split. These are the bills it
// could be, most recent first. Pure (paise), so it can be tested.

export interface BillCandidate {
  id: string;
  amount: number;
  timestamp: number;
  category?: string;
  type?: string;
  isDeleted?: boolean;
}

export const FORGOT_SPLIT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const NOT_A_BILL = new Set(['self_transfer', 'cash_withdrawals', 'cash_withdrawal', 'atm', 'card_bill']);

/**
 * Spends in the 30 days before the repayment that are bigger than it, not loans or transfers,
 * and with room left for this share (what friends already owe on them is subtracted).
 */
export function billCandidates(
  debits: readonly BillCandidate[],
  repayment: { amount: number; timestamp: number },
  owedByTxn: Map<string, number>,
  limit = 5,
): BillCandidate[] {
  return debits
    .filter((t) => {
      if (!t || t.isDeleted || t.type === 'credit') return false;
      const cat = String(t.category || '').toLowerCase();
      if (cat.startsWith('peer_') || NOT_A_BILL.has(cat)) return false;
      const ts = Number(t.timestamp);
      if (!(ts <= repayment.timestamp && ts >= repayment.timestamp - FORGOT_SPLIT_WINDOW_MS)) return false;
      const billPaise = Math.round(Math.abs(Number(t.amount) || 0) * 100);
      const room = billPaise - (owedByTxn.get(t.id) || 0);
      return billPaise > repayment.amount && room >= repayment.amount;
    })
    .sort((a, b) => Number(b.timestamp) - Number(a.timestamp))
    .slice(0, limit);
}

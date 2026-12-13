/**
 * Self transfers: the matching rules, with no database (see docs/plans/self-transfer-linking.md).
 *
 * A transfer is one movement with two sides: money out of one of the user's accounts (a row in
 * finance.transactions) and money in to another (a row in finance.income_records), sharing a
 * transfer_group_id. These functions decide whether a row is one side, which saved row is the
 * other side, and when a newly seen row should take over a side the app added itself.
 */

export type LegKind = 'debit' | 'credit';
export type TransferOrigin = 'observed' | 'mirrored';

export interface LegRow {
  id: string;
  kind: LegKind;
  amount: number;
  timestamp: number;
  bankProfileId: string | null;
  category?: string | null;
  transferGroupId?: string | null;
  transferOrigin?: TransferOrigin | null;
  /** Bank reference / UTR, when the source gave one. */
  referenceId?: string | null;
  /** "acct:1234" or "vpa:name@bank" (see counterparty.util.ts). */
  counterpartyKey?: string | null;
  isDeleted?: boolean;
}

export interface OwnAccount {
  id: string;
  accountNumberSuffix?: string | null;
  upiId?: string | null;
  isCash?: boolean;
}

/** The other side can post up to two days later (NEFT next day, a late SMS). */
export const OTHER_SIDE_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;
/** With the same bank reference on both sides, up to a week. */
export const SAME_REFERENCE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const CLOSE_MS = 10 * 60 * 1000;
/** Two equally good candidates closer together than this can't be told apart. */
const TIE_MS = 2 * 60 * 1000;

/** Money that is clearly something else, never the other side of a transfer (unless the reference matches). */
const NOT_A_TRANSFER = /^(salary|interest|cashback|refund|dividend|peer_)/;

const last4 = (s: string | null | undefined) => {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.length >= 4 ? d.slice(-4) : null;
};

const sameAmount = (a: number, b: number) => Math.abs(Number(a) - Number(b)) < 0.01;
const cleanRef = (r: string | null | undefined) => (r ? String(r).trim() : '');

/** The user's own account (other than `ownId`) a counterparty key points at, if any. */
export function accountForCounterparty(
  key: string | null | undefined,
  accounts: OwnAccount[],
  ownId: string | null,
): OwnAccount | null {
  if (!key) return null;
  const others = accounts.filter((a) => a.id !== ownId && !a.isCash);
  if (key.startsWith('acct:')) {
    const digits = key.slice(5);
    const hits = others.filter((a) => last4(a.accountNumberSuffix)?.endsWith(digits) && digits.length >= 3);
    return hits.length === 1 ? hits[0] : null;
  }
  if (key.startsWith('vpa:')) {
    const vpa = key.slice(4).toLowerCase();
    const hits = others.filter((a) => a.upiId && a.upiId.trim().toLowerCase() === vpa);
    return hits.length === 1 ? hits[0] : null;
  }
  return null;
}

/**
 * Is this row one side of a self transfer, and is the other account known?
 * Yes when it is tagged self_transfer, or its counterparty is one of the user's own accounts.
 */
export function transferSignal(
  row: LegRow,
  accounts: OwnAccount[],
): { isTransfer: boolean; otherAccountId: string | null } {
  const viaCounterparty = accountForCounterparty(row.counterpartyKey, accounts, row.bankProfileId);
  if (viaCounterparty) return { isTransfer: true, otherAccountId: viaCounterparty.id };
  return { isTransfer: String(row.category || '') === 'self_transfer', otherAccountId: null };
}

export type PickResult =
  | { kind: 'match'; row: LegRow; evidence: string[] }
  | { kind: 'ambiguous'; rows: LegRow[] }
  | { kind: 'none' };

/**
 * The saved row that is the other side of `target`: opposite kind, another of the user's
 * accounts (`otherAccountId` when known), same amount, not already in a transfer. The best
 * evidence wins (same reference, counterparty pointing at the other account, minutes apart);
 * a tie between two rows close in time links neither.
 */
export function pickOtherLeg(
  target: LegRow,
  candidates: LegRow[],
  accounts: OwnAccount[],
  otherAccountId: string | null = null,
): PickResult {
  const want: LegKind = target.kind === 'debit' ? 'credit' : 'debit';
  const tRef = cleanRef(target.referenceId);
  const scored: Array<{ row: LegRow; score: number; gap: number; evidence: string[] }> = [];

  for (const c of candidates) {
    if (c.id === target.id || c.kind !== want || c.isDeleted) continue;
    if (!c.bankProfileId || c.bankProfileId === target.bankProfileId) continue;
    if (otherAccountId && c.bankProfileId !== otherAccountId) continue;
    if (c.transferGroupId) continue;
    if (!sameAmount(c.amount, target.amount)) continue;

    const gap = Math.abs(Number(c.timestamp) - Number(target.timestamp));
    const cRef = cleanRef(c.referenceId);
    const evidence: string[] = [];
    let score = 0;
    if (tRef && cRef) {
      if (tRef !== cRef) continue; // two different payments
      score += 100;
      evidence.push('same reference');
    }
    if (gap > (score >= 100 ? SAME_REFERENCE_WINDOW_MS : OTHER_SIDE_WINDOW_MS)) continue;
    if (score < 100 && NOT_A_TRANSFER.test(String(c.category || ''))) continue;

    const targetPoints = accountForCounterparty(target.counterpartyKey, accounts, target.bankProfileId);
    const candPoints = accountForCounterparty(c.counterpartyKey, accounts, c.bankProfileId);
    if (targetPoints?.id === c.bankProfileId || candPoints?.id === target.bankProfileId) {
      score += 50;
      evidence.push('counterparty is the other account');
    }
    if (gap <= CLOSE_MS) {
      score += 10;
      evidence.push('minutes apart');
    }
    scored.push({ row: c, score, gap, evidence });
  }

  if (scored.length === 0) return { kind: 'none' };
  scored.sort((a, b) => b.score - a.score || a.gap - b.gap);
  const [best, next] = scored;
  if (next && next.score === best.score && Math.abs(next.gap - best.gap) < TIE_MS) {
    return { kind: 'ambiguous', rows: scored.filter((s) => s.score === best.score).map((s) => s.row) };
  }
  return { kind: 'match', row: best.row, evidence: best.evidence };
}

/**
 * A side the app added (mirrored) that a newly seen row really is: same account, same kind,
 * same amount, close in time (or the same reference). The new row then fills in that side
 * instead of being saved again, so the money isn't counted twice.
 */
export function findMirrorToAdopt(incoming: LegRow, rows: LegRow[]): LegRow | null {
  const iRef = cleanRef(incoming.referenceId);
  let best: LegRow | null = null;
  let bestGap = Infinity;
  for (const r of rows) {
    if (r.transferOrigin !== 'mirrored' || !r.transferGroupId || r.isDeleted) continue;
    if (r.kind !== incoming.kind || r.bankProfileId !== incoming.bankProfileId) continue;
    if (!sameAmount(r.amount, incoming.amount)) continue;
    const gap = Math.abs(Number(r.timestamp) - Number(incoming.timestamp));
    const rRef = cleanRef(r.referenceId);
    const refMatch = !!iRef && !!rRef && iRef === rRef;
    if (gap > (refMatch ? SAME_REFERENCE_WINDOW_MS : OTHER_SIDE_WINDOW_MS)) continue;
    if (gap < bestGap) {
      best = r;
      bestGap = gap;
    }
  }
  return best;
}

export const newTransferGroupId = (rand: () => string) => `xfer_${rand()}`;

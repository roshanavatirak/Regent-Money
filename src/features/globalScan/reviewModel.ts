// Turns a global scan's rows into what the review screen shows and edits, and back into what
// the server saves. Kept free of React so it can be tested on its own.
//
// - An ordinary row has one account (bank or Cash). It starts ticked only when the account is
//   certain and it isn't already saved; a suggestion ("HDFC ••4821?") or no account starts
//   unticked until the user confirms or picks one.
// - Both sides of a self transfer in one upload become ONE item (HDFC → SBI). A side already
//   saved by SMS is linked, not added again.
// - An ATM withdrawal stays an ordinary bank row: the server's ATM top-up adds the Cash side.

import type { PaymentGoalLink } from '../goals/goalLink';
import { matchDuplicates, type DuplicateLevel, type DuplicateMatch, type MatchRow, type SavedEntry, type SavedIndex } from '../../utils/duplicateMatch';
import type { GlobalSavePayload, ScanRowResult } from './globalScanService';

export interface ReviewAccount {
  id: string;
  bankName: string;
  accountNumberSuffix?: string;
  accountType?: string;
  currentBalance: number;
}

export type AccountState = 'confirmed' | 'suggested' | 'missing';

export interface ReviewItem {
  key: string;
  kind: 'row' | 'transfer';
  type: 'debit' | 'credit';
  amount: string;
  date: string;
  time: string;
  merchant: string;
  category: string;
  referenceId: string;
  balanceAfter: number | null;
  uncertain: string[];
  selected: boolean;
  /** 'certain' = already added, 'possible' = the user decides. Both start unticked. */
  duplicate: DuplicateLevel | null;
  /** The saved entry it repeats, shown when the row is open. */
  duplicateOf: SavedEntry | null;
  /** What the server found, kept while the row stays as scanned (the phone may not have that entry yet). */
  scanned?: { signature: string; match: DuplicateMatch };
  /** Which uploaded file it came from. */
  fileIndex?: number;
  /** Row: its account. */
  accountId: string | null;
  accountState: AccountState;
  /** Why this account ("Screenshot shows account ••4821"). */
  accountReason: string;
  /** ATM row: the cash lands in this wallet (shown as bank → Cash). */
  atmCashId: string | null;
  /** Transfer sides. */
  fromId: string | null;
  toId: string | null;
  existingDebitId: string | null;
  existingCreditId: string | null;
  evidence: string[];
  /** Row picked into a goal on the tag sheet (docs/plans/payment-to-goal.md). */
  goal?: PaymentGoalLink | null;
}

export const isCashAccount = (a?: { id?: string; accountType?: string } | null) =>
  !!a && (String(a.accountType || '').toLowerCase() === 'cash' || String(a.id || '').startsWith('cash_'));

export const shortAccount = (a?: ReviewAccount | null) => {
  if (!a) return '';
  if (isCashAccount(a)) return 'Cash';
  // "HDFC Bank Ltd" → "HDFC"; "State Bank of India" stays whole
  const name = a.bankName.replace(/(\s+(bank|ltd\.?|limited))+\s*$/i, '').trim() || a.bankName;
  return a.accountNumberSuffix ? `${name} ••${a.accountNumberSuffix}` : name;
};

const stateOf = (r: ScanRowResult): AccountState =>
  !r.match.bankProfileId ? 'missing' : r.match.confidence === 'high' ? 'confirmed' : 'suggested';

const base = (r: ScanRowResult) => ({
  type: r.type,
  amount: String(r.amount),
  date: r.date,
  time: r.time || '',
  merchant: r.merchant,
  category: r.category,
  referenceId: r.referenceId || '',
  balanceAfter: r.balanceAfter,
  uncertain: r.uncertain || [],
  fileIndex: r.fileIndex,
  duplicate: null,
  duplicateOf: null,
});

const serverMatch = (r?: ScanRowResult): DuplicateMatch | null => {
  const d = r?.duplicateOf;
  if (!r || !d) return null;
  return {
    level: d.level ?? 'certain',
    entry: {
      id: d.id,
      kind: d.kind,
      bankProfileId: d.bankProfileId ?? r.match.bankProfileId,
      amount: d.amount ?? r.amount,
      timestamp: d.timestamp ?? 0,
      referenceId: null,
      name: d.name || r.merchant,
      transfer: d.transfer,
    },
  };
};

/** The fields a duplicate match depends on. */
const signatureOf = (i: ReviewItem) =>
  [i.kind, i.type, parseFloat(i.amount), i.date, i.time, i.merchant, i.accountId, i.fromId, i.toId, i.existingDebitId, i.existingCreditId].join('|');

const withServerMatch = (i: ReviewItem, match: DuplicateMatch | null): ReviewItem =>
  match ? { ...i, selected: false, duplicate: match.level, duplicateOf: match.entry, scanned: { signature: signatureOf(i), match } } : i;

/** The entries saving this item would add: one for a row, one per unsaved side for a transfer. */
function matchRows(i: ReviewItem): MatchRow[] {
  const common = { group: i.fileIndex, amount: parseFloat(i.amount), date: i.date, time: i.time, referenceId: i.referenceId };
  if (i.kind === 'row') return [{ ...common, key: i.key, type: i.type, name: i.merchant, accountId: i.accountId }];
  const side = (type: 'debit' | 'credit', accountId: string | null) => ({ ...common, key: `${i.key}#${type}`, type, name: '', accountId, transfer: true });
  return [
    ...(i.existingDebitId || !i.fromId ? [] : [side('debit', i.fromId)]),
    ...(i.existingCreditId || !i.toId ? [] : [side('credit', i.toId)]),
  ];
}

/**
 * Marks every item that is already saved on this phone (or was found by the server). Run after each
 * edit: a row that becomes a repeat is unticked, one that stops being a repeat is ticked again.
 * A row the user ticked anyway stays ticked while it repeats the same entry.
 */
export function markDuplicates(items: ReviewItem[], saved: SavedIndex): ReviewItem[] {
  const found = matchDuplicates(items.flatMap(matchRows), saved);
  return items.map((i) => {
    const hits = matchRows(i).map((r) => found.get(r.key)).filter((m): m is DuplicateMatch => !!m);
    let match = hits.find((m) => m.level === 'certain') ?? hits[0] ?? null;
    if (i.scanned && i.scanned.signature === signatureOf(i) && (!match || (match.level === 'possible' && i.scanned.match.level === 'certain'))) {
      match = i.scanned.match;
    }
    const level = match?.level ?? null;
    if (level === i.duplicate && match?.entry.id === i.duplicateOf?.id) return i;
    const next = { ...i, duplicate: level, duplicateOf: match?.entry ?? null };
    if (match) return match.entry.id === i.duplicateOf?.id ? next : { ...next, selected: false };
    return { ...next, selected: !itemProblem(next) && (i.kind === 'transfer' || i.accountState === 'confirmed') };
  });
}

const transferReady = (i: Pick<ReviewItem, 'fromId' | 'toId' | 'existingDebitId' | 'existingCreditId'>) =>
  !!(i.fromId || i.existingDebitId) && !!(i.toId || i.existingCreditId) && (i.fromId !== i.toId || !i.fromId);

export function buildReviewItems(rows: ScanRowResult[]): ReviewItem[] {
  const items: ReviewItem[] = [];
  const done = new Set<string>();
  const byKey = new Map(rows.map((r) => [r.key, r]));

  for (const r of rows) {
    if (done.has(r.key)) continue;
    done.add(r.key);
    const t = r.transfer;

    if (t?.kind === 'self') {
      const other = t.otherRowKey ? byKey.get(t.otherRowKey) : undefined;
      if (other) done.add(other.key);
      const out = r.type === 'debit' ? r : other;
      const inn = r.type === 'credit' ? r : other;
      const own = r.match.bankProfileId;
      const item: ReviewItem = {
        key: `t_${t.groupKey}`,
        kind: 'transfer',
        ...base(out || r),
        type: 'debit',
        merchant: 'Self transfer',
        category: 'self_transfer',
        referenceId: (out || r).referenceId || (inn || r).referenceId || '',
        selected: false,
        accountId: null,
        accountState: 'confirmed',
        accountReason: '',
        atmCashId: null,
        fromId: out ? out.match.bankProfileId : t.direction === 'in' && !t.existingOther ? t.otherAccountId : null,
        toId: inn ? inn.match.bankProfileId : t.direction === 'out' && !t.existingOther ? t.otherAccountId : null,
        existingDebitId: t.existingOther?.kind === 'debit' ? t.existingOther.id : null,
        existingCreditId: t.existingOther?.kind === 'credit' ? t.existingOther.id : null,
        evidence: t.evidence,
      };
      // The side already saved: its account is shown, but nothing is added there
      if (item.existingDebitId) item.fromId = t.otherAccountId;
      if (item.existingCreditId) item.toId = t.otherAccountId;
      if (r.type === 'debit' && !other) item.fromId = own;
      if (r.type === 'credit' && !other) item.toId = own;
      item.selected = transferReady(item);
      const [outDup, inDup] = [serverMatch(out), serverMatch(inn)];
      // One side of it is certainly saved and the other is not: link that side instead of adding it again
      if (out && inn && !outDup !== !inDup) {
        const dup = (outDup || inDup)!;
        const at = dup.entry.bankProfileId;
        if (dup.level === 'certain' && !dup.entry.transfer && (!at || at !== (outDup ? item.toId : item.fromId))) {
          if (outDup) Object.assign(item, { existingDebitId: dup.entry.id, fromId: at ?? item.fromId });
          else Object.assign(item, { existingCreditId: dup.entry.id, toId: at ?? item.toId });
          item.selected = transferReady(item);
          items.push(item);
          continue;
        }
      }
      items.push(withServerMatch(item, outDup?.level === 'certain' ? outDup : inDup ?? outDup));
      continue;
    }

    const state = stateOf(r);
    items.push(withServerMatch({
      key: r.key,
      kind: 'row',
      ...base(r),
      selected: state === 'confirmed',
      accountId: r.match.bankProfileId,
      accountState: state,
      accountReason: r.match.reason,
      atmCashId: t?.kind === 'atm' ? t.otherAccountId : null,
      fromId: null,
      toId: null,
      existingDebitId: null,
      existingCreditId: null,
      evidence: t?.evidence || [],
    }, serverMatch(r)));
  }
  return items;
}

/** Why an item can't be imported yet (null = it can). */
export function itemProblem(i: ReviewItem): string | null {
  const amt = parseFloat(i.amount);
  if (!(amt > 0)) return 'One transaction needs an amount.';
  if (i.kind === 'row') {
    if (!i.merchant.trim()) return 'One transaction needs a name.';
    if (!i.accountId) return `Pick the account for ${i.merchant || 'this transaction'}.`;
    return null;
  }
  if (!i.fromId && !i.existingDebitId) return 'Pick the account the transfer came out of.';
  if (!i.toId && !i.existingCreditId) return 'Pick the account the transfer went into.';
  if (i.fromId && i.toId && i.fromId === i.toId) return 'A transfer needs two different accounts.';
  return null;
}

/** Money out / money in of the ticked items (transfers count as neither). */
export function totals(items: ReviewItem[]) {
  let out = 0;
  let inn = 0;
  for (const i of items) {
    if (!i.selected || i.kind !== 'row') continue;
    const v = parseFloat(i.amount);
    if (!(v > 0) || i.atmCashId) continue;
    if (i.type === 'debit') out += v;
    else inn += v;
  }
  return { out, inn };
}

/** Each account's balance now and after import, for the accounts the ticked items touch. */
export function balanceFlows(items: ReviewItem[], accounts: ReviewAccount[]) {
  const delta = new Map<string, number>();
  const add = (id: string | null, v: number) => {
    if (!id) return;
    delta.set(id, (delta.get(id) || 0) + v);
  };
  for (const i of items) {
    if (!i.selected) continue;
    const v = parseFloat(i.amount);
    if (!(v > 0)) continue;
    if (i.kind === 'row') {
      add(i.accountId, i.type === 'debit' ? -v : v);
      if (i.atmCashId) add(i.atmCashId, v);
    } else {
      if (!i.existingDebitId) add(i.fromId, -v);
      if (!i.existingCreditId) add(i.toId, v);
    }
  }
  return accounts
    .filter((a) => delta.has(a.id))
    .map((a) => ({ account: a, now: Number(a.currentBalance) || 0, after: (Number(a.currentBalance) || 0) + (delta.get(a.id) || 0) }));
}

export function buildSavePayload(
  items: ReviewItem[],
  applyBalanceChange: boolean,
  rememberRules: { merchant: string; bankProfileId: string }[],
): GlobalSavePayload {
  const rows: GlobalSavePayload['rows'] = [];
  const transfers: GlobalSavePayload['transfers'] = [];
  for (const i of items) {
    if (!i.selected) continue;
    const amount = parseFloat(i.amount);
    if (i.kind === 'row' && i.accountId) {
      rows.push({
        bankProfileId: i.accountId,
        amount,
        type: i.type,
        date: i.date,
        time: i.time.trim() || null,
        merchant: i.merchant.trim(),
        category: i.category,
        referenceId: i.referenceId.trim() || undefined,
        balanceAfter: i.balanceAfter,
        ...(i.duplicate ? { addAnyway: true } : {}),
      });
    } else if (i.kind === 'transfer') {
      transfers.push({
        fromBankProfileId: i.existingDebitId ? undefined : i.fromId || undefined,
        toBankProfileId: i.existingCreditId ? undefined : i.toId || undefined,
        amount,
        date: i.date,
        time: i.time.trim() || null,
        referenceId: i.referenceId.trim() || undefined,
        existingDebitId: i.existingDebitId || undefined,
        existingCreditId: i.existingCreditId || undefined,
        ...(i.duplicate ? { addAnyway: true } : {}),
      });
    }
  }
  return { applyBalanceChange, rows, transfers, rememberRules };
}

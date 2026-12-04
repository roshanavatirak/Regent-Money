/**
 * Global scan, step 2: money moved between the user's own accounts.
 *
 * A move from HDFC to SBI is ONE transfer with two sides: money out of HDFC and money into
 * SBI, linked by a transfer group and tagged self_transfer, so both balances move and neither
 * side counts as spending or income. Found when:
 *  - both sides are in this upload (same amount; same reference, or a "to self" clue, or
 *    minutes apart between two plain transfers)
 *  - one side is in this upload and says it went to the user's own account ("to self", the
 *    other account's last 4 digits or UPI ID); the other side is then linked to what SMS or an
 *    earlier upload already saved, or added
 *  - one side's reference matches an already-saved entry of the opposite kind in another of
 *    the user's accounts
 * An ATM withdrawal is shown as bank → Cash; its Cash side is added by the existing ATM top-up
 * (cash-wallet-topups.ts), so nothing extra is created for it here.
 */
import {
  AccountMatch,
  ExistingRecord,
  MatchAccount,
  ScanRow,
  rowEpoch,
  sameMoment,
} from './account-matcher';

export interface TransferInfo {
  /** Same for both sides of one transfer in this upload. */
  groupKey: string;
  kind: 'self' | 'atm';
  /** 'out' = this row is the money leaving; 'in' = the money arriving. */
  direction: 'out' | 'in';
  /** The other account (null = it's the user's own, but we can't tell which; the user picks). */
  otherAccountId: string | null;
  /** The other side is another row of this upload. */
  otherRowKey: string | null;
  /** The other side was already saved (SMS or an earlier upload): it gets linked, not added. */
  existingOther: { id: string; kind: 'debit' | 'credit' } | null;
  /** Add the other side on import (other account known, nothing saved there yet). */
  createOther: boolean;
  /** Plain-language reasons for the review screen. */
  evidence: string[];
}

const CASH_WITHDRAWAL = new Set(['cash_withdrawals', 'cash_withdrawal', 'atm', 'atm_withdrawal']);
const PLAIN_TRANSFER = new Set(['self_transfer', 'money_transfer', 'money_received', 'miscellaneous', '']);

const last4Of = (s: string | null | undefined) => {
  const d = String(s || '').replace(/[^0-9]/g, '');
  return d.length >= 4 ? d.slice(-4) : null;
};

const short = (a: MatchAccount) => (a.isCash ? 'Cash' : `${a.bankName} ••${last4Of(a.accountNumberSuffix) ?? ''}`.trim());

/** The user's other account the row's counterparty points at, if any. */
function ownCounterparty(row: ScanRow, ownId: string | null, banks: MatchAccount[]): { account: MatchAccount | null; why: string } | null {
  const c = row.counterparty;
  if (!c) return null;
  const others = banks.filter((a) => a.id !== ownId);
  if (c.last4) {
    const hit = others.find((a) => last4Of(a.accountNumberSuffix) === c.last4);
    if (hit) return { account: hit, why: `${row.type === 'debit' ? 'Paid to' : 'Received from'} XXXX${c.last4}, which is your ${hit.bankName} account` };
  }
  if (c.upiId) {
    const hit = others.find((a) => a.upiId && a.upiId.trim().toLowerCase() === c.upiId);
    if (hit) return { account: hit, why: `${row.type === 'debit' ? 'Paid to' : 'Received from'} your UPI ID ${c.upiId}` };
  }
  if (c.isSelf) {
    // "To self" with no digits: obvious only when the user has exactly one other account
    return { account: others.length === 1 ? others[0] : null, why: 'The screen says it went to your own account' };
  }
  return null;
}

let seq = 0;
const newGroupKey = () => `g${Date.now().toString(36)}${(seq++).toString(36)}`;

export function pairTransfers(
  rows: ScanRow[],
  matches: Map<string, AccountMatch>,
  accounts: MatchAccount[],
  existing: ExistingRecord[],
): Map<string, TransferInfo> {
  const out = new Map<string, TransferInfo>();
  const banks = accounts.filter((a) => !a.isCash);
  const cash = accounts.find((a) => a.isCash) || null;
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const acctOf = (r: ScanRow) => matches.get(r.key)?.bankProfileId ?? null;

  // 1. Both sides in this upload
  type Cand = { d: ScanRow; c: ScanRow; score: number; evidence: string[] };
  const cands: Cand[] = [];
  const debits = rows.filter((r) => r.type === 'debit' && acctOf(r));
  const credits = rows.filter((r) => r.type === 'credit' && acctOf(r));
  for (const d of debits) {
    for (const c of credits) {
      const from = acctOf(d)!;
      const to = acctOf(c)!;
      if (from === to || Math.abs(d.amount - c.amount) >= 0.01) continue;
      const evidence: string[] = [];
      let score = 0;
      const dRef = d.referenceId ? String(d.referenceId).trim() : '';
      const cRef = c.referenceId ? String(c.referenceId).trim() : '';
      if (dRef && cRef) {
        if (dRef !== cRef) continue; // two different payments
        score += 100;
        evidence.push(`Both sides share reference …${dRef.slice(-4)}`);
      }
      const dSelf = ownCounterparty(d, from, banks);
      const cSelf = ownCounterparty(c, to, banks);
      if ((dSelf && (!dSelf.account || dSelf.account.id === to)) || (cSelf && (!cSelf.account || cSelf.account.id === from))) {
        score += 50;
        evidence.push((dSelf || cSelf)!.why);
      }
      const dMs = rowEpoch(d);
      const close = dMs != null && sameMoment(c, dMs);
      if (!close && score < 100) continue;
      if (close) evidence.push(d.time && c.time ? 'Same amount, minutes apart' : 'Same amount, same day');
      const plain = PLAIN_TRANSFER.has(String(d.category || '')) && PLAIN_TRANSFER.has(String(c.category || ''));
      if (score === 0 && !plain) continue; // e.g. a Swiggy payment and an unrelated refund
      if (score === 0) evidence.push('Two plain transfers between your accounts');
      cands.push({ d, c, score: score + (close ? 10 : 0), evidence });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  const used = new Set<string>();
  for (const { d, c, evidence } of cands) {
    if (used.has(d.key) || used.has(c.key)) continue;
    used.add(d.key);
    used.add(c.key);
    const groupKey = newGroupKey();
    out.set(d.key, { groupKey, kind: 'self', direction: 'out', otherAccountId: acctOf(c), otherRowKey: c.key, existingOther: null, createOther: false, evidence });
    out.set(c.key, { groupKey, kind: 'self', direction: 'in', otherAccountId: acctOf(d), otherRowKey: d.key, existingOther: null, createOther: false, evidence });
  }

  // 2. One side here; the other may already be saved
  for (const r of rows) {
    if (out.has(r.key)) continue;
    const own = acctOf(r);
    const ownAcct = own ? byId.get(own) : undefined;

    // ATM: bank → Cash. The wallet top-up adds the Cash side.
    if (r.type === 'debit' && ownAcct && !ownAcct.isCash && (CASH_WITHDRAWAL.has(String(r.category || '')) || r.paymentMode === 'atm')) {
      if (cash) {
        out.set(r.key, {
          groupKey: newGroupKey(),
          kind: 'atm',
          direction: 'out',
          otherAccountId: cash.id,
          otherRowKey: null,
          existingOther: null,
          createOther: false,
          evidence: ['ATM withdrawal: the cash goes into your Cash wallet'],
        });
      }
      continue;
    }

    const otherKind: 'debit' | 'credit' = r.type === 'debit' ? 'credit' : 'debit';
    const ref = r.referenceId ? String(r.referenceId).trim() : '';
    const self = ownCounterparty(r, own, banks);

    // The other side already saved in another of the user's accounts
    let linked: ExistingRecord | undefined;
    if (ref) {
      linked = existing.find(
        (e) => e.kind === otherKind && e.bankProfileId && e.bankProfileId !== own && e.referenceId === ref && Math.abs(e.amount - r.amount) < 0.01,
      );
    }
    if (!linked && self?.account) {
      linked = existing.find(
        (e) =>
          e.kind === otherKind &&
          e.bankProfileId === self.account!.id &&
          Math.abs(e.amount - r.amount) < 0.01 &&
          (ref && e.referenceId ? e.referenceId === ref : sameMoment(r, e.timestamp)),
      );
    }
    if (!linked && !self) continue;

    const evidence: string[] = [];
    if (self) evidence.push(self.why);
    if (linked) {
      const where = linked.bankProfileId ? byId.get(linked.bankProfileId) : undefined;
      evidence.push(`The ${otherKind === 'credit' ? 'money in' : 'money out'} is already saved in ${where ? short(where) : 'your other account'}`);
    }
    const otherAccountId = linked?.bankProfileId ?? self?.account?.id ?? null;
    out.set(r.key, {
      groupKey: newGroupKey(),
      kind: 'self',
      direction: r.type === 'debit' ? 'out' : 'in',
      otherAccountId,
      otherRowKey: null,
      existingOther: linked ? { id: linked.id, kind: linked.kind } : null,
      createOther: !linked && !!otherAccountId,
      evidence,
    });
  }
  return out;
}

// Re-checking older SMS income and spends with the current parser. Pure: the caller reads the
// inbox and the stores. This only finds the doubted rows; autoFixModel.ts decides which are
// removed on their own (with Undo) and which are flagged 'needs_review_counted' and asked about.

import { parseSMS, smsTemplateKey } from '../../services/smsParser';

/** Bump when the parser changes enough that old rows should be looked at again. */
// 2: doubted rows are fixed on their own where the answer is clear (autoFixModel.ts)
export const RECHECK_VERSION = 2;
/** Below this the parser isn't sure a credit is money in (same as the server's REVIEW_CONFIDENCE). */
export const RECHECK_CONFIDENCE = 0.7;

export interface InboxMessage {
  sender: string;
  body: string;
  /** When the SMS arrived (ms). */
  date: number;
}

export interface RecheckRow {
  id: string;
  amount: number | string;
  timestamp: number | string;
  category?: string | null;
  status?: string | null;
  isDeleted?: boolean;
  smsId?: string | null;
  contentId?: string | null;
}

/** Same hash as the catch-up scan and the phone's SmsParser.contentId. */
export function contentIdOf(body: string): string {
  const clean = (body || '').replace(/\s+/g, ' ').trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash << 5) - hash + clean.charCodeAt(i);
    hash |= 0;
  }
  return `sms_${Math.abs(hash)}`;
}

/** The SMS text mentions this amount ("1,500", "1500.00", "Rs.270.4"...). */
export function amountInText(body: string, amount: number): boolean {
  if (!(amount > 0)) return false;
  const numbers = (body || '').replace(/(\d),(?=\d)/g, '$1').match(/\d+(?:\.\d+)?/g) || [];
  return numbers.some((n) => Math.abs(parseFloat(n) - amount) < 0.005);
}

/** Categories that already keep a row out of Money in / Money out: nothing to ask. */
const ALREADY_OUT = /^(self_transfer|own_account|peer_|card_bill|cash_withdrawals)/;

export interface Doubt {
  rowId: string;
  ledger: 'income' | 'transaction';
  templateKey: string;
  /**
   * Why: the parser now ignores the SMS, reads it the other way round (a "debit" that is
   * money in, or a "credit" that is money out), or isn't sure it is money in.
   */
  reason: 'ignored' | 'not_credit' | 'not_debit' | 'low_confidence';
}

/** Which ledger an SMS row is in, from its id; null for rows not made from a bank SMS. */
const ledgerOf = (id: string): Doubt['ledger'] | null =>
  id.startsWith('income_sms_') ? 'income' : id.startsWith('tx_sms_') ? 'transaction' : null;

/**
 * Rows made from bank SMS (income_sms_ / tx_sms_ ids) that the current parser doubts. Each row
 * is matched to its message by SMS identity, else by time (2 s) and the amount in the text.
 * Rows already answered, flagged, deleted, or tagged out of the totals are left alone.
 * Spends are asked about only when the parser no longer reads them as money out at all:
 * a low score alone never hides a spend.
 */
export function findDoubtedRows(rows: readonly RecheckRow[], messages: readonly InboxMessage[]): Doubt[] {
  const byContent = new Map<string, InboxMessage>();
  for (const m of messages) byContent.set(contentIdOf(m.body), m);

  const out: Doubt[] = [];
  for (const row of rows) {
    if (!row || row.isDeleted) continue;
    const ledger = ledgerOf(String(row.id || ''));
    if (!ledger) continue;
    // Income has no status until it is flagged or answered; spends are 'cleared' as normal
    if (ledger === 'income' ? !!row.status : !!row.status && row.status !== 'cleared') continue;
    if (ALREADY_OUT.test(String(row.category || '').toLowerCase())) continue;

    const amount = Math.abs(Number(row.amount)) || 0;
    const ids = [row.contentId, row.smsId].filter((x): x is string => !!x && x.startsWith('sms_'));
    let msg = ids.map((id) => byContent.get(id)).find(Boolean);
    if (!msg) {
      const t = Number(row.timestamp) || 0;
      msg = messages.find((m) => Math.abs(m.date - t) <= 2000 && amountInText(m.body, amount));
    }
    if (!msg) continue;

    const parsed = parseSMS(msg.sender, msg.body);
    let reason: Doubt['reason'] | null;
    if (!parsed) reason = 'ignored';
    else if (ledger === 'transaction') reason = parsed.type !== 'debit' ? 'not_debit' : null;
    else reason = parsed.type !== 'credit' ? 'not_credit' : parsed.confidence < RECHECK_CONFIDENCE ? 'low_confidence' : null;
    if (reason) out.push({ rowId: row.id, ledger, templateKey: smsTemplateKey(msg.sender, msg.body), reason });
  }
  return out;
}

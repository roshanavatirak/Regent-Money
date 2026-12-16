/**
 * Writing to an existing transaction or income row, shared by SyncService, the self transfer
 * linker and maintenance scripts (scripts/backfill-transfers.js), which run outside Nest.
 *
 * Every UPDATE must raise row_version by exactly 1 (trigger finance.enforce_row_version_rules),
 * and row_version is bound into each encrypted field, so the row is decrypted and re-encrypted
 * under the next version in the same UPDATE. The row is locked while it changes and written
 * only if nobody changed it meanwhile.
 */
import { ServiceUnavailableException } from '@nestjs/common';
import type { FieldCipherService } from '../crypto/field-cipher.service';

/** Anything with query(): a TypeORM EntityManager inside a transaction, or a pg client adapter. */
export interface Queryable {
  query(sql: string, params?: any[]): Promise<any>;
}

export type Ledger = 'transactions' | 'income';

/** Plain columns a ledger row update can change (it re-encrypts the row under the next row_version). */
export interface LedgerRowChanges {
  category?: string;
  isDeleted?: boolean;
  transferGroupId?: string | null;
  counterAccountId?: string | null;
  transferOrigin?: 'observed' | 'mirrored' | null;
  smsId?: string;
  contentId?: string;
  /** Self transfers: a side the app added follows the edited side (re-encrypted with the row). */
  amount?: number;
  /** Merchant (transactions) or source (income), re-encrypted with the row. */
  text?: string;
  timestamp?: number;
  bankProfileId?: string | null;
  /** The bank email this row was also seen in (email reading). */
  emailId?: string;
  /** The payment-app notification this row was also seen in. */
  notifId?: string;
  /** Every app that announced it (markNotifSeen in sms-dedupe.util.ts). */
  notifSeen?: string;
  /** The amount is counted in the account's balance (isBalanceMoved in sms-dedupe.util.ts). */
  balanceMoved?: boolean;
  /** Already encrypted (encryptCounterparty): it is bound to the row id, not its version. */
  encCounterparty?: Buffer;
}

/** An UPDATE ... RETURNING result: TypeORM gives [rows, count] for UPDATE, pg gives the rows. */
const updatedOne = (res: any) =>
  Array.isArray(res) && (Array.isArray(res[0]) ? res[0].length > 0 : res.length > 0);

/**
 * Applies `changes` to one row of `ledger`. Returns false when the row doesn't exist (or isn't
 * this user's). Calls `unreadable` (which must throw) when its encrypted fields can't be read.
 */
export async function updateLedgerRowIn(
  m: Queryable,
  cipher: FieldCipherService,
  userId: string,
  ledger: Ledger,
  id: string,
  changes: LedgerRowChanges,
  unreadable: () => never,
): Promise<boolean> {
  const table = ledger === 'transactions' ? 'finance.transactions' : 'finance.income_records';
  const textCol = ledger === 'transactions' ? 'enc_merchant' : 'enc_source';
  const idxCol = ledger === 'transactions' ? 'merchant_idx' : 'source_idx';

  const [row] = await m.query(
    `SELECT id, row_version, enc_amount, ${textCol} AS enc_text, enc_note, amount
       FROM ${table} WHERE id = $1 AND user_id = $2 FOR UPDATE`,
    [id, userId],
  );
  if (!row) return false;
  const ver = BigInt(row.row_version ?? 1);

  let enc: { encAmount: Buffer; encText: Buffer | null; encNote: Buffer | null; idx: Buffer | null; rowVersion: bigint };
  if (row.enc_amount) {
    try {
      if (ledger === 'transactions') {
        const d = await cipher.decryptTransactionFields(userId, { id, encAmount: row.enc_amount, encMerchant: row.enc_text, encNote: row.enc_note, rowVersion: ver } as any);
        const e = await cipher.encryptTransactionFields(
          userId,
          id,
          { amount: changes.amount ?? d.amount, merchant: changes.text ?? d.merchant, note: d.note },
          ver,
        );
        enc = { encAmount: e.encAmount, encText: e.encMerchant, encNote: e.encNote, idx: e.merchantIdx, rowVersion: e.rowVersion };
      } else {
        const d = await cipher.decryptIncomeFields(userId, { id, encAmount: row.enc_amount, encSource: row.enc_text, encNote: row.enc_note, rowVersion: ver } as any);
        const e = await cipher.encryptIncomeFields(
          userId,
          id,
          { amount: changes.amount ?? d.amount, source: changes.text ?? d.source, note: d.note },
          ver,
        );
        enc = { encAmount: e.encAmount, encText: e.encSource, encNote: e.encNote, idx: e.sourceIdx, rowVersion: e.rowVersion };
      }
    } catch {
      return unreadable();
    }
  } else {
    // A legacy row with no encrypted copy: nothing is bound to its version
    enc = { encAmount: null as any, encText: null, encNote: null, idx: null, rowVersion: ver + 1n };
  }

  const sets: string[] = ['row_version = $3', 'updated_at = $4'];
  const params: any[] = [id, userId, enc.rowVersion.toString(), Date.now(), ver.toString()];
  if (row.enc_amount) {
    params.push(enc.encAmount, enc.encText, enc.encNote, enc.idx);
    sets.push(`enc_amount = $${params.length - 3}`, `${textCol} = $${params.length - 2}`, `enc_note = $${params.length - 1}`, `${idxCol} = $${params.length}`);
  }
  const set = (col: string, v: unknown) => {
    params.push(v);
    sets.push(`${col} = $${params.length}`);
  };
  if (changes.category !== undefined) set('category', changes.category);
  if (changes.isDeleted !== undefined) set('is_deleted', changes.isDeleted);
  if (changes.transferGroupId !== undefined) set('transfer_group_id', changes.transferGroupId);
  if (changes.counterAccountId !== undefined) set('counter_account_id', changes.counterAccountId);
  if (changes.transferOrigin !== undefined) set('transfer_origin', changes.transferOrigin);
  if (changes.smsId !== undefined) set('sms_id', changes.smsId);
  if (changes.contentId !== undefined) set('content_id', changes.contentId);
  if (changes.timestamp !== undefined) set('timestamp', changes.timestamp);
  if (changes.bankProfileId !== undefined) set('bank_profile_id', changes.bankProfileId);
  if (changes.emailId !== undefined) set('email_id', changes.emailId);
  if (changes.notifId !== undefined) set('notif_id', changes.notifId);
  if (changes.notifSeen !== undefined) set('notif_seen', changes.notifSeen);
  if (changes.balanceMoved !== undefined) set('balance_moved', changes.balanceMoved);
  if (changes.encCounterparty !== undefined) set('enc_counterparty', changes.encCounterparty);
  if (!row.enc_amount) {
    // Legacy plaintext row: the new amount / text go in the plain columns
    if (changes.amount !== undefined) set('amount', changes.amount);
    if (changes.text !== undefined) set(ledger === 'transactions' ? 'merchant' : 'source', changes.text);
  }

  const res = await m.query(
    `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2 AND row_version = $5 RETURNING 1`,
    params,
  );
  if (!updatedOne(res)) {
    throw new ServiceUnavailableException('This entry changed while it was being saved. Please try again.');
  }
  return true;
}

/** Adds `delta` to an account's balance (inside the caller's transaction). */
export async function adjustBankBalanceIn(m: Queryable, userId: string, bankProfileId: string, delta: number) {
  if (!bankProfileId || !Number.isFinite(delta) || delta === 0) return;
  const now = Date.now();
  await m.query(
    `UPDATE core.bank_profiles
       SET current_balance = ROUND((COALESCE(current_balance, 0) + $3)::numeric, 2),
           last_sync_timestamp = $4,
           updated_at = $4
     WHERE id = $1 AND user_id = $2 AND is_deleted = false`,
    [bankProfileId, userId, delta, now],
  );
}

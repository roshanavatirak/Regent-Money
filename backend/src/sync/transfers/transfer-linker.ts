/**
 * Self transfers: the database side of linking (rules in transfer-rules.ts, plan in
 * docs/plans/self-transfer-linking.md).
 *
 * After a row is saved, linkRows() checks whether it is one side of a transfer between the
 * user's own accounts and, if so:
 *  - links it to the other side when that is already saved (both rows locked, both re-encrypted
 *    under their next row_version through updateLedgerRowWith), or
 *  - adds the other side ('mirrored') when the other account is known and nothing is saved
 *    there yet, moving that account's balance.
 * adoptMirror() lets a newly seen row (the other bank's SMS arriving later) fill in a side the
 * app added, instead of saving it a second time.
 *
 * Every step is best effort: a failure is logged and never fails the save that triggered it.
 * Turned on with TRANSFER_LINKER=on.
 */
import { randomBytes } from 'crypto';
import { FieldCipherService } from '../../crypto/field-cipher.service';
import { categoryForTransaction } from '../../ai/category-engine';
import type { LedgerRowChanges, Queryable } from '../ledger-row';
import { DeleteScope, fallbackTag, LegState, OtherLegPlan, planOtherLeg } from './transfer-lifecycle';
import {
  findMirrorToAdopt,
  LegKind,
  LegRow,
  OwnAccount,
  pickOtherLeg,
  SAME_REFERENCE_WINDOW_MS,
  TransferOrigin,
  transferSignal,
} from './transfer-rules';

type Ledger = 'transactions' | 'income';

export interface TransferLinkerDeps {
  /** A TypeORM DataSource, or the same two methods over a pg client (maintenance scripts). */
  dataSource: Queryable & { transaction<T>(run: (m: Queryable) => Promise<T>): Promise<T> };
  fieldCipher: FieldCipherService;
  updateLedgerRowWith: (m: Queryable, userId: string, ledger: Ledger, id: string, changes: LedgerRowChanges) => Promise<boolean>;
  adjustBankBalance: (m: Queryable, userId: string, bankProfileId: string, delta: number) => Promise<void>;
  logger: { log: (msg: string) => void; warn: (msg: string) => void };
  /** Data Health: what happened to each row (not called on a dry run). */
  onEvent?: (event: 'linked' | 'mirrored' | 'adopted' | 'ambiguous' | 'unpaired' | 'failed') => void;
}

export type LinkOutcome = 'linked' | 'mirrored' | 'ambiguous' | 'unpaired' | 'skipped';

export const transferLinkerEnabled = () => (process.env.TRANSFER_LINKER || '').trim().toLowerCase() === 'on';

const tableOf = (l: Ledger) => (l === 'transactions' ? 'finance.transactions' : 'finance.income_records');
const textColOf = (l: Ledger) => (l === 'transactions' ? 'enc_merchant' : 'enc_source');
const ledgerOf = (k: LegKind): Ledger => (k === 'debit' ? 'transactions' : 'income');
const kindOf = (l: Ledger): LegKind => (l === 'transactions' ? 'debit' : 'credit');

interface AccountRow extends OwnAccount {
  bankName: string;
}

const accountLabel = (a: AccountRow) =>
  a.isCash ? 'Cash' : a.accountNumberSuffix ? `${a.bankName} ••${String(a.accountNumberSuffix).replace(/\D/g, '').slice(-4)}` : a.bankName;

export class TransferLinker {
  constructor(private readonly deps: TransferLinkerDeps) {}

  /** Links (or adds the other side of) each saved row that is one side of a self transfer. */
  async linkRows(
    userId: string,
    ledger: Ledger,
    ids: string[],
    /** Backfill: dryRun reports what would happen and writes nothing; it runs whatever the switch. */
    opts: { dryRun?: boolean; ignoreSwitch?: boolean } = {},
  ): Promise<Record<string, LinkOutcome>> {
    const out: Record<string, LinkOutcome> = {};
    if ((!transferLinkerEnabled() && !opts.ignoreSwitch) || ids.length === 0) return out;
    let accounts: AccountRow[];
    try {
      accounts = await this.loadAccounts(userId);
    } catch (e: any) {
      this.deps.logger.warn(`Transfer linker: accounts not loaded for ${userId}: ${e?.message || e}`);
      return out;
    }
    if (accounts.length < 2) return out;
    for (const id of ids) {
      try {
        out[id] = await this.linkOne(userId, ledger, id, accounts, undefined, opts.dryRun);
        if (!opts.dryRun && out[id] !== 'skipped') this.deps.onEvent?.(out[id] as Exclude<LinkOutcome, 'skipped'>);
      } catch (e: any) {
        out[id] = 'skipped';
        if (!opts.dryRun) this.deps.onEvent?.('failed');
        this.deps.logger.warn(`Transfer linker: ${ledger} row ${id} not linked: ${e?.message || e}`);
      }
    }
    return out;
  }

  /**
   * The mirrored side (added by the app) that an incoming row really is, upgraded in place:
   * it takes the incoming SMS identity and becomes 'observed'. Returns its id, or null when
   * there is none, in which case the caller saves the incoming row as usual.
   */
  async adoptMirror(
    userId: string,
    ledger: Ledger,
    incoming: { amount: number; timestamp: number; bankProfileId: string | null; smsId?: string | null; contentId?: string | null; referenceId?: string | null },
  ): Promise<string | null> {
    if (!transferLinkerEnabled() || !incoming.bankProfileId) return null;
    try {
      const rows = await this.loadLegs(
        userId,
        ledger,
        `bank_profile_id = $2 AND transfer_origin = 'mirrored' AND is_deleted = false
           AND timestamp BETWEEN $3 AND $4`,
        [incoming.bankProfileId, incoming.timestamp - SAME_REFERENCE_WINDOW_MS, incoming.timestamp + SAME_REFERENCE_WINDOW_MS],
      );
      const mirror = findMirrorToAdopt(
        { id: '', kind: kindOf(ledger), amount: incoming.amount, timestamp: incoming.timestamp, bankProfileId: incoming.bankProfileId, referenceId: incoming.referenceId ?? null },
        rows,
      );
      if (!mirror) return null;
      const changes: LedgerRowChanges = { transferOrigin: 'observed' };
      if (incoming.smsId) changes.smsId = incoming.smsId;
      if (incoming.contentId) changes.contentId = incoming.contentId;
      await this.deps.dataSource.transaction((m) => this.deps.updateLedgerRowWith(m, userId, ledger, mirror.id, changes));
      this.deps.logger.log(`Transfer linker: ${ledger} row ${mirror.id} adopted by a newly seen entry`);
      this.deps.onEvent?.('adopted');
      return mirror.id;
    } catch (e: any) {
      this.deps.logger.warn(`Transfer linker: adopt failed for ${userId}: ${e?.message || e}`);
      this.deps.onEvent?.('failed');
      return null;
    }
  }

  /**
   * "Link account" / "change the other account": the user names the account the money went
   * to or came from. Links the saved entry there, or adds that side. Runs whatever the switch.
   */
  async linkToAccount(userId: string, ledger: Ledger, id: string, accountId: string): Promise<LinkOutcome> {
    const accounts = await this.loadAccounts(userId);
    return this.linkOne(userId, ledger, id, accounts, accountId);
  }

  /**
   * After one side of a transfer changed, inside the same database transaction: brings the
   * other side in line (transfer-lifecycle.ts has the table). `before` is the edited row as it
   * was, `after` as it is now; `deleteScope` comes with a delete.
   */
  async keepOtherSideTrue(
    m: Queryable,
    userId: string,
    ledger: Ledger,
    id: string,
    before: LegState & { transferGroupId: string | null; transferOrigin: TransferOrigin | null },
    after: LegState,
    deleteScope?: DeleteScope,
  ): Promise<OtherLegPlan | null> {
    if (!before.transferGroupId) return null;
    const otherLedger: Ledger = ledger === 'transactions' ? 'income' : 'transactions';
    const [o] = await m.query(
      `SELECT id, bank_profile_id, transfer_origin, is_deleted, status, row_version, amount,
              enc_amount, ${textColOf(otherLedger)} AS enc_text, enc_note, ${otherLedger === 'transactions' ? 'merchant' : 'source'} AS text_field
         FROM ${tableOf(otherLedger)}
        WHERE user_id = $1 AND transfer_group_id = $2 AND id <> $3 AND is_deleted = false
        ORDER BY id LIMIT 1 FOR UPDATE`,
      [userId, before.transferGroupId, id],
    );
    if (!o) return null; // the other side is gone already: nothing to keep in line

    const other = await this.readRow(userId, otherLedger, o);
    const plan = planOtherLeg({
      before,
      after,
      otherOrigin: o.transfer_origin ?? null,
      otherBankProfileId: o.bank_profile_id ?? null,
      deleteScope,
    });
    const otherSign = otherLedger === 'income' ? 1 : -1; // what the other side does to its account
    const counted = !(otherLedger === 'income' && o.status === 'needs_review');
    const cents = (n: number) => Math.round(n * 100) / 100;

    // This side leaves the transfer (unless it was deleted: a deleted row keeps its history)
    const releaseThisSide = async () => {
      if (after.isDeleted) return;
      await this.deps.updateLedgerRowWith(m, userId, ledger, id, {
        transferGroupId: null,
        counterAccountId: null,
        // The user changed a side the app added: it's theirs now
        ...(before.transferOrigin === 'mirrored' ? { transferOrigin: 'observed' as const } : {}),
      });
    };

    if (plan.other === 'delete') {
      await this.deps.updateLedgerRowWith(m, userId, otherLedger, o.id, { isDeleted: true });
      if (counted && o.bank_profile_id) await this.deps.adjustBankBalance(m, userId, o.bank_profile_id, cents(-otherSign * other.amount));
      await releaseThisSide();
    } else if (plan.other === 'unlink') {
      const changes: LedgerRowChanges = { transferGroupId: null, counterAccountId: null };
      if (plan.retag) {
        const tag = categoryForTransaction({ merchant: other.text || '', type: otherLedger === 'income' ? 'credit' : 'debit' }).category;
        changes.category = !tag || tag === 'self_transfer' ? fallbackTag(otherLedger === 'income' ? 'credit' : 'debit') : tag;
      }
      await this.deps.updateLedgerRowWith(m, userId, otherLedger, o.id, changes);
      await releaseThisSide();
    } else {
      const changes: LedgerRowChanges = {};
      if (plan.follow?.amount !== undefined) changes.amount = plan.follow.amount;
      if (plan.follow?.timestamp !== undefined) changes.timestamp = plan.follow.timestamp;
      if (plan.counterAccountId) {
        changes.counterAccountId = plan.counterAccountId;
        if (o.transfer_origin === 'mirrored') {
          const [acct] = (await this.loadAccounts(userId)).filter((a) => a.id === plan.counterAccountId);
          if (acct) changes.text = otherLedger === 'income' ? `From ${accountLabel(acct)}` : `To ${accountLabel(acct)}`;
        }
      }
      if (Object.keys(changes).length === 0) return plan;
      await this.deps.updateLedgerRowWith(m, userId, otherLedger, o.id, changes);
      if (changes.amount !== undefined && counted && o.bank_profile_id) {
        await this.deps.adjustBankBalance(m, userId, o.bank_profile_id, cents(otherSign * (changes.amount - other.amount)));
      }
    }
    this.deps.logger.log(`Transfer linker: ${ledger} ${id} changed; other side ${o.id}: ${plan.other}`);
    return plan;
  }

  /**
   * "Change the other account" on a linked transfer. A side the app added moves (balances
   * corrected on both accounts); a seen side is unlinked, then the entry is linked or given a
   * new side in the chosen account.
   */
  async moveOtherSide(userId: string, ledger: Ledger, id: string, accountId: string): Promise<LinkOutcome> {
    const accounts = await this.loadAccounts(userId);
    const target = accounts.find((a) => a.id === accountId);
    if (!target) throw new Error('unknown_account');
    const otherLedger: Ledger = ledger === 'transactions' ? 'income' : 'transactions';

    const next = await this.deps.dataSource.transaction(async (m) => {
      const [r] = await m.query(
        `SELECT id, bank_profile_id, transfer_group_id, is_deleted FROM ${tableOf(ledger)} WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [id, userId],
      );
      if (!r || r.is_deleted) throw new Error('not_found');
      if (r.bank_profile_id === accountId) throw new Error('same_account');
      if (!r.transfer_group_id) return 'link' as const;
      const [o] = await m.query(
        `SELECT id, bank_profile_id, transfer_origin, status, row_version, amount, enc_amount,
                ${textColOf(otherLedger)} AS enc_text, enc_note, ${otherLedger === 'transactions' ? 'merchant' : 'source'} AS text_field
           FROM ${tableOf(otherLedger)}
          WHERE user_id = $1 AND transfer_group_id = $2 AND is_deleted = false LIMIT 1 FOR UPDATE`,
        [userId, r.transfer_group_id],
      );
      if (!o) {
        await this.deps.updateLedgerRowWith(m, userId, ledger, id, { transferGroupId: null, counterAccountId: null });
        return 'link' as const;
      }
      if (o.bank_profile_id === accountId) return 'done' as const;
      if (o.transfer_origin === 'mirrored') {
        const other = await this.readRow(userId, otherLedger, o);
        await this.deps.updateLedgerRowWith(m, userId, otherLedger, o.id, { bankProfileId: accountId });
        const sign = otherLedger === 'income' ? 1 : -1;
        const counted = !(otherLedger === 'income' && o.status === 'needs_review');
        if (counted && o.bank_profile_id) await this.deps.adjustBankBalance(m, userId, o.bank_profile_id, -sign * other.amount);
        if (counted) await this.deps.adjustBankBalance(m, userId, accountId, sign * other.amount);
        await this.deps.updateLedgerRowWith(m, userId, ledger, id, { counterAccountId: accountId });
        return 'done' as const;
      }
      // A seen side stays where it is, on its own
      await this.deps.updateLedgerRowWith(m, userId, otherLedger, o.id, { transferGroupId: null, counterAccountId: null });
      await this.deps.updateLedgerRowWith(m, userId, ledger, id, { transferGroupId: null, counterAccountId: null });
      return 'link' as const;
    });
    if (next === 'done') return 'linked';
    return this.linkOne(userId, ledger, id, accounts, accountId);
  }

  /** Amount and text of a locked row, from its encrypted copy or the legacy plain columns. */
  private async readRow(userId: string, ledger: Ledger, r: any): Promise<{ amount: number; text: string | null }> {
    if (!r.enc_amount) return { amount: Math.abs(Number(r.amount) || 0), text: r.text_field ?? null };
    const rowVersion = BigInt(String(r.row_version ?? 1));
    const d: any =
      ledger === 'transactions'
        ? await this.deps.fieldCipher.decryptTransactionFields(userId, { id: r.id, encAmount: r.enc_amount, encMerchant: r.enc_text, encNote: r.enc_note, rowVersion } as any)
        : await this.deps.fieldCipher.decryptIncomeFields(userId, { id: r.id, encAmount: r.enc_amount, encSource: r.enc_text, encNote: r.enc_note, rowVersion } as any);
    return { amount: Math.abs(Number(d.amount) || 0), text: (ledger === 'transactions' ? d.merchant : d.source) ?? null };
  }

  private async linkOne(
    userId: string,
    ledger: Ledger,
    id: string,
    accounts: AccountRow[],
    /** The user named the other account: no guessing whether it's a transfer, and only there. */
    chosenAccountId?: string,
    dryRun = false,
  ): Promise<LinkOutcome> {
    const [row] = await this.loadLegs(userId, ledger, `id = $2`, [id]);
    if (!row || row.isDeleted || row.transferGroupId || !row.bankProfileId) return 'skipped';
    const own = accounts.find((a) => a.id === row.bankProfileId);
    if (!own || own.isCash) return 'skipped'; // bank → Cash is the ATM top-up's job

    const signal = chosenAccountId ? { isTransfer: true, otherAccountId: chosenAccountId } : transferSignal(row, accounts);
    if (!signal.isTransfer) return 'skipped';

    const otherLedger = ledgerOf(row.kind === 'debit' ? 'credit' : 'debit');
    const candidates = await this.loadLegs(
      userId,
      otherLedger,
      `bank_profile_id IS NOT NULL AND bank_profile_id <> $2 AND transfer_group_id IS NULL AND is_deleted = false
         AND timestamp BETWEEN $3 AND $4`,
      [row.bankProfileId, row.timestamp - SAME_REFERENCE_WINDOW_MS, row.timestamp + SAME_REFERENCE_WINDOW_MS],
    );
    const pick = pickOtherLeg(row, candidates, accounts, signal.otherAccountId);
    if (pick.kind === 'ambiguous') return 'ambiguous';
    if (dryRun) {
      if (pick.kind === 'match') return 'linked';
      const target = signal.otherAccountId ? accounts.find((a) => a.id === signal.otherAccountId) : undefined;
      return target && !target.isCash ? 'mirrored' : 'unpaired';
    }

    const groupId = `xfer_${randomBytes(9).toString('hex')}`;
    if (pick.kind === 'match') {
      const other = pick.row;
      return this.deps.dataSource.transaction(async (m) => {
        // Lock both, then check nobody linked either meanwhile
        const [a] = await m.query(`SELECT transfer_group_id, is_deleted FROM ${tableOf(ledger)} WHERE id = $1 AND user_id = $2 FOR UPDATE`, [row.id, userId]);
        const [b] = await m.query(`SELECT transfer_group_id, is_deleted FROM ${tableOf(otherLedger)} WHERE id = $1 AND user_id = $2 FOR UPDATE`, [other.id, userId]);
        if (!a || !b || a.transfer_group_id || b.transfer_group_id || a.is_deleted || b.is_deleted) return 'skipped' as const;
        await this.deps.updateLedgerRowWith(m, userId, ledger, row.id, {
          category: 'self_transfer',
          transferGroupId: groupId,
          counterAccountId: other.bankProfileId,
          transferOrigin: row.transferOrigin ?? 'observed',
        });
        await this.deps.updateLedgerRowWith(m, userId, otherLedger, other.id, {
          category: 'self_transfer',
          transferGroupId: groupId,
          counterAccountId: row.bankProfileId,
          transferOrigin: other.transferOrigin ?? 'observed',
        });
        this.deps.logger.log(`Transfer linker: linked ${ledger} ${row.id} with ${otherLedger} ${other.id} (${pick.evidence.join(', ')})`);
        return 'linked' as const;
      });
    }

    // Nothing saved on the other side: add it when we know which account it is
    const otherAccount = signal.otherAccountId ? accounts.find((a) => a.id === signal.otherAccountId) : undefined;
    if (!otherAccount || otherAccount.isCash) return 'unpaired';
    return this.addMirror(userId, row, ledger, own, otherAccount, groupId);
  }

  private async addMirror(
    userId: string,
    row: LegRow,
    ledger: Ledger,
    own: AccountRow,
    other: AccountRow,
    groupId: string,
  ): Promise<LinkOutcome> {
    const mirrorLedger: Ledger = ledger === 'transactions' ? 'income' : 'transactions';
    const mirrorId = `${mirrorLedger === 'income' ? 'income_xfer_' : 'tx_xfer_'}${randomBytes(6).toString('hex')}`;
    // Named after the account the money came from / went to (the screens will build this from
    // counter_account_id; until then the row carries it as its text)
    const label = mirrorLedger === 'income' ? `From ${accountLabel(own)}` : `To ${accountLabel(own)}`;
    const now = Date.now();

    return this.deps.dataSource.transaction(async (m) => {
      const [a] = await m.query(`SELECT transfer_group_id, is_deleted FROM ${tableOf(ledger)} WHERE id = $1 AND user_id = $2 FOR UPDATE`, [row.id, userId]);
      if (!a || a.transfer_group_id || a.is_deleted) return 'skipped' as const;

      if (mirrorLedger === 'income') {
        const enc = await this.deps.fieldCipher.encryptIncomeFields(userId, mirrorId, { amount: row.amount, source: label });
        await m.query(
          `INSERT INTO finance.income_records
             (id, user_id, amount, source, category, timestamp, bank_profile_id, sms_id, updated_at, is_deleted,
              enc_amount, enc_source, source_idx, row_version, transfer_group_id, counter_account_id, transfer_origin)
           VALUES ($1,$2,NULL,NULL,'self_transfer',$3,$4,NULL,$5,false,$6,$7,$8,1,$9,$10,'mirrored')`,
          [mirrorId, userId, row.timestamp, other.id, now, enc.encAmount, enc.encSource, enc.sourceIdx, groupId, own.id],
        );
      } else {
        const enc = await this.deps.fieldCipher.encryptTransactionFields(userId, mirrorId, { amount: row.amount, merchant: label });
        await m.query(
          `INSERT INTO finance.transactions
             (id, user_id, amount, merchant, category, timestamp, bank_profile_id, sms_id, status, is_anomaly, updated_at, is_deleted,
              enc_amount, enc_merchant, merchant_idx, row_version, transfer_group_id, counter_account_id, transfer_origin)
           VALUES ($1,$2,NULL,NULL,'self_transfer',$3,$4,NULL,'cleared',false,$5,false,$6,$7,$8,1,$9,$10,'mirrored')`,
          [mirrorId, userId, row.timestamp, other.id, now, enc.encAmount, enc.encMerchant, enc.merchantIdx, groupId, own.id],
        );
      }
      await this.deps.updateLedgerRowWith(m, userId, ledger, row.id, {
        category: 'self_transfer',
        transferGroupId: groupId,
        counterAccountId: other.id,
        transferOrigin: row.transferOrigin ?? 'observed',
      });
      await this.deps.adjustBankBalance(m, userId, other.id, mirrorLedger === 'income' ? row.amount : -row.amount);
      this.deps.logger.log(`Transfer linker: added ${mirrorLedger} ${mirrorId} as the other side of ${ledger} ${row.id}`);
      return 'mirrored' as const;
    });
  }

  private async loadAccounts(userId: string): Promise<AccountRow[]> {
    const rows = await this.deps.dataSource.query(
      `SELECT id, bank_name, account_number_suffix, upi_id, account_type
         FROM core.bank_profiles WHERE user_id = $1 AND is_deleted = false`,
      [userId],
    );
    return (rows || []).map((r: any) => ({
      id: r.id,
      bankName: r.bank_name || 'Bank',
      accountNumberSuffix: r.account_number_suffix ?? null,
      upiId: r.upi_id ?? null,
      isCash: String(r.account_type || '').toLowerCase() === 'cash' || String(r.id).startsWith('cash_'),
    }));
  }

  /** Rows of one ledger matching `where` ($1 is the user), with amounts and counterparties read. */
  private async loadLegs(userId: string, ledger: Ledger, where: string, params: any[]): Promise<LegRow[]> {
    const rows = await this.deps.dataSource.query(
      `SELECT id, amount, timestamp, bank_profile_id, category, transfer_group_id, transfer_origin, sms_id,
              is_deleted, row_version, enc_amount, ${textColOf(ledger)} AS enc_text, enc_note, enc_counterparty
         FROM ${tableOf(ledger)} WHERE user_id = $1 AND ${where}`,
      [userId, ...params],
    );
    const legs: LegRow[] = [];
    for (const r of rows || []) {
      let amount = r.amount != null ? Math.abs(Number(r.amount)) : NaN;
      if (r.enc_amount) {
        try {
          const rowVersion = BigInt(String(r.row_version ?? 1));
          const d =
            ledger === 'transactions'
              ? await this.deps.fieldCipher.decryptTransactionFields(userId, { id: r.id, encAmount: r.enc_amount, encMerchant: r.enc_text, encNote: r.enc_note, rowVersion } as any)
              : await this.deps.fieldCipher.decryptIncomeFields(userId, { id: r.id, encAmount: r.enc_amount, encSource: r.enc_text, encNote: r.enc_note, rowVersion } as any);
          amount = Math.abs(Number(d.amount));
        } catch {
          continue; // unreadable rows are never linked
        }
      }
      if (!Number.isFinite(amount)) continue;
      const counterpartyKey = r.enc_counterparty
        ? await this.deps.fieldCipher.decryptCounterparty(userId, ledger, r.id, r.enc_counterparty)
        : undefined;
      const smsId: string = r.sms_id || '';
      legs.push({
        id: r.id,
        kind: kindOf(ledger),
        amount,
        timestamp: Number(r.timestamp),
        bankProfileId: r.bank_profile_id ?? null,
        category: r.category ?? null,
        transferGroupId: r.transfer_group_id ?? null,
        transferOrigin: r.transfer_origin ?? null,
        referenceId: smsId.startsWith('ref_') ? smsId.slice(4) : null,
        counterpartyKey: counterpartyKey ?? null,
        isDeleted: !!r.is_deleted,
      });
    }
    return legs;
  }
}

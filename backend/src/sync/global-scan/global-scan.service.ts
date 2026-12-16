import { BadRequestException, HttpException, Injectable, Logger, OnModuleInit, Optional, ServiceUnavailableException } from '@nestjs/common';
import { DataHealthService } from '../../health/data-health.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, In, Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { AiService, OcrTransactionExtracted } from '../../ai/ai.service';
import { FieldCipherService } from '../../crypto/field-cipher.service';
import { SyncService } from '../sync.service';
import { BankProfile } from '../entities/bank-profile.entity';
import { Transaction } from '../entities/transaction.entity';
import { IncomeRecord } from '../entities/income-record.entity';
import { UserMerchantTag } from '../entities/user-merchant-tag.entity';
import { ScanAccountRule } from '../entities/scan-account-rule.entity';
import { GlobalSyncDto } from '../dto/global-scan.dto';
import { OcrSyncTransactionDto } from '../dto/ocr-sync.dto';
import {
  AccountMatch,
  ExistingRecord,
  FileContext,
  HistoryEntry,
  MatchAccount,
  ScanRow,
  findDuplicates,
  isCashAccount,
  matchAccount,
  normalizeMerchant,
  rowEpoch,
} from './account-matcher';
import { TransferInfo, pairTransfers } from './transfer-pairing';
import { isPfAccount } from '../pf/pf.util';
import type { DuplicateLevel } from '../duplicate-match';
import { isCreditCardAccount } from '../credit-card.util';

export type GlobalScanKind = 'screenshot' | 'statement' | 'diary';
export const MAX_GLOBAL_FILES = 5;

export interface GlobalScanFile {
  buffer: Buffer;
  mimetype: string;
}

export interface GlobalScanRowResult {
  key: string;
  fileIndex: number;
  type: 'debit' | 'credit';
  amount: number;
  date: string;
  time: string | null;
  merchant: string;
  category: string;
  referenceId: string | null;
  balanceAfter: number | null;
  paymentMode: string;
  uncertain: string[];
  match: AccountMatch;
  /** Already saved, or maybe (SMS or an earlier upload): the app starts it unticked and shows the saved one. */
  duplicateOf: {
    id: string;
    kind: 'debit' | 'credit';
    level: DuplicateLevel;
    name: string;
    amount: number;
    timestamp: number;
    bankProfileId: string | null;
    transfer: boolean;
  } | null;
  transfer: TransferInfo | null;
}

export interface GlobalScanResult {
  files: Array<{ fileIndex: number; ok: boolean; sourceType: string | null; statementAccount: FileContext['statementAccount']; error: string | null }>;
  rows: GlobalScanRowResult[];
}

/** Account number after a label in raw statement text, for the statement header (last 4 only). */
const HEADER_ACCOUNT = /(?:A\/c(?:\s*No\.?)?|Account(?:\s*(?:Number|No\.?))?|Acc\s*No\.?)\s*[:#-]?\s*([0-9Xx*]{6,22})/i;

const EXISTING_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 300;

const refOf = (smsId: string | null | undefined) =>
  smsId && smsId.startsWith('ref_') ? smsId.slice(4) : null;

/**
 * Global scan: screenshots, a statement or a diary page with no account chosen first.
 * `scan` reads the files and says, per row, which account it belongs to, whether it is
 * already saved, and whether it is one side of a self transfer. Nothing is saved until the
 * user confirms on the review screen and the app calls `save`.
 */
@Injectable()
export class GlobalScanService implements OnModuleInit {
  private readonly logger = new Logger(GlobalScanService.name);

  constructor(
    @InjectRepository(BankProfile) private readonly bankRepo: Repository<BankProfile>,
    @InjectRepository(Transaction) private readonly txRepo: Repository<Transaction>,
    @InjectRepository(IncomeRecord) private readonly incomeRepo: Repository<IncomeRecord>,
    @InjectRepository(UserMerchantTag) private readonly tagRepo: Repository<UserMerchantTag>,
    @InjectRepository(ScanAccountRule) private readonly ruleRepo: Repository<ScanAccountRule>,
    private readonly dataSource: DataSource,
    private readonly aiService: AiService,
    private readonly syncService: SyncService,
    private readonly fieldCipher: FieldCipherService,
    @Optional() private readonly dataHealth?: DataHealthService,
  ) {}

  /** Same schema as migration 1730000014000, for servers that don't run migrations. */
  async onModuleInit() {
    try {
      for (const table of ['finance.transactions', 'finance.income_records']) {
        await this.dataSource.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS transfer_group_id TEXT`);
      }
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS finance.scan_account_rules (
          id TEXT PRIMARY KEY,
          user_id UUID NOT NULL,
          merchant_normalized TEXT NOT NULL,
          bank_profile_id TEXT NOT NULL,
          updated_at BIGINT NOT NULL,
          CONSTRAINT uq_scan_account_rules_user_merchant UNIQUE (user_id, merchant_normalized)
        )
      `);
    } catch (err: any) {
      this.logger.warn(`Global scan schema check failed: ${err?.message || err}`);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Scan                                                                */
  /* ------------------------------------------------------------------ */

  async scan(
    userId: string,
    files: GlobalScanFile[],
    opts: { kind: GlobalScanKind; password?: string; forcedAccountId?: string | null },
  ): Promise<GlobalScanResult> {
    if (!files.length) throw new BadRequestException('Add at least one file to scan.');
    if (files.length > MAX_GLOBAL_FILES) throw new BadRequestException(`You can scan up to ${MAX_GLOBAL_FILES} files at once.`);

    const accounts = await this.loadAccounts(userId);
    if (!accounts.length) throw new BadRequestException('Add a bank account or your cash wallet first.');
    const forcedAccountId = opts.forcedAccountId || null;
    if (forcedAccountId && !accounts.some((a) => a.id === forcedAccountId)) {
      throw new BadRequestException('Bank account profile not found.');
    }

    // All files at once, so five screenshots take about as long as one
    const results = await Promise.all(
      files.map((f, i) =>
        this.readFile(f, opts).then(
          (r) => ({ i, ...r }),
          (err: any) => {
            // A locked PDF: the app shows the password sheet and sends it again
            if (err instanceof HttpException && /PASSWORD/.test(JSON.stringify(err.getResponse()))) throw err;
            return { i, ok: false, ctx: {} as FileContext, txs: [] as OcrTransactionExtracted[], error: err?.message || 'Couldn’t read this file.' };
          },
        ),
      ),
    );

    const userTags = await this.tagRepo.find({ where: { userId } }).catch(() => []);
    const rows: ScanRow[] = [];
    const fileCtx = new Map<number, FileContext>();
    for (const r of results) {
      fileCtx.set(r.i, r.ctx);
      let j = 0;
      for (const t of r.txs) {
        const amount = Math.abs(Number(t.amount));
        if (!Number.isFinite(amount) || amount <= 0) continue;
        const type = t.type === 'credit' ? 'credit' : 'debit';
        const merchant = String(t.merchant || '').trim() || (type === 'credit' ? 'Money received' : 'Payment');
        rows.push({
          key: `f${r.i}r${j++}`,
          fileIndex: r.i,
          type,
          amount: Math.round(amount * 100) / 100,
          date: String(t.date || ''),
          time: t.time || null,
          merchant,
          category: await this.syncService.scanCategory({ merchant, category: t.category, type }, userId, userTags),
          referenceId: t.referenceId ? String(t.referenceId).trim() : null,
          balanceAfter: t.balanceAfter ?? null,
          account: t.account,
          counterparty: t.counterparty,
          paymentMode: t.paymentMode,
          uncertain: t.uncertain || [],
        });
      }
    }

    const [rules, history, existing] = await Promise.all([
      this.ruleRepo.find({ where: { userId } }).catch(() => []),
      this.loadHistory(userId),
      this.loadExisting(userId, rows),
    ]);

    const matches = new Map<string, AccountMatch>();
    for (const row of rows) {
      matches.set(row.key, matchAccount(row, fileCtx.get(row.fileIndex) || {}, { accounts, rules, history, forcedAccountId }));
    }
    const transfers = pairTransfers(rows, matches, accounts, existing);
    const duplicates = findDuplicates(
      rows,
      (r) => matches.get(r.key)?.bankProfileId ?? null,
      (r) => transfers.get(r.key)?.kind === 'self',
      existing,
    );

    return {
      files: results.map((r) => ({
        fileIndex: r.i,
        ok: r.ok,
        sourceType: r.ctx.sourceType ?? null,
        statementAccount: r.ctx.statementAccount ?? null,
        error: r.error,
      })),
      rows: rows.map((row) => {
        const match = matches.get(row.key)!;
        const dup = duplicates.get(row.key);
        return {
          key: row.key,
          fileIndex: row.fileIndex,
          type: row.type,
          amount: row.amount,
          date: row.date,
          time: row.time ?? null,
          merchant: row.merchant,
          category: transfers.get(row.key)?.kind === 'self' ? 'self_transfer' : row.category || 'miscellaneous',
          referenceId: row.referenceId ?? null,
          balanceAfter: row.balanceAfter ?? null,
          paymentMode: row.paymentMode || 'unknown',
          uncertain: row.uncertain || [],
          match,
          duplicateOf: dup
            ? {
                id: dup.entry.id,
                kind: dup.entry.kind,
                level: dup.level,
                name: dup.entry.name || '',
                amount: dup.entry.amount,
                timestamp: dup.entry.timestamp,
                bankProfileId: dup.entry.bankProfileId,
                transfer: !!dup.entry.transfer,
              }
            : null,
          transfer: transfers.get(row.key) ?? null,
        };
      }),
    };
  }

  private async readFile(
    f: GlobalScanFile,
    opts: { kind: GlobalScanKind; password?: string },
  ): Promise<{ ok: boolean; ctx: FileContext; txs: OcrTransactionExtracted[]; error: string | null }> {
    const mime = String(f.mimetype || '').toLowerCase();
    if (mime.startsWith('image/')) {
      const r = await this.aiService.parseImageOcr(f.buffer, mime, { global: true, diary: opts.kind === 'diary' });
      return {
        ok: r.isValid,
        ctx: { sourceType: r.sourceType, statementAccount: r.statementAccount ?? null },
        txs: r.isValid ? r.transactions : [],
        error: r.isValid ? null : r.rejectionReason,
      };
    }
    if (mime === 'application/pdf') {
      const text = await this.syncService.extractTextFromPdfBuffer(f.buffer, opts.password || '');
      const r = await this.aiService.parseStatementText(text, { global: true });
      // The header's account number, read here before anything leaves the server
      const headerDigits = text.match(HEADER_ACCOUNT)?.[1]?.replace(/[^0-9]/g, '') || '';
      const statementAccount =
        r.statementAccount ?? (headerDigits.length >= 4 ? { bankName: null, last4: headerDigits.slice(-4) } : null);
      return {
        ok: r.isValid,
        ctx: { sourceType: 'statement', statementAccount },
        txs: r.isValid ? r.transactions : [],
        error: r.isValid ? null : r.rejectionReason,
      };
    }
    return { ok: false, ctx: {}, txs: [], error: 'Only images and PDF statements can be scanned.' };
  }

  private async loadAccounts(userId: string): Promise<MatchAccount[]> {
    const banks = await this.bankRepo.find({ where: { userId, isDeleted: false } });
    // The PF account and credit cards never receive scanned payments
    return banks.filter((b) => !isPfAccount(b) && !isCreditCardAccount(b)).map((b) => ({
      id: b.id,
      bankName: b.bankName || 'Bank',
      accountType: b.accountType,
      accountNumberSuffix: b.accountNumberSuffix,
      upiId: b.upiId,
      debitCardSuffixes: String(b.debitCardSuffixes || '')
        .split(',')
        .map((s) => s.replace(/[^0-9]/g, '').slice(-4))
        .filter((s) => s.length === 4),
      isCash: isCashAccount(b),
    }));
  }

  /** Recent transactions and income, for "you usually pay Swiggy from HDFC". */
  private async loadHistory(userId: string): Promise<HistoryEntry[]> {
    const [txs, incs] = await Promise.all([
      this.txRepo.find({ where: { userId, isDeleted: false }, order: { timestamp: 'DESC' }, take: HISTORY_LIMIT }),
      this.incomeRepo.find({ where: { userId, isDeleted: false }, order: { timestamp: 'DESC' }, take: HISTORY_LIMIT }),
    ]);
    const out: HistoryEntry[] = [];
    for (const tx of txs) {
      const d = await this.readTx(userId, tx);
      out.push({ bankProfileId: tx.bankProfileId, merchantNormalized: normalizeMerchant(d.merchant), type: 'debit' });
    }
    for (const inc of incs) {
      const d = await this.readIncome(userId, inc);
      out.push({ bankProfileId: inc.bankProfileId, merchantNormalized: normalizeMerchant(d.source), type: 'credit' });
    }
    return out;
  }

  /** Saved entries in ANY account around the scanned dates (duplicates and the other side of transfers). */
  private async loadExisting(userId: string, rows: ScanRow[]): Promise<ExistingRecord[]> {
    const times = rows.map(rowEpoch).filter((t): t is number => t != null);
    if (!times.length) return [];
    const range = Between(Math.min(...times) - EXISTING_WINDOW_MS, Math.max(...times) + EXISTING_WINDOW_MS) as any;
    const [txs, incs] = await Promise.all([
      this.txRepo.find({ where: { userId, isDeleted: false, timestamp: range } }),
      this.incomeRepo.find({ where: { userId, isDeleted: false, timestamp: range } }),
    ]);
    const out: ExistingRecord[] = [];
    for (const tx of txs) {
      const d = await this.readTx(userId, tx);
      out.push({
        id: tx.id,
        kind: 'debit',
        bankProfileId: tx.bankProfileId,
        amount: d.amount,
        timestamp: Number(tx.timestamp),
        referenceId: refOf(tx.smsId),
        merchantNormalized: normalizeMerchant(d.merchant),
        name: d.merchant,
        category: tx.category,
        transferGroupId: tx.transferGroupId ?? null,
      });
    }
    for (const inc of incs) {
      const d = await this.readIncome(userId, inc);
      out.push({
        id: inc.id,
        kind: 'credit',
        bankProfileId: inc.bankProfileId,
        amount: d.amount,
        timestamp: Number(inc.timestamp),
        referenceId: refOf(inc.smsId),
        merchantNormalized: normalizeMerchant(d.source),
        name: d.source,
        category: inc.category,
        transferGroupId: inc.transferGroupId ?? null,
      });
    }
    return out;
  }

  // An existing row that can't be read is never treated as amount 0 (it would match nothing,
  // or the wrong thing): the scan is refused with a retryable 503 and an alert.
  private async readTx(userId: string, tx: Transaction): Promise<{ amount: number; merchant: string }> {
    if (tx.encAmount != null) {
      try {
        const d = await this.fieldCipher.readTransactionDualRun(userId, tx);
        return { amount: Number(d.amount) || 0, merchant: d.merchant || '' };
      } catch {
        this.refuseUnreadable(userId, tx.id);
      }
    }
    return { amount: Number(tx.amount) || 0, merchant: tx.merchant || '' };
  }

  private async readIncome(userId: string, inc: IncomeRecord): Promise<{ amount: number; source: string }> {
    if (inc.encAmount != null) {
      try {
        const d = await this.fieldCipher.readIncomeDualRun(userId, inc);
        return { amount: Number(d.amount) || 0, source: d.source || '' };
      } catch {
        this.refuseUnreadable(userId, inc.id);
      }
    }
    return { amount: Number(inc.amount) || 0, source: inc.source || '' };
  }

  private refuseUnreadable(userId: string, rowId: string): never {
    this.dataHealth?.record('decrypt_failure', `global scan: row ${rowId} could not be read; scan refused`, userId);
    throw new ServiceUnavailableException('Some of your data cannot be read right now. Please try again in a minute.');
  }

  /* ------------------------------------------------------------------ */
  /* Save                                                                */
  /* ------------------------------------------------------------------ */

  /**
   * Saves what the user confirmed. Rows are grouped by account and saved through the normal
   * statement import (SyncService.syncOcrTransactions), so duplicate checks, encryption and
   * balance updates work exactly as they do for a one-bank upload. A self transfer becomes a
   * debit in one account and an income record in the other, sharing a transfer group; a side
   * that is already saved is linked instead of added.
   */
  async save(userId: string, dto: GlobalSyncDto, from?: string) {
    const accounts = await this.loadAccounts(userId);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const need = (id: string | undefined | null) => {
      if (!id || !byId.has(id)) throw new BadRequestException('Bank account profile not found.');
      return byId.get(id)!;
    };

    const batches = new Map<string, OcrSyncTransactionDto[]>();
    const push = (bankId: string, item: OcrSyncTransactionDto) => {
      if (!batches.has(bankId)) batches.set(bankId, []);
      batches.get(bankId)!.push(item);
    };

    for (const r of dto.rows || []) {
      need(r.bankProfileId);
      push(r.bankProfileId, {
        amount: r.amount,
        type: r.type,
        date: r.date,
        time: r.time ?? null,
        timestamp: r.timestamp,
        merchant: r.merchant,
        category: r.category,
        referenceId: r.referenceId,
        balanceAfter: r.balanceAfter ?? null,
        addAnyway: r.addAnyway,
      } as OcrSyncTransactionDto);
    }

    // Transfers: check every linked entry first, so nothing is half-saved on a bad id
    const debitLinks: Array<{ id: string; group: string }> = [];
    const creditLinks: Array<{ id: string; group: string }> = [];
    const plannedLegs: Array<{ bankId: string; item: OcrSyncTransactionDto }> = [];
    const transfers = dto.transfers || [];
    const linkDebitIds = transfers.map((t) => t.existingDebitId).filter(Boolean) as string[];
    const linkCreditIds = transfers.map((t) => t.existingCreditId).filter(Boolean) as string[];
    const ownDebits: Transaction[] = linkDebitIds.length
      ? await this.txRepo.find({ where: { userId, id: In(linkDebitIds), isDeleted: false }, select: { id: true, bankProfileId: true } })
      : [];
    const ownCredits: IncomeRecord[] = linkCreditIds.length
      ? await this.incomeRepo.find({ where: { userId, id: In(linkCreditIds), isDeleted: false }, select: { id: true, bankProfileId: true } })
      : [];
    const debitAcct = new Map<string, string | null>(ownDebits.map((t) => [t.id, t.bankProfileId]));
    const creditAcct = new Map<string, string | null>(ownCredits.map((t) => [t.id, t.bankProfileId]));

    for (const t of transfers) {
      if (t.existingDebitId && !debitAcct.has(t.existingDebitId)) throw new BadRequestException('Transfer entry not found.');
      if (t.existingCreditId && !creditAcct.has(t.existingCreditId)) throw new BadRequestException('Transfer entry not found.');
      const fromId = t.existingDebitId ? debitAcct.get(t.existingDebitId) ?? t.fromBankProfileId : t.fromBankProfileId;
      const toId = t.existingCreditId ? creditAcct.get(t.existingCreditId) ?? t.toBankProfileId : t.toBankProfileId;
      if (!t.existingDebitId && !fromId) throw new BadRequestException('Pick the account the transfer came out of.');
      if (!t.existingCreditId && !toId) throw new BadRequestException('Pick the account the transfer went into.');
      if (fromId && toId && fromId === toId) throw new BadRequestException('A transfer needs two different accounts.');
      const from = fromId ? need(fromId) : null;
      const to = toId ? need(toId) : null;

      const group = `xfer_${randomBytes(9).toString('hex')}`;
      const base = { amount: t.amount, date: t.date, time: t.time ?? null, timestamp: t.timestamp, referenceId: t.referenceId, category: 'self_transfer', transferGroupId: group, addAnyway: t.addAnyway };
      if (t.existingDebitId) debitLinks.push({ id: t.existingDebitId, group });
      else plannedLegs.push({ bankId: from!.id, item: { ...base, type: 'debit', merchant: to ? `To ${to.isCash ? 'Cash' : to.bankName}` : 'Self transfer' } as OcrSyncTransactionDto });
      if (t.existingCreditId) creditLinks.push({ id: t.existingCreditId, group });
      else plannedLegs.push({ bankId: to!.id, item: { ...base, type: 'credit', merchant: from ? `From ${from.isCash ? 'Cash' : from.bankName}` : 'Self transfer' } as OcrSyncTransactionDto });
    }
    for (const leg of plannedLegs) push(leg.bankId, leg.item);

    for (const rule of dto.rememberRules || []) need(rule.bankProfileId);

    // Link the sides that were already saved
    // Through updateLedgerRow, which raises row_version and re-encrypts (the database refuses a
    // plain update that doesn't)
    for (const l of debitLinks) {
      await this.syncService.updateLedgerRow(userId, 'transactions', l.id, { transferGroupId: l.group, category: 'self_transfer' });
    }
    for (const l of creditLinks) {
      await this.syncService.updateLedgerRow(userId, 'income', l.id, { transferGroupId: l.group, category: 'self_transfer' });
    }

    // Save each account's rows through the normal import
    const perAccount: Array<{ bankProfileId: string; addedTransactionsCount: number; addedIncomeCount: number; updatedBalance: number | null }> = [];
    for (const [bankProfileId, transactions] of batches) {
      const res = await this.syncService.syncOcrTransactions(userId, {
        bankProfileId,
        transactions,
        applyBalanceChange: dto.applyBalanceChange !== false,
      }, from);
      perAccount.push({
        bankProfileId,
        addedTransactionsCount: res.addedTransactionsCount || 0,
        addedIncomeCount: res.addedIncomeCount || 0,
        updatedBalance: res.updatedBalance ?? null,
      });
    }

    await this.saveRules(userId, dto.rememberRules || []);
    await this.syncService.invalidateUserSyncCache(userId);

    return {
      success: true,
      accounts: perAccount,
      addedTransactionsCount: perAccount.reduce((n, a) => n + a.addedTransactionsCount, 0),
      addedIncomeCount: perAccount.reduce((n, a) => n + a.addedIncomeCount, 0),
      transfers: transfers.length,
      linkedExisting: debitLinks.length + creditLinks.length,
    };
  }

  private async saveRules(userId: string, rules: Array<{ merchant: string; bankProfileId: string }>) {
    for (const r of rules) {
      const merchantNormalized = normalizeMerchant(r.merchant);
      if (!merchantNormalized) continue;
      await this.dataSource.query(
        `INSERT INTO finance.scan_account_rules (id, user_id, merchant_normalized, bank_profile_id, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, merchant_normalized)
         DO UPDATE SET bank_profile_id = EXCLUDED.bank_profile_id, updated_at = EXCLUDED.updated_at`,
        [`sar_${randomBytes(9).toString('hex')}`, userId, merchantNormalized, r.bankProfileId, Date.now()],
      );
    }
  }
}

import { Injectable, Logger, BadRequestException, UnauthorizedException, OnModuleInit, GoneException, ConflictException, HttpException, HttpStatus, ServiceUnavailableException, Optional } from '@nestjs/common';
import { buildManifest, toPaise } from './sync-manifest';
import { DataHealthService } from '../health/data-health.service';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'node:crypto';
import { istDay } from '../ai/ai.service';

/**
 * A goal's target date as epoch ms. The app sends ms, or a "YYYY-MM" / "YYYY-MM-DD"
 * date (read as noon in India, so the day doesn't shift).
 */
export function goalDateToMs(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return Math.round(value);
  } else if (typeof value === 'string') {
    const raw = value.trim();
    if (/^\d+$/.test(raw)) return Number(raw);
    const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(raw);
    if (m) {
      const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1, 6, 30);
      if (Number.isFinite(ms)) return ms;
    }
  }
  throw new BadRequestException('Enter a valid target date for this goal.');
}
import { isErasedRow } from './erased-rows.util';
import { ENTRY_SOURCES, SCAN_SOURCES, fromApp, fromMailbox, pickSource, storedSource } from './detected-from.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In, EntityManager, Brackets } from 'typeorm';
import {
  classifySms,
  isSameSms,
  isSmsIdentity,
  LedgerRow,
  NOTIF_SMS_WINDOW_MS,
  isBalanceMoved,
  isNotificationOnly,
  isRealName,
  markNotifSeen,
  EMAIL_WINDOW_MS,
  classifyEmail,
  classifyNotification,
  SAME_SMS_WINDOW_MS,
  SmsCandidate,
  smsContentId,
  smsReviewKeys,
} from './sms-dedupe.util';

/** One ledger entry taken from a bank SMS, by the live receiver or an inbox re-scan. */
interface SmsLedgerItem extends SmsCandidate {
  type: 'debit' | 'credit';
  merchant: string;
  category?: string;
  isSalary?: boolean;
  /** The SMS text, used only to pick a tag (never stored). */
  body?: string;
  /** Who it was with ("vpa:rohit.c@okaxis" / "acct:4821"), see counterparty.util.ts. Stored encrypted. */
  counterpartyKey?: string;
  /** Set when the item comes from a payment-app notification instead of an SMS. */
  notifId?: string;
  /** Set when the item comes from a bank alert email (`mail_<hash>`). */
  emailId?: string;
  /** Where it came from, when not an SMS (see detected-from.util.ts). */
  detectedFrom?: string;
  /** What the SMS is about (SmsKind), decided by the parser; picks the tag when no text is sent. */
  kind?: string;
  /** 0–1 from the parser; a low score holds a credit for review. */
  confidence?: number;
  /** smsTemplateKey of the SMS: the user's saved answer for that template applies. */
  templateKey?: string;
}

/**
 * recorded: new row saved. already_recorded: this SMS was stored before (silent no-op).
 * merged: the SMS completed a row first created from a payment notification (moves the balance).
 * review: a different SMS that looks like a double payment, user asked. review_pending: already asked.
 */
type SmsOutcome = 'recorded' | 'already_recorded' | 'merged' | 'review' | 'review_pending';
import { BankProfile } from './entities/bank-profile.entity';
import { cleanCounterpartyKey, COUNTERPARTY_ID_PATTERN } from './counterparty.util';
import { Transaction } from './entities/transaction.entity';
import { BudgetDeclaration } from './entities/budget-declaration.entity';
import { SavingsGoal } from './entities/savings-goal.entity';
import { GoalHistory } from './entities/goal-history.entity';
import { NetWorthSnapshot } from './entities/net-worth-snapshot.entity';
import { IncomeRecord } from './entities/income-record.entity';
import { UserMerchantTag } from './entities/user-merchant-tag.entity';
import { BudgetTransactionExclusion } from './entities/budget-exclusion.entity';
import { User } from '../users/entities/user.entity';
import { OcrSyncDto } from './dto/ocr-sync.dto';
import { cleanBillDueDay, cleanCardName, cleanCreditLimit } from './credit-card.util';
import { ManualTransactionDto } from './dto/manual-transaction.dto';
import { ConfirmDuplicateDto } from './dto/confirm-duplicate.dto';
import type { PDFExtractOptions } from 'pdf.js-extract';
import { loadPdfExtract } from './pdf-extract.loader';
import { reconcileCashTopups, ReadAmount } from './cash-wallet-topups';
import { categoryForTransaction, merchantKey, prepareRules } from '../ai/category-engine';
import { cleanAliases, MAX_ALIASES_PER_USER, type AliasRow } from './merchant-aliases';
import { normalizeScanCategory } from '../ai/ai.service';

/** Tags that only make sense for money coming in. */
const SCAN_CREDIT_TAGS = new Set(['salary', 'interest', 'cashback', 'refund', 'money_received', 'self_transfer']);
import { AiService } from '../ai/ai.service';
import { parseSMS, detectBankFromSender, isBankSmsSender, ParsedTransaction, SmsKind } from './sms-parser.util';
import { DirectSmsDto } from './dto/direct-sms.dto';
import { DirectNotificationDto } from './dto/direct-notification.dto';
import { ScanPayDto } from './dto/scan-pay.dto';
import { SCAN_PAY_APP, cleanUpiRef, scanPayNotifId, smsMovesScanPay } from './scan-pay.util';
import { resolveNotificationSource } from './notification-sources';
import { EMAIL_READING_SCHEMA } from './email/email-schema';
import { PF_SCHEMA } from './pf/pf-schema';
import { resolveEmailSender } from './email/email-senders';
import { isSameBank, routeEmail } from './email/email-routing';
import { canRead, providersFromEnv } from './email/email-rollout';
import { cleanEmailMerchant } from './email/email-privacy.util';
import { EmailIngestDto } from './dto/email-ingest.dto';
import { RedisService } from '../redis/redis.service';
import { NotificationsService } from '../notifications/notifications.service';
import { FieldCipherService } from '../crypto/field-cipher.service';
import { TransferLinker, transferLinkerEnabled } from './transfers/transfer-linker';
import { adjustBankBalanceIn, LedgerRowChanges, Queryable, updateLedgerRowIn } from './ledger-row';
import { parseGoalLink, savedFromEntries, statusFor, withoutPayment, type GoalLinkInput } from './goal-link';
import { NOT_LINKED, freeInAccount, heldByPlace, parsePlaces, placeIncreases, placeOfEntry, placesOf, primaryAccount } from './goal-places';
import { IST_OFFSET_MS, indexSaved, matchDuplicates, readClock } from './duplicate-match';

// Enable BigInt serialization to JSON (prevents TypeError: Do not know how to serialize a BigInt on row_version)
if (typeof BigInt !== 'undefined' && !(BigInt.prototype as any).toJSON) {
  (BigInt.prototype as any).toJSON = function () {
    return Number(this);
  };
}

export class RejectOp extends Error {}

/**
 * Changed-only sync ("delta sync").
 *  - Each pull re-sends the last 2 minutes before the phone's cursor, so a write that was still
 *    being committed during the previous pull is never missed (receiving a row twice is harmless).
 *  - A cursor older than 25 days gets the full data instead: deleted rows are erased for good
 *    after 30 days, so an older phone could miss a deletion.
 *  - Above 2,000 changed rows the full data is simpler and no slower.
 */
/** Below this parser confidence an SMS credit is kept for the user to confirm, not counted as money in. */
export const REVIEW_CONFIDENCE = 0.7;

/** A credit the parser scored low. No score (an older phone build) means trust it as before. */
export function isLowConfidenceCredit(type: string, confidence: number | null | undefined): boolean {
  return type === 'credit' && typeof confidence === 'number' && Number.isFinite(confidence) && confidence < REVIEW_CONFIDENCE;
}

export type TemplateAnswer = 'money_in' | 'not_money_in' | 'money_out' | 'not_money_out';

/** The answers a user can give for a credit or a spend. */
export const TEMPLATE_ANSWERS: readonly TemplateAnswer[] = ['money_in', 'not_money_in', 'money_out', 'not_money_out'];

/**
 * What to do with an SMS: the user's saved answer for its template wins (drop it, or count it
 * without asking), else a low-confidence credit is held for review. Spends are counted unless
 * the user said messages like this are not money out.
 */
export function smsDecision(
  type: string,
  confidence: number | null | undefined,
  templateKey: string | null | undefined,
  rules: ReadonlyMap<string, TemplateAnswer>,
): 'count' | 'review' | 'drop' {
  const answer = templateKey ? rules.get(templateKey) : undefined;
  if (type !== 'credit') return answer === 'not_money_out' ? 'drop' : 'count';
  if (answer === 'not_money_in') return 'drop';
  if (answer === 'money_in') return 'count';
  return isLowConfidenceCredit(type, confidence) ? 'review' : 'count';
}

export const DELTA_OVERLAP_MS = 2 * 60 * 1000;
export const DELTA_MAX_AGE_MS = 25 * 24 * 60 * 60 * 1000;
export const DELTA_MAX_ROWS = 2000;

/**
 * How many months in a row (ending this month, or last month if nothing is saved yet this
 * month) the goal has at least one saving. Counts months, not the number of savings.
 */
export function savingStreakMonths(entries: any[] | null | undefined, today: string): number {
  const months = new Set<string>();
  for (const e of entries || []) {
    if (e && e.type === 'save' && typeof e.at === 'string' && Number(e.amount) > 0) months.add(e.at.slice(0, 7));
  }
  let [year, month] = today.slice(0, 7).split('-').map(Number);
  const key = () => `${year}-${String(month).padStart(2, '0')}`;
  const back = () => {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  };
  if (!months.has(key())) back();
  let streak = 0;
  while (months.has(key())) {
    streak += 1;
    back();
  }
  return streak;
}

/** What the older (pre-outbox) endpoints tell the app when a write is refused. */
const LEGACY_REJECT_MESSAGES: Record<string, string> = {
  bad_bank_profile: 'Bank account not found.',
  bad_amount: 'Enter a valid amount (up to 2 decimal places).',
  bad_timestamp: 'Choose a valid date.',
  forbidden: 'Entry not found.',
};

export type OpResult = {
  idemKey: string;
  status: 'applied' | 'duplicate' | 'rejected' | 'retry';
  reason?: string;
};

const ENTITIES = {
  transaction: {
    table: 'finance.transactions',
    prefix: 'tx_manual_',
    textField: 'merchant',
    cols: {
      amount: 'amount',
      category: 'category',
      merchant: 'merchant',
      timestamp: 'timestamp',
      bankProfileId: 'bank_profile_id',
      status: 'status',
      templateKey: 'template_key',
      counterpartyId: 'counterparty_id',
      transferGroupId: 'transfer_group_id',
      detectedFrom: 'detected_from',
    },
  },
  income: {
    table: 'finance.income_records',
    prefix: 'inc_manual_',
    textField: 'source',
    cols: {
      amount: 'amount',
      category: 'category',
      source: 'source',
      timestamp: 'timestamp',
      bankProfileId: 'bank_profile_id',
      status: 'status',
      templateKey: 'template_key',
      counterpartyId: 'counterparty_id',
      transferGroupId: 'transfer_group_id',
      detectedFrom: 'detected_from',
    },
  },
} as const;

/**
 * Ids of true duplicate transactions (newest first in, so the first of each kept): the same
 * bank reference, the same SMS (at the same second when the exact time is known), or, for
 * rows with neither, the same account, amount, merchant and 2-second window. Rows must be
 * DECRYPTED: a row whose amount isn't a real number is never called a duplicate, so an
 * unread row can't be deleted as a copy of another.
 */
export function findDuplicateTransactionIds(
  rows: ReadonlyArray<{ id: string; smsId?: string | null; contentId?: string | null; bankProfileId?: string | null; amount?: unknown; merchant?: string | null; timestamp?: unknown }>,
): string[] {
  const seen = new Set<string>();
  const dupes: string[] = [];
  for (const tx of rows) {
    let key: string | null = null;
    if (tx.smsId && tx.smsId.startsWith('user_confirmed_')) {
      key = null; // explicitly confirmed repeat: never a duplicate
    } else if (tx.smsId && tx.smsId.startsWith('ref_')) {
      key = `ref_${tx.bankProfileId}_${tx.smsId}`;
    } else if (tx.smsId && tx.smsId.startsWith('notif_')) {
      // Payment-app notification with no UPI reference: its own hash (app + text + minute) decides
      key = `notif_${tx.smsId}`;
    } else if (tx.smsId && tx.smsId.startsWith('sms_')) {
      // Rows with a content_id hold the exact sent time: identical text at another second is another payment
      const sentSecond = tx.contentId ? `_${Math.floor(Number(tx.timestamp || 0) / 1000)}` : '';
      key = `sms_${tx.bankProfileId}_${tx.smsId}${sentSecond}`;
    } else {
      const amount = tx.amount == null || tx.amount === '' ? NaN : Number(tx.amount);
      if (Number.isFinite(amount)) {
        const tRounded = Math.floor(Number(tx.timestamp || 0) / 2000);
        const normMerchant = (tx.merchant || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        key = `${tx.bankProfileId}_${Math.round(amount * 100)}_${normMerchant}_${tRounded}`;
      }
    }
    if (key === null) continue;
    if (seen.has(key)) dupes.push(tx.id);
    else seen.add(key);
  }
  return dupes;
}

export type { LedgerRowChanges } from './ledger-row';

/** Links the two sides of a self transfer (HDFC → SBI); made by the app or the global scan. */
export const TRANSFER_GROUP_ID_PATTERN = /^xfer_[A-Za-z0-9_]{6,60}$/;

/** Most rows one "Which account?" prompt lists. */
const EMAIL_PROMPT_MAX_ROWS = 50;

/** One row in a "Which account?" prompt (notification payload `rows`). */
export interface EmailAccountAsk {
  ledger: 'transactions' | 'income';
  id: string;
  type: 'debit' | 'credit';
  amount: number;
  merchant: string;
  timestamp: number;
  bankName: string;
  /** The accounts to choose from: the mailbox's accounts at that bank. */
  bankProfileIds: string[];
}

@Injectable()
export class SyncService implements OnModuleInit {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    @InjectRepository(BankProfile)
    private readonly bankProfileRepository: Repository<BankProfile>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(BudgetDeclaration)
    private readonly budgetDeclarationRepository: Repository<BudgetDeclaration>,
    @InjectRepository(SavingsGoal)
    private readonly savingsGoalRepository: Repository<SavingsGoal>,
    @InjectRepository(GoalHistory)
    private readonly goalHistoryRepository: Repository<GoalHistory>,
    @InjectRepository(NetWorthSnapshot)
    private readonly netWorthSnapshotRepository: Repository<NetWorthSnapshot>,
    @InjectRepository(IncomeRecord)
    private readonly incomeRecordRepository: Repository<IncomeRecord>,
    @InjectRepository(UserMerchantTag)
    private readonly userMerchantTagRepository: Repository<UserMerchantTag>,
    @InjectRepository(BudgetTransactionExclusion)
    private readonly budgetExclusionRepository: Repository<BudgetTransactionExclusion>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly aiService: AiService,
    private readonly redisService: RedisService,
    private readonly notificationsService: NotificationsService,
    private readonly fieldCipherService: FieldCipherService,
    @Optional() private readonly dataHealth?: DataHealthService,
  ) {}

  /**
   * Every new database connection gets two safety limits:
   *  - a single query is cancelled after 20 s (DB_STATEMENT_TIMEOUT_MS) instead of holding a
   *    connection and the CPU for minutes
   *  - a transaction left open and idle for 30 s is closed by the database
   * Set with a plain SET on each connection, which works through Supabase's pooler too.
   */
  private installDbTimeouts() {
    try {
      const pool = (this.dataSource.driver as any)?.master;
      if (!pool || typeof pool.on !== 'function') return;
      const statementMs = Math.max(1000, Number(process.env.DB_STATEMENT_TIMEOUT_MS) || 20_000);
      pool.on('connect', (client: any) => {
        client
          .query(`SET statement_timeout = ${statementMs}; SET idle_in_transaction_session_timeout = 30000;`)
          .catch((err: any) => this.logger.warn(`Could not set database timeouts: ${err?.message || err}`));
      });
    } catch (err: any) {
      this.logger.warn(`Could not install database timeouts: ${err?.message || err}`);
    }
  }

  /** True once the database stamps every changed row (see installChangeTracking). */
  private deltaSyncReady = false;
  private linker?: TransferLinker;

  /** Links both sides of self transfers after rows are saved (off unless TRANSFER_LINKER=on). */
  private get transferLinker(): TransferLinker {
    if (!this.linker) {
      this.linker = new TransferLinker({
        dataSource: this.dataSource,
        fieldCipher: this.fieldCipherService,
        updateLedgerRowWith: (m, userId, ledger, id, changes) => this.updateLedgerRowWith(m, userId, ledger, id, changes),
        adjustBankBalance: (m, userId, bankProfileId, delta) => this.adjustBankBalance(m, userId, bankProfileId, delta),
        logger: this.logger,
        onEvent: (event) => this.dataHealth?.countTransfer(event),
      });
    }
    return this.linker;
  }

  /** After ledger ops were applied: link the rows that are one side of a self transfer. */
  private async linkAppliedOps(userId: string, ops: any[], results: OpResult[]) {
    const ids = { transactions: [] as string[], income: [] as string[] };
    const chosen: Array<{ ledger: 'transactions' | 'income'; id: string; accountId: string }> = [];
    ops.forEach((op, i) => {
      if (results[i]?.status !== 'applied' || op?.op !== 'upsert' || typeof op?.entityId !== 'string') return;
      const ledger = op.entity === 'transaction' ? 'transactions' : op.entity === 'income' ? 'income' : null;
      if (!ledger) return;
      // Self transfer with the other account picked on the phone ("Link account", the tag
      // sheet): linked or given its other side there, whatever the switch
      const accountId = op.payload?.transferAccountId;
      if (typeof accountId === 'string' && accountId.length > 0 && accountId.length <= 80) {
        chosen.push({ ledger, id: op.entityId, accountId });
        return;
      }
      ids[ledger].push(op.entityId);
    });
    for (const c of chosen) {
      try {
        await this.transferLinker.moveOtherSide(userId, c.ledger, c.id, c.accountId);
      } catch (e: any) {
        this.logger.warn(`Transfer linker: ${c.ledger} ${c.id} not linked to the chosen account: ${e?.message || e}`);
      }
    }
    await this.transferLinker.linkRows(userId, 'transactions', ids.transactions);
    await this.transferLinker.linkRows(userId, 'income', ids.income);
  }

  /**
   * Makes the database itself record when a transaction or income row last changed
   * (server_changed_at, set by a trigger on every insert and update). Changed-only sync reads
   * this instead of updated_at, which is the time on the PHONE when the edit was made and can
   * be days old for an edit made offline. If any step fails, changed-only sync stays off and
   * every pull sends the full data, as before.
   */
  private async installChangeTracking() {
    try {
      await this.dataSource.query(`
        CREATE OR REPLACE FUNCTION finance.stamp_server_changed_at() RETURNS trigger AS $$
        BEGIN
          NEW.server_changed_at := (extract(epoch from clock_timestamp()) * 1000)::bigint;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
      `);
      for (const table of ['transactions', 'income_records']) {
        await this.dataSource.query(`ALTER TABLE finance.${table} ADD COLUMN IF NOT EXISTS server_changed_at BIGINT;`);
        await this.dataSource.query(
          `CREATE INDEX IF NOT EXISTS idx_${table}_user_changed ON finance.${table} (user_id, server_changed_at);`,
        );
        await this.dataSource.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM pg_trigger WHERE tgname = 'trg_${table}_server_changed'
                 AND tgrelid = 'finance.${table}'::regclass
            ) THEN
              CREATE TRIGGER trg_${table}_server_changed BEFORE INSERT OR UPDATE ON finance.${table}
              FOR EACH ROW EXECUTE FUNCTION finance.stamp_server_changed_at();
            END IF;
          END $$;
        `);
      }
      this.deltaSyncReady = true;
      this.logger.log('Changed-only sync is on (server change tracking installed).');
    } catch (err: any) {
      this.deltaSyncReady = false;
      this.logger.warn(`Changed-only sync is OFF, full sync is used instead: ${err?.message || err}`);
    }
  }

  async onModuleInit() {
    this.installDbTimeouts();
    // Data Health: self transfers tagged in the last 30 days that still have no other side
    this.dataHealth?.setUnlinkedTransferProbe(async () => {
      const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const [r] = await this.dataSource.query(
        `SELECT
           (SELECT COUNT(*) FROM finance.transactions WHERE is_deleted = false AND category = 'self_transfer' AND transfer_group_id IS NULL AND timestamp >= $1)
         + (SELECT COUNT(*) FROM finance.income_records WHERE is_deleted = false AND category = 'self_transfer' AND transfer_group_id IS NULL AND timestamp >= $1)
           AS n`,
        [since],
      );
      return Number(r?.n) || 0;
    });
    await this.installChangeTracking();
    this.logger.log('Initializing BankProfile schema checks...');
    try {
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS sms_sender_id TEXT;
      `);
      // Time of the bank SMS whose "available balance" the stored balance came from
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS balance_as_of BIGINT;
      `);
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS upi_id TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS custom_keywords TEXT;
      `);
      // Credit cards (credit-card.util.ts): limit and bill due day
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS credit_limit NUMERIC;
      `);
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS bill_due_day SMALLINT;
      `);
      // Credit card name (migration AddCreditCardName1730000031000)
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS card_name TEXT;
      `);
      // Statement passwords are never stored (the privacy policy says so). Older versions saved
      // them in plain text; wipe any left over. Migration 1730000019000 then drops the column.
      await this.dataSource.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'core' AND table_name = 'bank_profiles' AND column_name = 'statement_password'
          ) THEN
            UPDATE core.bank_profiles SET statement_password = NULL WHERE statement_password IS NOT NULL;
          END IF;
        END $$;
      `);
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS sms_consent BOOLEAN DEFAULT FALSE;
      `);
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS account_type TEXT DEFAULT 'Savings';
      `);
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS debit_card_suffixes TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE core.bank_profiles ADD COLUMN IF NOT EXISTS cash_tracking_since BIGINT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.income_records ADD COLUMN IF NOT EXISTS category TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.income_records ADD COLUMN IF NOT EXISTS status TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.income_records ADD COLUMN IF NOT EXISTS template_key TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.transactions ADD COLUMN IF NOT EXISTS template_key TEXT;
      `);
      // The user's answers per SMS template (money in / out, or not)
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS finance.sms_template_rules (
          user_id UUID NOT NULL,
          template_key TEXT NOT NULL,
          answer TEXT NOT NULL CONSTRAINT sms_template_rules_answer_check CHECK (answer IN ('money_in', 'not_money_in', 'money_out', 'not_money_out')),
          updated_at BIGINT NOT NULL,
          PRIMARY KEY (user_id, template_key)
        );
      `);
      // A table made before spends had answers: widen its check
      await this.dataSource.query(`
        ALTER TABLE finance.sms_template_rules DROP CONSTRAINT IF EXISTS sms_template_rules_answer_check;
        ALTER TABLE finance.sms_template_rules ADD CONSTRAINT sms_template_rules_answer_check CHECK (answer IN ('money_in', 'not_money_in', 'money_out', 'not_money_out'));
      `);
      // SMS identity on both ledgers, so a re-scanned SMS is recognised instead of flagged as a duplicate
      await this.dataSource.query(`
        ALTER TABLE finance.income_records ADD COLUMN IF NOT EXISTS sms_id TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.income_records ADD COLUMN IF NOT EXISTS content_id TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.transactions ADD COLUMN IF NOT EXISTS content_id TEXT;
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_income_records_user_sms_id ON finance.income_records(user_id, sms_id);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_income_records_user_content_id ON finance.income_records(user_id, content_id);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_content_id ON finance.transactions(user_id, content_id);
      `);
      // Savings Goal enrichments
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS category TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS monthly_contribution NUMERIC;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS expected_return_rate NUMERIC;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS priority TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS color TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS icon TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS strategy TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS streak_months INTEGER DEFAULT 0;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS cover_preset_key TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS cover_image_uri TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS linked_bank_id TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS entries JSONB DEFAULT '[]';
      `);
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS wealth.goal_history (
          id TEXT PRIMARY KEY,
          user_id UUID NOT NULL,
          goal_id TEXT NOT NULL,
          type TEXT NOT NULL,
          amount NUMERIC NOT NULL,
          note TEXT,
          at TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          is_deleted BOOLEAN DEFAULT FALSE
        );
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_goal_history_goal_user ON wealth.goal_history(goal_id, user_id, is_deleted);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_goal_history_created ON wealth.goal_history(goal_id, created_at DESC);
      `);
      // Performance indexes for scale (millions of records per user)
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_timestamp_desc ON finance.transactions(user_id, is_deleted, timestamp DESC);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_bank ON finance.transactions(user_id, bank_profile_id, is_deleted);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_sms_id ON finance.transactions(user_id, sms_id);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_income_records_user_timestamp_desc ON finance.income_records(user_id, is_deleted, timestamp DESC);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_bank_profiles_user_active ON core.bank_profiles(user_id, is_deleted);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_savings_goals_user_active ON wealth.savings_goals(user_id, is_deleted);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_net_worth_snapshots_user_timestamp ON wealth.net_worth_snapshots(user_id, is_deleted, timestamp ASC);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_budget_declarations_user ON finance.budget_declarations(user_id, is_deleted);
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_notifications_user_created_desc ON core.notifications(user_id, is_deleted, created_at DESC);
      `);
      // Indexes nothing reads any more, removed to save disk and make every write cheaper:
      //  - the two on the plain "merchant" column (merchants are stored encrypted now)
      //  - the two (user_id, is_deleted) ones, fully covered by the (user_id, is_deleted, timestamp) indexes
      for (const index of [
        'finance.idx_transactions_merchant_trgm',
        'finance.idx_transactions_merchant',
        'finance.idx_transactions_user_active',
        'finance.idx_income_records_user_active',
      ]) {
        await this.dataSource.query(`DROP INDEX IF EXISTS ${index};`).catch((err: any) =>
          this.logger.warn(`Could not drop unused index ${index}: ${err?.message || err}`),
        );
      }
      // User merchant learning table
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS finance.user_merchant_tags (
          id TEXT PRIMARY KEY,
          user_id UUID NOT NULL,
          merchant_normalized TEXT NOT NULL,
          tag TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          CONSTRAINT uq_user_merchant UNIQUE(user_id, merchant_normalized)
        );
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_user_merchant_lookup ON finance.user_merchant_tags(user_id, merchant_normalized);
      `);
      // Names the user gave payees on the voice review screen (merchant-aliases.ts)
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS finance.user_merchant_aliases (
          user_id UUID NOT NULL,
          spoken_key TEXT NOT NULL,
          name TEXT NOT NULL,
          updated_at BIGINT NOT NULL,
          PRIMARY KEY (user_id, spoken_key)
        );
      `);
      // Tags the user created themselves ("Your tags"), so every device shows the same list
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS finance.user_custom_tags (
          user_id UUID NOT NULL,
          name_normalized TEXT NOT NULL,
          name TEXT NOT NULL,
          created_at BIGINT NOT NULL,
          PRIMARY KEY (user_id, name_normalized)
        );
      `);
      // ATM withdrawals already added to the Cash wallet, one row each (cash-wallet-topups.ts)
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS finance.cash_wallet_topups (
          transaction_id TEXT PRIMARY KEY,
          user_id UUID NOT NULL,
          amount NUMERIC(14,2) NOT NULL,
          row_version BIGINT NOT NULL,
          updated_at BIGINT NOT NULL
        );
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_cash_wallet_topups_user ON finance.cash_wallet_topups(user_id);
      `);
      // Budget declarations column migrations
      await this.dataSource.query(`
        ALTER TABLE finance.budget_declarations ADD COLUMN IF NOT EXISTS name TEXT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.budget_declarations ADD COLUMN IF NOT EXISTS is_overall BOOLEAN DEFAULT FALSE;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.budget_declarations ADD COLUMN IF NOT EXISTS start_date BIGINT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.budget_declarations ADD COLUMN IF NOT EXISTS end_date BIGINT;
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.budget_declarations ADD COLUMN IF NOT EXISTS period_type TEXT DEFAULT 'monthly';
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.budget_declarations ADD COLUMN IF NOT EXISTS fixed_obligations NUMERIC DEFAULT 0;
      `);
      // Budget transaction exclusions persistence table
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS finance.budget_transaction_exclusions (
          id TEXT PRIMARY KEY,
          user_id UUID NOT NULL,
          transaction_id TEXT NOT NULL,
          budget_id TEXT,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL,
          is_deleted BOOLEAN DEFAULT FALSE,
          CONSTRAINT uq_budget_user_tx UNIQUE(user_id, transaction_id)
        );
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_budget_exclusions_user ON finance.budget_transaction_exclusions(user_id, is_deleted);
      `);
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS finance.applied_ops (
          idem_key   TEXT PRIMARY KEY,
          user_id    UUID NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_applied_ops_applied_at ON finance.applied_ops (applied_at);
      `);

      // Encryption-at-Rest schema additions (idempotent hotfix)
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS core.user_keys (
          user_id      UUID NOT NULL,
          key_version  INTEGER NOT NULL,
          status       VARCHAR(32) NOT NULL DEFAULT 'active',
          edek         BYTEA NOT NULL,
          kms_key_arn  TEXT NOT NULL,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
          rotated_at   TIMESTAMPTZ,
          PRIMARY KEY (user_id, key_version)
        );
      `);
      await this.dataSource.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_user_keys_active
        ON core.user_keys (user_id)
        WHERE status = 'active';
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.transactions
          ADD COLUMN IF NOT EXISTS enc_amount    BYTEA,
          ADD COLUMN IF NOT EXISTS enc_merchant  BYTEA,
          ADD COLUMN IF NOT EXISTS enc_note      BYTEA,
          ADD COLUMN IF NOT EXISTS merchant_idx  BYTEA,
          ADD COLUMN IF NOT EXISTS row_version   BIGINT NOT NULL DEFAULT 1;
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_merchant_idx
        ON finance.transactions (user_id, merchant_idx);
      `);
      await this.dataSource.query(`
        ALTER TABLE finance.income_records
          ADD COLUMN IF NOT EXISTS enc_amount   BYTEA,
          ADD COLUMN IF NOT EXISTS enc_source   BYTEA,
          ADD COLUMN IF NOT EXISTS enc_note     BYTEA,
          ADD COLUMN IF NOT EXISTS source_idx   BYTEA,
          ADD COLUMN IF NOT EXISTS row_version  BIGINT NOT NULL DEFAULT 1;
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_income_records_user_source_idx
        ON finance.income_records (user_id, source_idx);
      `);
      // Counterparty (see migration AddCounterparty1730000013000)
      for (const table of ['finance.transactions', 'finance.income_records']) {
        await this.dataSource.query(`
          ALTER TABLE ${table}
            ADD COLUMN IF NOT EXISTS enc_counterparty BYTEA,
            ADD COLUMN IF NOT EXISTS counterparty_id  TEXT;
        `);
      }
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_counterparty
        ON finance.transactions (user_id, counterparty_id) WHERE counterparty_id IS NOT NULL;
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_income_records_user_counterparty
        ON finance.income_records (user_id, counterparty_id) WHERE counterparty_id IS NOT NULL;
      `);

      // Notification identity (see migration AddNotificationIdentity1730000016000)
      for (const table of ['finance.transactions', 'finance.income_records']) {
        await this.dataSource.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS notif_id TEXT;`);
        // See migration AddBalanceMoved1730000027000
        await this.dataSource.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS balance_moved BOOLEAN;`);
        // See migration AddDetectedFrom1730000028000
        await this.dataSource.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS detected_from TEXT;`);
        // See migration AddNotifSeen1730000029000
        await this.dataSource.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS notif_seen TEXT;`);
      }
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_notif_id
        ON finance.transactions (user_id, notif_id) WHERE notif_id IS NOT NULL;
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_income_records_user_notif_id
        ON finance.income_records (user_id, notif_id) WHERE notif_id IS NOT NULL;
      `);

      // Email identity and connected mailboxes (see migration AddEmailReading1730000023000)
      for (const sql of EMAIL_READING_SCHEMA) await this.dataSource.query(sql);

      // PF account (see migration AddPfAccount1730000025000)
      for (const sql of PF_SCHEMA) await this.dataSource.query(sql);

      // Self transfer sides (see migration AddTransferLegs1730000020000)
      for (const table of ['finance.transactions', 'finance.income_records']) {
        await this.dataSource.query(`
          ALTER TABLE ${table}
            ADD COLUMN IF NOT EXISTS counter_account_id TEXT,
            ADD COLUMN IF NOT EXISTS transfer_origin VARCHAR(16);
        `);
      }

      // Goal entries that came from a payment (see migration AddGoalPaymentLinks1730000021000)
      await this.dataSource.query(`
        ALTER TABLE wealth.goal_history
          ADD COLUMN IF NOT EXISTS source_txn_id TEXT,
          ADD COLUMN IF NOT EXISTS source_kind TEXT;
      `);
      await this.dataSource.query(`
        CREATE INDEX IF NOT EXISTS idx_goal_history_user_source
        ON wealth.goal_history (user_id, source_txn_id) WHERE source_txn_id IS NOT NULL;
      `);

      // A goal kept in several accounts (see migration AddGoalAccounts1730000022000)
      await this.dataSource.query(`ALTER TABLE wealth.savings_goals ADD COLUMN IF NOT EXISTS kept_in JSONB;`);
      await this.dataSource.query(`ALTER TABLE wealth.goal_history ADD COLUMN IF NOT EXISTS bank_id TEXT;`);

      this.logger.log('BankProfile, SavingsGoal, Budget, Exclusion, AppliedOps & EncryptionAtRest schema checks completed successfully.');
    } catch (e: any) {
      this.logger.error(`Error checking/updating schema: ${e.message}`, e.stack);
    }
  }

  // In-memory mutex map to serialize sync requests per user
  private static userSyncLocks = new Map<string, Promise<any>>();

  private async withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prevLock = SyncService.userSyncLocks.get(userId) || Promise.resolve();
    let resolveLock: () => void;
    const currentLock = new Promise<void>((resolve) => {
      resolveLock = resolve;
    });
    SyncService.userSyncLocks.set(userId, currentLock);

    try {
      await prevLock;
      return await fn();
    } finally {
      resolveLock!();
      if (SyncService.userSyncLocks.get(userId) === currentLock) {
        SyncService.userSyncLocks.delete(userId);
      }
    }
  }

  /**
   * Runs `fn` over rows 50 at a time instead of one by one. The first row runs alone so the
   * user's key is loaded (and cached) once, rather than 50 parallel key unwraps.
   */
  private async decryptInBatches<T>(rows: T[], fn: (row: T) => Promise<void>, batchSize = 50): Promise<void> {
    if (rows.length === 0) return;
    await fn(rows[0]);
    for (let i = 1; i < rows.length; i += batchSize) {
      await Promise.all(rows.slice(i, i + batchSize).map(fn));
    }
  }

  /**
   * Last check before a reply: a row whose amount is still not a real number (unreadable, or a
   * legacy row with no amount at all) joins `unreadable`, so it is never sent as ₹0.
   */
  private markAmountless(rows: Array<{ id: string; amount?: unknown }>, unreadable: Set<string>, kind: string, userId: string) {
    for (const r of rows) {
      if (unreadable.has(r.id)) continue;
      if (toPaise(r.amount) === null) {
        unreadable.add(r.id);
        this.dataHealth?.record('amountless_row', `${kind} row ${r.id} has no readable amount; left out of the reply`, userId);
      }
    }
  }

  /**
   * Decrypts encrypted rows for a reply to the phone. A row that can't be read is left out and
   * its id returned, never sent with no amount: the phone would show it as ₹0 "Unknown
   * merchant" and, on a full sync, save that over its good copy. If the user's key itself
   * can't be loaded (for example the server started without FIELD_MASTER_KEY), no row could be
   * read, so the reply is a 503 and the phone keeps what it has.
   */
  private async readEncryptedRows<T extends { id: string; encAmount?: Buffer | null }>(
    userId: string,
    rows: T[],
    kind: 'transaction' | 'income',
    read: (row: T) => Promise<void>,
  ): Promise<Set<string>> {
    const unreadable = new Set<string>();
    if (rows.length === 0) return unreadable;
    // Key version stamped in the envelope (bytes 4–7); a shorter value is just an unreadable row
    const env = rows.find((r) => r.encAmount && r.encAmount.length >= 8)?.encAmount;
    if (env) {
      try {
        await this.fieldCipherService.getKeySession(userId, env.readUInt32BE(4));
      } catch (e: any) {
        this.logger.error(`Sync refused for user ${userId}: their encryption key could not be loaded (${e?.message || e})`);
        this.dataHealth?.record('sync_refused', `encryption key could not be loaded: ${e?.message || e}`, userId);
        throw new ServiceUnavailableException('Your data cannot be read right now. Please try again in a minute.');
      }
    }
    await this.decryptInBatches(rows, async (row) => {
      try {
        await read(row);
      } catch (e: any) {
        unreadable.add(row.id);
        this.logger.error(`Tampering alert: Failed to decrypt ${kind} row ${row.id}`, e?.stack);
        this.dataHealth?.record('decrypt_failure', `${kind} row ${row.id} could not be decrypted`, userId);
      }
    });
    return unreadable;
  }

  /**
   * Marks the user's data as changed, so the next GET /sync sends everything again instead of
   * "304 nothing changed". Called by the write paths below and, for every write request to
   * /sync, by SyncVersionInterceptor.
   */
  async invalidateUserSyncCache(userId: string) {
    await this.bumpSyncVersion(userId);
  }

  /**
   * Adds tagged ATM withdrawals to the user's Cash wallet (and takes back ones untagged,
   * edited or deleted). Run by SyncVersionInterceptor after every write to /sync, so every
   * path that changes a transaction is covered. Never throws: a failure is logged and the
   * next write tries again, since the step only ever applies what is still missing.
   */
  async reconcileCashWithdrawals(userId: string): Promise<void> {
    if (!userId) return;
    const readAmount: ReadAmount = async (row) => {
      if (row.amount != null && !isNaN(Number(row.amount))) return Math.abs(Number(row.amount));
      if (!row.enc_amount) return null;
      try {
        const dec = await this.fieldCipherService.decryptTransactionFields(userId, {
          id: row.id,
          encAmount: row.enc_amount,
          encMerchant: row.enc_text,
          rowVersion: BigInt(String(row.row_version ?? 1)),
        } as any);
        const n = Number(dec.amount);
        return Number.isFinite(n) ? Math.abs(n) : null;
      } catch {
        return null; // left as it is until it can be read
      }
    };
    try {
      const delta = await this.dataSource.transaction((m) => reconcileCashTopups(m, userId, readAmount));
      if (delta !== 0) this.logger.log(`Cash wallet moved by ${delta} from ATM withdrawals (user ${userId})`);
    } catch (e: any) {
      this.logger.warn(`Cash wallet ATM update failed for user ${userId}: ${e?.message || e}`);
    }
  }

  /**
   * Each user's sync version, kept in this server's memory (no Redis commands at all).
   * After a restart the map is empty, so every user gets a brand-new version and their phone
   * does one full sync, which is always correct. This relies on there being ONE server: with
   * several servers the version must move to a shared store again.
   */
  private static readonly syncVersions = new Map<string, number>();
  private static readonly MAX_TRACKED_VERSIONS = 50_000;

  /** A new version is the current time in microseconds: always above any earlier version. */
  private static freshSyncVersion(previous = 0): number {
    return Math.max(Date.now() * 1000, previous + 1);
  }

  /** Marks the user's data as changed. Never fails and never waits on the network. */
  async bumpSyncVersion(userId: string): Promise<void> {
    if (!userId) return;
    const versions = SyncService.syncVersions;
    if (versions.size >= SyncService.MAX_TRACKED_VERSIONS && !versions.has(userId)) versions.clear();
    versions.set(userId, SyncService.freshSyncVersion(versions.get(userId)));
  }

  /** The user's current sync version (created on first use). */
  async getSyncVersion(userId: string): Promise<string | null> {
    if (!userId) return null;
    const versions = SyncService.syncVersions;
    let version = versions.get(userId);
    if (version == null) {
      if (versions.size >= SyncService.MAX_TRACKED_VERSIONS) versions.clear();
      version = SyncService.freshSyncVersion();
      versions.set(userId, version);
    }
    return String(version);
  }

  /** Tests only. */
  static resetSyncVersionsForTest() {
    SyncService.syncVersions.clear();
  }

  /** The database's clock in milliseconds: the same clock that stamps server_changed_at. */
  private async dbNowMs(): Promise<number> {
    const rows = await this.dataSource.query(`SELECT (extract(epoch from clock_timestamp()) * 1000)::bigint AS now`);
    const now = Number(rows?.[0]?.now);
    if (!Number.isFinite(now) || now <= 0) throw new Error('database clock unavailable');
    return now;
  }

  /**
   * What GET /sync returns. With a valid `since` cursor the phone gets only what changed since
   * then; otherwise (old app, forced refresh, cursor too old, tracking not installed, or any
   * problem building the delta) it gets everything. Both replies carry the next cursor.
   */
  async syncForClient(userId: string, sinceRaw?: string | null) {
    if (!this.deltaSyncReady) return this.sync(userId);

    let cursor: number;
    try {
      cursor = await this.dbNowMs();
    } catch {
      return this.sync(userId);
    }

    const since = sinceRaw == null || sinceRaw === '' ? NaN : Number(sinceRaw);
    if (Number.isInteger(since) && since > cursor - DELTA_MAX_AGE_MS && since <= cursor + 60_000) {
      try {
        const delta = await this.syncDelta(userId, since, cursor);
        if (delta) return delta;
      } catch (err: any) {
        this.logger.warn(`Changed-only sync failed for user ${userId}, sending full data: ${err?.message || err}`);
      }
    }

    const full = await this.sync(userId);
    return { ...full, delta: false, cursor };
  }

  /**
   * Only the transactions and income that changed after `since` (deleted ones as ids), plus the
   * small lists in full (accounts, budgets, goals, exclusions). `totals` lets the phone check
   * that it ends up with exactly as many rows as the server holds, and ask for everything if not.
   * Returns null when the full data is the better answer.
   */
  async syncDelta(userId: string, since: number, cursor: number) {
    const from = since - DELTA_OVERLAP_MS;

    const [txRows, incRows, budgets, goals, bankProfiles, exclusions, counts] = await Promise.all([
      this.transactionRepository
        .createQueryBuilder('t')
        .where('t.userId = :userId', { userId })
        .andWhere('t.server_changed_at > :from', { from })
        .take(DELTA_MAX_ROWS + 1)
        .getMany(),
      this.incomeRecordRepository
        .createQueryBuilder('i')
        .where('i.userId = :userId', { userId })
        .andWhere('i.server_changed_at > :from', { from })
        .take(DELTA_MAX_ROWS + 1)
        .getMany(),
      this.budgetDeclarationRepository.find({ where: { userId, isDeleted: false } }),
      this.savingsGoalRepository.find({ where: { userId, isDeleted: false } }),
      this.bankProfileRepository.find({ where: { userId, isDeleted: false } }),
      this.budgetExclusionRepository.find({ where: { userId, isDeleted: false } }),
      this.dataSource.query(
        `SELECT
           (SELECT count(*) FROM finance.transactions WHERE user_id = $1 AND is_deleted = false) AS transactions,
           (SELECT count(*) FROM finance.income_records WHERE user_id = $1 AND is_deleted = false
              AND NOT (COALESCE(amount, 0) = 95000 AND id ~ '^income_[0-9]+_')) AS income`,
        [userId],
      ),
    ]);

    if (txRows.length > DELTA_MAX_ROWS || incRows.length > DELTA_MAX_ROWS) return null;

    const excludedTransactionIds = new Set((exclusions || []).map((e) => e.transactionId));

    const deletedTransactionIds = txRows.filter((t) => t.isDeleted).map((t) => t.id);
    const liveTransactions: any[] = txRows.filter((t) => !t.isDeleted);
    for (const tx of liveTransactions) tx.excludedFromBudget = excludedTransactionIds.has(tx.id);
    const unreadableTx = await this.readEncryptedRows(
      userId,
      liveTransactions.filter((tx) => tx.encAmount != null),
      'transaction',
      async (tx) => {
        const dec = await this.fieldCipherService.readTransactionDualRun(userId, tx);
        tx.amount = dec.amount;
        if (dec.merchant) tx.merchant = dec.merchant;
        await this.exposeCounterparty(userId, 'transactions', tx);
      },
    );
    this.markAmountless(liveTransactions, unreadableTx, 'transaction', userId);
    const transactions = liveTransactions.filter((tx) => !unreadableTx.has(tx.id));

    // Same legacy mock-income filter as the full sync
    const isMockIncome = (inc: IncomeRecord) => inc.amount === 95000 && /^income_\d+_/.test(inc.id);
    const deletedIncomeIds = incRows.filter((i) => i.isDeleted || isMockIncome(i)).map((i) => i.id);
    const liveIncome = incRows.filter((i) => !i.isDeleted && !isMockIncome(i));
    const unreadableInc = await this.readEncryptedRows(
      userId,
      liveIncome.filter((inc) => inc.encAmount != null),
      'income',
      async (inc) => {
        const dec = await this.fieldCipherService.readIncomeDualRun(userId, inc);
        inc.amount = dec.amount;
        if (dec.source) inc.source = dec.source;
        await this.exposeCounterparty(userId, 'income', inc);
      },
    );
    this.markAmountless(liveIncome, unreadableInc, 'income', userId);
    const incomeRecords = liveIncome.filter((inc) => !unreadableInc.has(inc.id));

    const now = Date.now();
    for (const bank of bankProfiles) {
      bank.lastSyncTimestamp = now;
      if (bank.accountType === 'Savings' && Number(bank.currentBalance) < 0) bank.currentBalance = 0;
    }

    return {
      delta: true,
      cursor,
      transactions,
      deletedTransactionIds,
      incomeRecords,
      deletedIncomeIds,
      // Left out because they could not be read: the phone keeps its own copy of these
      unreadableTransactionIds: [...unreadableTx],
      unreadableIncomeIds: [...unreadableInc],
      // Proof of exactly the rows above; the phone checks it before applying
      manifest: buildManifest(transactions, incomeRecords),
      totals: {
        transactions: Number(counts?.[0]?.transactions ?? -1),
        incomeRecords: Number(counts?.[0]?.income ?? -1),
      },
      body: bankProfiles,
      budgets,
      goals,
      bankProfiles,
      excludedTransactionIds: [...excludedTransactionIds],
    };
  }

  async sync(userId: string) {
    this.logger.debug(`Performing data synchronization for user: ${userId}`);

    const [rawTransactions, budgets, goals, bankProfiles, rawIncomeRecords, exclusions, txTombstones, incTombstones] = await Promise.all([
      this.transactionRepository.find({ where: { userId, isDeleted: false }, order: { timestamp: 'DESC' } }),
      this.budgetDeclarationRepository.find({ where: { userId, isDeleted: false } }),
      this.savingsGoalRepository.find({ where: { userId, isDeleted: false } }),
      this.bankProfileRepository.find({ where: { userId, isDeleted: false } }),
      this.incomeRecordRepository.find({ where: { userId, isDeleted: false }, order: { timestamp: 'DESC' } }),
      this.budgetExclusionRepository.find({ where: { userId, isDeleted: false } }),
      // Deleted rows (kept 30 days): the phone removes a row only when it is named here
      this.transactionRepository.find({ where: { userId, isDeleted: true }, select: { id: true } }).catch(() => []),
      this.incomeRecordRepository.find({ where: { userId, isDeleted: true }, select: { id: true } }).catch(() => []),
    ]);

    // Purge any legacy synthetic mock income records
    const isMockIncome = (inc: IncomeRecord) => inc.amount === 95000 && /^income_\d+_/.test(inc.id);
    const liveIncome = (rawIncomeRecords || []).filter((inc) => !isMockIncome(inc));

    // Read and verify encrypted income records (in parallel batches); unreadable ones are left out
    const unreadableInc = await this.readEncryptedRows(
      userId,
      liveIncome.filter((inc) => inc.encAmount != null),
      'income',
      async (inc) => {
        const dec = await this.fieldCipherService.readIncomeDualRun(userId, inc);
        inc.amount = dec.amount;
        if (dec.source) inc.source = dec.source;
        await this.exposeCounterparty(userId, 'income', inc);
      },
    );
    this.markAmountless(liveIncome, unreadableInc, 'income', userId);
    const incomeRecords = liveIncome.filter((inc) => !unreadableInc.has(inc.id));

    const excludedTransactionIds = new Set((exclusions || []).map((e) => e.transactionId));

    // Decrypt FIRST: the duplicate check below compares amounts and merchants, and on an
    // encrypted row those are empty until decrypted (two different payments would look the
    // same). Unreadable rows are left out of the reply and out of the duplicate check.
    const unreadableTx = await this.readEncryptedRows(
      userId,
      rawTransactions.filter((tx) => tx.encAmount != null),
      'transaction',
      async (tx) => {
        const dec = await this.fieldCipherService.readTransactionDualRun(userId, tx);
        tx.amount = dec.amount;
        if (dec.merchant) tx.merchant = dec.merchant;
        await this.exposeCounterparty(userId, 'transactions', tx);
      },
    );
    this.markAmountless(rawTransactions, unreadableTx, 'transaction', userId);
    const readable = rawTransactions.filter((tx) => !unreadableTx.has(tx.id));

    const duplicateIdsToDelete = findDuplicateTransactionIds(readable);
    const duplicates = new Set(duplicateIdsToDelete);
    const transactions: any[] = [];
    for (const tx of readable) {
      if (duplicates.has(tx.id)) continue;
      (tx as any).excludedFromBudget = excludedTransactionIds.has(tx.id);
      transactions.push(tx);
    }

    if (duplicateIdsToDelete.length > 0) {
      this.logger.log(`Cleaning up ${duplicateIdsToDelete.length} duplicate transactions for user: ${userId}`);
      // One by one through updateLedgerRow: each soft delete raises row_version and re-encrypts
      (async () => {
        for (const dupId of duplicateIdsToDelete) {
          await this.updateLedgerRow(userId, 'transactions', dupId, { isDeleted: true });
        }
      })().catch((err) => this.logger.warn(`Failed to soft-delete duplicate transactions: ${err?.message || err}`));
    }

    const now = Date.now();
    for (const bank of bankProfiles) {
      bank.lastSyncTimestamp = now;
      if (bank.accountType === 'Savings' && Number(bank.currentBalance) < 0) {
        // Shown as 0, but the stored value is left alone and logged: a negative savings
        // balance means the tracked balance has drifted and should be looked at, not hidden.
        this.logger.warn(`Savings balance below zero for bank ${bank.id} (user ${userId}): ${bank.currentBalance}`);
        bank.currentBalance = 0;
      }
    }

    const result = {
      transactions,
      body: bankProfiles, // Keep matching controller structures if they expect specific returns
      budgets,
      goals,
      bankProfiles,
      incomeRecords,
      excludedTransactionIds: [...excludedTransactionIds],
      // Left out because they could not be read: the phone keeps its own copy of these
      unreadableTransactionIds: [...unreadableTx],
      unreadableIncomeIds: [...unreadableInc],
      // Rows the phone may remove: deleted ones and the duplicates removed just now. A row
      // missing from this reply but not named here is not a delete (the phone's guard rails)
      deletedTransactionIds: [...(txTombstones || []).map((t) => t.id), ...duplicateIdsToDelete],
      deletedIncomeIds: [
        ...(incTombstones || []).map((i) => i.id),
        ...(rawIncomeRecords || []).filter(isMockIncome).map((i) => i.id),
      ],
      // Proof of exactly the rows above; the phone checks it before applying
      manifest: buildManifest(transactions, incomeRecords),
    };

    return result;
  }

  /**
   * Ids are chosen by the phone and are unique across all users. Before saving a new row under
   * such an id, make sure the id is not already someone else's row: saving would otherwise
   * overwrite that row and hand it to the caller.
   */
  private async assertIdNotOwnedByAnother(repo: Repository<any>, id: unknown, userId: string) {
    if (id == null || id === '') return;
    if (typeof id !== 'string' || id.length > 120) throw new BadRequestException('Invalid id.');
    const row = await repo.findOne({ where: { id }, select: { id: true, userId: true } });
    if (row && row.userId !== userId) {
      throw new ConflictException('This item could not be saved. Please try again.');
    }
  }

  /** Statement and screenshot scans use the AI: each person gets a daily number of them. */
  async assertScanQuota(userId: string) {
    const quota = await this.aiService.consumeDailyQuota(userId, 'scan');
    if (!quota.allowed) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: 'AI_SCAN_LIMIT',
          message: `You've scanned ${quota.limit} statements or screenshots today, which is the daily limit. It resets at midnight.`,
          limit: quota.limit,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * A row the 30-day purge erased must not come back from an old device or a stale screen.
   * New items always get new IDs, so this never blocks real new data.
   */
  private async rejectIfErased(table: string, id: string | null | undefined) {
    if (await isErasedRow(this.dataSource, table, id)) {
      throw new GoneException('This item was deleted and can no longer be changed.');
    }
  }

  async createBankProfile(
    userId: string,
    data: {
      id: string;
      bankName: string;
      accountNumberSuffix: string;
      currentBalance: number;
      accountType?: string;
      smsSenderId?: string;
      upiId?: string;
      customKeywords?: string;
      smsConsent?: boolean;
      creditLimit?: number | null;
      billDueDay?: number | null;
      cardName?: string | null;
    },
  ) {
    this.logger.log(`Creating/updating bank profile for user: ${userId} (${data.id})`);
    await this.rejectIfErased('core.bank_profiles', data.id);

    let existing = await this.bankProfileRepository.findOne({
      where: [
        { id: data.id, userId, isDeleted: false },
        // A named credit card only matches a card of the same name: two cards from one bank stay apart
        {
          userId,
          bankName: data.bankName,
          accountNumberSuffix: data.accountNumberSuffix,
          isDeleted: false,
          ...(cleanCardName(data.cardName) ? { cardName: cleanCardName(data.cardName)! } : {}),
        },
      ],
    });

    if (existing) {
      existing.bankName = data.bankName;
      existing.accountNumberSuffix = data.accountNumberSuffix;
      existing.currentBalance = Math.round(Number(data.currentBalance || 0) * 100) / 100;
      existing.accountType = data.accountType || existing.accountType || 'Savings';
      existing.smsSenderId = data.smsSenderId || null;
      existing.upiId = data.upiId || null;
      existing.customKeywords = data.customKeywords || null;
      if (data.smsConsent !== undefined) {
        existing.smsConsent = data.smsConsent;
      }
      if (data.creditLimit !== undefined) existing.creditLimit = cleanCreditLimit(data.creditLimit);
      if (data.billDueDay !== undefined) existing.billDueDay = cleanBillDueDay(data.billDueDay);
      if (data.cardName !== undefined) existing.cardName = cleanCardName(data.cardName);
      existing.updatedAt = Date.now();
      await this.invalidateUserSyncCache(userId);
      return this.bankProfileRepository.save(existing);
    }

    await this.assertIdNotOwnedByAnother(this.bankProfileRepository, data.id, userId);
    const bankProfile = this.bankProfileRepository.create({
      id: data.id,
      userId,
      bankName: data.bankName,
      accountType: data.accountType || 'Savings',
      accountNumberSuffix: data.accountNumberSuffix,
      currentBalance: Math.round(Number(data.currentBalance || 0) * 100) / 100,
      smsSenderId: data.smsSenderId || null,
      upiId: data.upiId || null,
      customKeywords: data.customKeywords || null,
      smsConsent: data.smsConsent !== undefined ? data.smsConsent : true,
      creditLimit: cleanCreditLimit(data.creditLimit),
      billDueDay: cleanBillDueDay(data.billDueDay),
      cardName: cleanCardName(data.cardName),
      lastSyncTimestamp: Date.now(),
      updatedAt: Date.now(),
      isDeleted: false,
    });
    await this.invalidateUserSyncCache(userId);
    return this.bankProfileRepository.save(bankProfile);
  }

  async deleteBankProfile(userId: string, id: string) {
    this.logger.log(`Deleting bank profile: ${id} for user: ${userId}`);
    // Only the owner's own account: never look the id up without the user
    const bankProfile = await this.bankProfileRepository.findOne({
      where: { id, userId, isDeleted: false },
    });
    if (!bankProfile) {
      throw new BadRequestException('Bank profile not found or already deleted.');
    }
    bankProfile.isDeleted = true;
    bankProfile.updatedAt = Date.now();
    await this.bankProfileRepository.save(bankProfile);
    await this.invalidateUserSyncCache(userId);
    return { success: true, message: 'Bank account unlinked successfully.' };
  }

  async getNetWorthSnapshots(userId: string) {
    this.logger.log(`Fetching net worth snapshots for user: ${userId}`);
    return this.netWorthSnapshotRepository.find({
      where: { userId, isDeleted: false },
      order: { timestamp: 'ASC' },
    });
  }

  /**
   * For the app: puts the readable counterparty key on a row ("vpa:rohit.c@okaxis") and drops
   * the encrypted copy. A row whose key can't be read simply goes without it.
   */
  private async exposeCounterparty(userId: string, ledger: 'transactions' | 'income', row: any): Promise<void> {
    if (row.encCounterparty) {
      const key = await this.fieldCipherService.decryptCounterparty(userId, ledger, row.id, row.encCounterparty);
      if (key) row.counterpartyKey = key;
    }
    delete row.encCounterparty;
  }

  async getIncomeRecords(userId: string) {
    this.logger.log(`Fetching income records for user: ${userId}`);
    const records = await this.incomeRecordRepository.find({
      where: { userId, isDeleted: false },
      order: { timestamp: 'DESC' },
    });
    const filtered = (records || []).filter(
      (inc) => !(inc.amount === 95000 && /^income_\d+_/.test(inc.id)),
    );
    const unreadable = await this.readEncryptedRows(
      userId,
      filtered.filter((inc) => inc.encAmount != null),
      'income',
      async (inc) => {
        const dec = await this.fieldCipherService.readIncomeDualRun(userId, inc);
        inc.amount = dec.amount;
        if (dec.source) inc.source = dec.source;
        await this.exposeCounterparty(userId, 'income', inc);
      },
    );
    return unreadable.size > 0 ? filtered.filter((inc) => !unreadable.has(inc.id)) : filtered;
  }

  async updateTransactionCategory(
    userId: string,
    id: string,
    category: string,
    merchant?: string,
    updateMerchantRule: boolean = false,
  ) {
    const tx = await this.transactionRepository.findOne({ where: { id, userId, isDeleted: false } });
    if (!tx) {
      throw new BadRequestException('Transaction not found or deleted.');
    }
    // Through updateLedgerRowWith: a plain save would not raise row_version (the database refuses that)
    await this.dataSource.transaction(async (m) => {
      await this.updateLedgerRowWith(m, userId, 'transactions', id, { category });
      // Tagged away from Self transfer: the other side leaves the transfer (or goes, if the app added it)
      if (tx.transferGroupId && transferLinkerEnabled()) {
        const leg = { amount: 0, timestamp: Number(tx.timestamp), bankProfileId: tx.bankProfileId ?? null, isDeleted: false };
        await this.transferLinker.keepOtherSideTrue(
          m,
          userId,
          'transactions',
          id,
          { ...leg, category: tx.category ?? null, transferGroupId: tx.transferGroupId, transferOrigin: tx.transferOrigin ?? null },
          { ...leg, category },
        );
      }
    });
    tx.category = category;
    await this.invalidateUserSyncCache(userId);

    const targetMerchant = merchant || tx.merchant;
    if (targetMerchant && updateMerchantRule === true) {
      await this.saveMerchantTagRule(userId, targetMerchant, category).catch(() => {});
    }

    return tx;
  }

  /** Custom tags the user created, oldest first. */
  async getCustomTags(userId: string): Promise<{ name: string }[]> {
    const rows = await this.dataSource.query(
      `SELECT name FROM finance.user_custom_tags WHERE user_id = $1 ORDER BY created_at ASC LIMIT $2`,
      [userId, SyncService.MAX_CUSTOM_TAGS],
    );
    return rows.map((r: any) => ({ name: r.name }));
  }

  /**
   * Saves custom tags (one or many). Names are matched without case, so "Haircut" and
   * "haircut" are one tag; an existing tag keeps its first spelling. Returns the full list.
   */
  async addCustomTags(userId: string, names: unknown): Promise<{ name: string }[]> {
    const list = (Array.isArray(names) ? names : [names])
      .map((n) => (typeof n === 'string' ? n.replace(/\s+/g, ' ').trim() : ''))
      .filter((n) => n.length >= 2 && n.length <= SyncService.MAX_CUSTOM_TAG_LENGTH)
      .slice(0, SyncService.MAX_CUSTOM_TAGS);
    if (!list.length) throw new BadRequestException('Tag names must be 2 to 40 characters.');

    const [{ count }] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS count FROM finance.user_custom_tags WHERE user_id = $1`,
      [userId],
    );
    let room = SyncService.MAX_CUSTOM_TAGS - Number(count);
    const now = Date.now();
    for (const name of list) {
      if (room <= 0) break;
      // A name that already exists is skipped and doesn't use up room
      const inserted = await this.dataSource.query(
        `INSERT INTO finance.user_custom_tags (user_id, name_normalized, name, created_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, name_normalized) DO NOTHING
         RETURNING name`,
        [userId, name.toLowerCase(), name, now],
      );
      if (inserted.length) room--;
    }
    return this.getCustomTags(userId);
  }

  /** Names the user gave payees, oldest first (the phone keeps the newest when it trims). */
  async getMerchantAliases(userId: string): Promise<Array<AliasRow & { updatedAt: number }>> {
    const rows = await this.dataSource.query(
      `SELECT spoken_key, name, updated_at FROM finance.user_merchant_aliases
       WHERE user_id = $1 ORDER BY updated_at ASC LIMIT $2`,
      [userId, MAX_ALIASES_PER_USER],
    );
    return rows.map((r: any) => ({ spokenKey: r.spoken_key, name: r.name, updatedAt: Number(r.updated_at) }));
  }

  /** Saves aliases ({ aliases: [{ spoken, name }] }); the newest 500 per user are kept. */
  async saveMerchantAliases(userId: string, body: unknown): Promise<{ saved: number }> {
    const list = cleanAliases(body);
    if (!list.length) return { saved: 0 };
    await this.dataSource.query(
      `INSERT INTO finance.user_merchant_aliases (user_id, spoken_key, name, updated_at)
       SELECT $1, t.k, t.n, $4 FROM unnest($2::text[], $3::text[]) AS t(k, n)
       ON CONFLICT (user_id, spoken_key) DO UPDATE SET name = EXCLUDED.name, updated_at = EXCLUDED.updated_at`,
      [userId, list.map((a) => a.spokenKey), list.map((a) => a.name), Date.now()],
    );
    await this.dataSource.query(
      `DELETE FROM finance.user_merchant_aliases WHERE user_id = $1 AND spoken_key IN (
         SELECT spoken_key FROM finance.user_merchant_aliases WHERE user_id = $1
         ORDER BY updated_at DESC OFFSET $2)`,
      [userId, MAX_ALIASES_PER_USER],
    );
    return { saved: list.length };
  }

  private static readonly MAX_CUSTOM_TAGS = 100;
  private static readonly MAX_CUSTOM_TAG_LENGTH = 40;

  async saveMerchantTagRule(userId: string, merchant: string, tag: string) {
    if (!merchant || !tag) return null;
    // Same key as the app (normalizeMerchantName): Hindi names are kept, not emptied
    const norm = merchantKey(merchant);
    if (!norm) return null;

    let existing = await this.userMerchantTagRepository.findOne({
      where: { userId, merchantNormalized: norm },
    });

    const now = Date.now();
    if (existing) {
      existing.tag = tag;
      existing.updatedAt = now;
      await this.userMerchantTagRepository.save(existing);
      this.logger.log(`Updated merchant tag rule for user ${userId}: "${norm}" -> "${tag}"`);
      return existing;
    }

    const newRule = this.userMerchantTagRepository.create({
      id: `rule_${now}_${Math.random().toString(36).substr(2, 9)}`,
      userId,
      merchantNormalized: norm,
      tag,
      createdAt: now,
      updatedAt: now,
    });
    await this.userMerchantTagRepository.save(newRule);
    this.logger.log(`Created new merchant tag rule for user ${userId}: "${norm}" -> "${tag}"`);
    return newRule;
  }

  async deleteMerchantTagRule(userId: string, merchant: string) {
    if (!merchant) return { success: false };
    // Same key as the app (normalizeMerchantName): Hindi names are kept, not emptied
    const norm = merchantKey(merchant);
    if (!norm) return { success: false };

    const existing = await this.userMerchantTagRepository.findOne({
      where: { userId, merchantNormalized: norm },
    });
    if (existing) {
      await this.userMerchantTagRepository.remove(existing);
      this.logger.log(`Deleted merchant tag rule for user ${userId}: "${norm}"`);
    }
    return { success: true };
  }

  /**
   * The user's saved answers per SMS template, newest first. Each carries a label: the name on
   * the latest payment of that template (decrypted for the user), or null if none can be read.
   */
  async getSmsTemplateRules(userId: string): Promise<
    Array<{ templateKey: string; answer: TemplateAnswer; updatedAt: number; label: string | null }>
  > {
    let rules: any[] = [];
    try {
      rules = await this.dataSource.query(
        `SELECT template_key, answer, updated_at FROM finance.sms_template_rules WHERE user_id = $1 ORDER BY updated_at DESC`,
        [userId],
      );
    } catch {
      return [];
    }
    if (!rules.length) return [];
    const labels = new Map<string, string>();
    try {
      const keys = rules.map((r) => r.template_key);
      const latestIncome = await this.dataSource.query(
        `SELECT DISTINCT ON (template_key) template_key, id, enc_amount, enc_source, row_version
           FROM finance.income_records
          WHERE user_id = $1 AND template_key = ANY($2) AND enc_amount IS NOT NULL
          ORDER BY template_key, timestamp DESC`,
        [userId, keys],
      );
      for (const row of latestIncome || []) {
        try {
          const dec = await this.fieldCipherService.decryptIncomeFields(userId, {
            id: row.id,
            encAmount: row.enc_amount,
            encSource: row.enc_source,
            rowVersion: BigInt(row.row_version ?? 1),
          } as any);
          if (dec.source) labels.set(row.template_key, dec.source);
        } catch {
          // unreadable: no label
        }
      }
      const missing = keys.filter((k) => !labels.has(k));
      if (missing.length) {
        const latestSpend = await this.dataSource.query(
          `SELECT DISTINCT ON (template_key) template_key, id, enc_amount, enc_merchant, row_version
             FROM finance.transactions
            WHERE user_id = $1 AND template_key = ANY($2) AND enc_amount IS NOT NULL
            ORDER BY template_key, timestamp DESC`,
          [userId, missing],
        );
        for (const row of latestSpend || []) {
          try {
            const dec = await this.fieldCipherService.decryptTransactionFields(userId, {
              id: row.id,
              encAmount: row.enc_amount,
              encMerchant: row.enc_merchant,
              rowVersion: BigInt(row.row_version ?? 1),
            } as any);
            if (dec.merchant) labels.set(row.template_key, dec.merchant);
          } catch {
            // unreadable: no label
          }
        }
      }
    } catch {
      // no labels
    }
    return rules.map((r) => ({
      templateKey: String(r.template_key),
      answer: r.answer as TemplateAnswer,
      updatedAt: Number(r.updated_at),
      label: labels.get(r.template_key) ?? null,
    }));
  }

  /** Forgets one saved answer: the next SMS of that template is handled as usual again. */
  async deleteSmsTemplateRule(userId: string, templateKey: string) {
    if (!/^tpl_[0-9a-f]{8}$/.test(templateKey || '')) throw new BadRequestException('Unknown message type.');
    await this.dataSource.query(`DELETE FROM finance.sms_template_rules WHERE user_id = $1 AND template_key = $2`, [
      userId,
      templateKey,
    ]);
    return { success: true };
  }

  async getUserMerchantTagRules(userId: string) {
    if (!userId) return [];
    return this.userMerchantTagRepository.find({
      where: { userId },
      order: { updatedAt: 'DESC' },
    });
  }

  async syncOcrTransactions(userId: string, data: OcrSyncDto, from?: string) {
    const detectedFrom = pickSource(from, SCAN_SOURCES);
    // App builds before /sync/sms-catchup send inbox re-scans here. SMS rows carry a text hash;
    // statement and screenshot rows never do. Route them to SMS rules (outside the lock: it takes its own).
    if (data.transactions?.length > 0 && data.transactions.every((t) => !!t.contentId)) {
      return this.syncSmsCatchup(userId, data);
    }
    return this.withUserLock(userId, async () => {
      this.logger.log(`Syncing OCR transactions for user ${userId}, bank: ${data.bankProfileId || 'unassigned'}`);
      
      const isUnassigned = !data.bankProfileId || data.bankProfileId === 'unassigned';
      let bank: BankProfile | null = null;
      if (!isUnassigned) {
        bank = await this.bankProfileRepository.findOne({
          where: { id: data.bankProfileId, userId, isDeleted: false },
        });
        if (!bank) {
          throw new BadRequestException('Bank account profile not found.');
        }
      }

      const [existingTxs, existingIncome] = await Promise.all([
        this.transactionRepository.find({
          where: isUnassigned
            ? { userId, isDeleted: false }
            : { userId, bankProfileId: data.bankProfileId, isDeleted: false },
        }),
        this.incomeRecordRepository.find({
          where: isUnassigned
            ? { userId, isDeleted: false }
            : { userId, bankProfileId: data.bankProfileId, isDeleted: false },
        }),
      ]);

      // The same bank reference may already be saved in another account (or with none)
      const refs = Array.from(
        new Set(data.transactions.filter((t) => t.referenceId).map((t) => `ref_${String(t.referenceId).trim()}`)),
      );
      if (refs.length > 0 && !isUnassigned) {
        const [refTxs, refIncome] = await Promise.all([
          this.transactionRepository.find({ where: { userId, smsId: In(refs), isDeleted: false } }),
          this.incomeRecordRepository.find({ where: { userId, smsId: In(refs), isDeleted: false } }),
        ]);
        const have = new Set([...existingTxs, ...existingIncome].map((r) => r.id));
        existingTxs.push(...refTxs.filter((r) => !have.has(r.id)));
        existingIncome.push(...refIncome.filter((r) => !have.has(r.id)));
      }

      // Existing rows must be READ before the duplicate check: an unread row looks like no row,
      // and the import would add a copy. Any row that can't be read stops the import (503).
      const unreadableExisting = new Set<string>([
        ...(await this.readEncryptedRows(userId, existingTxs.filter((tx) => tx.encAmount != null), 'transaction', async (tx) => {
          const dec = await this.fieldCipherService.readTransactionDualRun(userId, tx);
          tx.amount = dec.amount;
          if (dec.merchant) tx.merchant = dec.merchant;
        })),
        ...(await this.readEncryptedRows(userId, existingIncome.filter((inc) => inc.encAmount != null), 'income', async (inc) => {
          const dec = await this.fieldCipherService.readIncomeDualRun(userId, inc);
          inc.amount = dec.amount;
          if (dec.source) inc.source = dec.source;
        })),
      ]);
      if (unreadableExisting.size > 0) this.refuseUnreadable('statement import', unreadableExisting.size, userId);

      let addedTransactionsCount = 0;
      let addedIncomeCount = 0;
      let netBalanceChange = 0;

      const newTransactions: Transaction[] = [];
      const newIncomeRecords: IncomeRecord[] = [];

      // Pre-fetch user merchant tag rules once to eliminate N+1 queries in the loop
      const preloadedRules = userId
        ? await this.userMerchantTagRepository.find({ where: { userId } }).catch(() => [])
        : [];

      // Helper to compute exact millisecond timestamp from date, time, and client timestamp
      const parseExactTimestamp = (dateStr?: string, timeStr?: string | null, clientTimestamp?: number | null, index = 0): number => {
        if (clientTimestamp && !isNaN(Number(clientTimestamp)) && Number(clientTimestamp) > 0) {
          const clientMs = Number(clientTimestamp);
          const cDate = new Date(clientMs);
          // If the timestamp came without seconds (seconds === 0 and ms === 0), add sequential second offset
          if (cDate.getSeconds() === 0 && cDate.getMilliseconds() === 0 && index > 0) {
            return clientMs + (index * 1000);
          }
          return clientMs;
        }
        if (!dateStr) return Date.now();

        // Printed dates and times are Indian time, whatever time zone this server runs in
        const now = new Date(Date.now() + IST_OFFSET_MS);
        const currentYear = now.getUTCFullYear();

        let year = currentYear;
        let month = now.getUTCMonth();
        let day = now.getUTCDate();

        const trimmed = dateStr.trim();
        const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
        const dmyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
        const textMatch = trimmed.match(/^(\d{1,2})\s*[-/.\s]?\s*([a-zA-Z]+)(?:\s*[-/.\s]?\s*(\d{2,4}))?$/);

        const MONTH_MAP: Record<string, number> = {
          jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
          jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
        };

        if (isoMatch) {
          year = parseInt(isoMatch[1], 10);
          month = parseInt(isoMatch[2], 10) - 1;
          day = parseInt(isoMatch[3], 10);
        } else if (dmyMatch) {
          day = parseInt(dmyMatch[1], 10);
          month = parseInt(dmyMatch[2], 10) - 1;
          year = parseInt(dmyMatch[3], 10);
          if (year < 100) year += 2000;
        } else if (textMatch) {
          day = parseInt(textMatch[1], 10);
          const mStr = textMatch[2].toLowerCase().slice(0, 3);
          month = MONTH_MAP[mStr] !== undefined ? MONTH_MAP[mStr] : now.getUTCMonth();
          if (textMatch[3]) {
            let yVal = parseInt(textMatch[3], 10);
            if (yVal < 100) yVal += 2000;
            year = yVal;
          } else {
            year = currentYear;
          }
        } else {
          const d = new Date(trimmed);
          if (!isNaN(d.getTime())) {
            year = d.getFullYear();
            month = d.getMonth();
            day = d.getDate();
          }
        }

        // Safety clamp: if older than currentYear - 1 or in future, default to currentYear
        if (year < currentYear - 1 || year > currentYear + 1) {
          year = currentYear;
        }

        let hours = 12;
        let minutes = 0;
        let seconds = 0;

        if (timeStr && timeStr.trim()) {
          const clock = readClock(timeStr);
          if (clock) {
            hours = clock.h;
            minutes = clock.m;
            seconds = clock.s ?? index % 60;
          }
        } else {
          // Statements without times: distribute by 1-second index offset to preserve exact statement sequence
          seconds = (index % 60);
          minutes = Math.floor(index / 60) % 60;
          hours = 12 + Math.floor(index / 3600);
        }

        const ms = Date.UTC(year, month, day, hours, minutes, seconds) - IST_OFFSET_MS;
        return isNaN(ms) ? Date.now() + index * 1000 : ms;
      };

      // Rows already saved (rules in duplicate-match.ts, the same ones the review page uses). Only
      // certain repeats are held back here; a "possible" one was the user's to decide there.
      const stamps = data.transactions.map((t, i) => parseExactTimestamp(t.date, t.time, t.timestamp, i));
      const refOf = (smsId?: string | null) => (smsId && smsId.startsWith('ref_') ? smsId : null);
      const repeats = matchDuplicates(
        data.transactions
          .map((t, i) => ({
            key: String(i),
            type: t.type,
            amount: Number(t.amount),
            date: new Date(stamps[i] + IST_OFFSET_MS).toISOString().slice(0, 10),
            time: t.time,
            name: t.merchant,
            referenceId: t.referenceId,
            accountId: isUnassigned ? null : data.bankProfileId,
            transfer: !!t.transferGroupId,
          }))
          .filter((_, i) => !data.transactions[i].addAnyway),
        indexSaved([
          ...existingTxs.map((tx) => ({
            id: tx.id, kind: 'debit' as const, bankProfileId: tx.bankProfileId, amount: Number(tx.amount), timestamp: Number(tx.timestamp),
            referenceId: refOf(tx.smsId), name: tx.merchant, transfer: !!tx.transferGroupId,
          })),
          ...existingIncome.map((inc) => ({
            id: inc.id, kind: 'credit' as const, bankProfileId: inc.bankProfileId, amount: Number(inc.amount), timestamp: Number(inc.timestamp),
            referenceId: refOf(inc.smsId), name: inc.source, transfer: !!inc.transferGroupId,
          })),
        ]),
      );

      for (let idx = 0; idx < data.transactions.length; idx++) {
        const item = data.transactions[idx];
        const amount = parseFloat(String(item.amount));
        if (isNaN(amount) || amount <= 0) continue;

        const exactTimestamp = stamps[idx];
        const parsedDate = new Date(exactTimestamp);
        if (isNaN(parsedDate.getTime())) continue;

        const itemRef = item.referenceId ? String(item.referenceId).trim() : undefined;
        // Added anyway: a reference that is already saved is left off, or the full sync would drop this as a repeat
        const refTaken = !!itemRef && [...existingTxs, ...existingIncome, ...newTransactions, ...newIncomeRecords].some((r) => r.smsId === `ref_${itemRef}`);
        const itemSmsId = item.addAnyway && (!itemRef || refTaken)
          ? `user_confirmed_${exactTimestamp}_${Math.random().toString(36).slice(2, 8)}`
          : item.smsId || (itemRef ? `ref_${itemRef}` : undefined);
        const isDuplicate = repeats.get(String(idx))?.level === 'certain';
        const isSameSms = (storedSmsId?: string | null): boolean =>
          !!storedSmsId &&
          ((!!item.smsId && storedSmsId === item.smsId) || (!!item.contentId && storedSmsId === item.contentId));

        // Rows of other accounts are only here for `repeats`, which also checks the amount
        const thisAccount = (r: { bankProfileId?: string | null }) => isUnassigned || r.bankProfileId === data.bankProfileId;
        const isIdenticalDebit = (tx: Transaction): boolean => {
          if (!thisAccount(tx)) return false;
          if (isSameSms(tx.smsId)) return true;
          if (itemRef && (tx.smsId === `ref_${itemRef}` || tx.smsId === itemRef || (tx as any).referenceId === itemRef)) return true;
          return false;
        };

        const isIdenticalCredit = (inc: IncomeRecord): boolean => {
          if (!thisAccount(inc)) return false;
          if (isSameSms((inc as any).smsId)) return true;
          if (itemRef && ((inc as any).smsId === `ref_${itemRef}` || (inc as any).smsId === itemRef || (inc as any).referenceId === itemRef)) return true;
          return false;
        };

        if (item.type === 'debit') {
          // Exact same SMS or Reference ID already processed — silently skip as idempotent no-op!
          if (!item.addAnyway && (existingTxs.some(isIdenticalDebit) || newTransactions.some(isIdenticalDebit))) {
            continue;
          }

          if (!isDuplicate) {
            const txId = 'tx_ocr_' + Math.random().toString(36).substr(2, 9);
            const newTx = this.transactionRepository.create({
              id: txId,
              userId,
              amount,
              category: item.category || (item.merchant ? await this.classifyCategory(item.merchant, userId, preloadedRules) : 'miscellaneous'),
              merchant: item.merchant || 'Merchant',
              timestamp: exactTimestamp,
              bankProfileId: isUnassigned ? null : data.bankProfileId,
              smsId: itemSmsId || 'ocr_extracted',
              transferGroupId: item.transferGroupId || null,
              detectedFrom,
              isAnomaly: amount > 5000,
              status: 'cleared',
              updatedAt: Date.now(),
              isDeleted: false,
            });
            (newTx as any)._balanceAfter = item.balanceAfter;
            newTransactions.push(newTx);
            addedTransactionsCount++;
            netBalanceChange -= amount;
          } else {
            // Do NOT silently drop! Dispatch an interactive duplicate alert under 'To review'
            const timeStr = new Date(exactTimestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
            this.notificationsService.sendNotification(userId, {
              title: `Potential Duplicate: ₹${amount}`,
              body: `We noticed another ₹${amount} at ${item.merchant || 'Merchant'} around ${timeStr} in your uploaded statement. Add this transaction?`,
              type: 'review',
              payload: {
                action: 'duplicate_transaction_review',
                source: 'upload',
                transactionData: {
                  amount,
                  type: 'debit',
                  merchant: item.merchant || 'Merchant',
                  category: item.category || 'miscellaneous',
                  timestamp: exactTimestamp,
                  bankProfileId: isUnassigned ? null : data.bankProfileId,
                  smsId: itemSmsId || 'ocr_duplicate_review',
                  detectedFrom: detectedFrom ?? undefined,
                  referenceId: itemRef || undefined,
                  balanceAfter: item.balanceAfter != null ? item.balanceAfter : undefined,
                },
              },
            }).catch((err) => this.logger.warn(`Failed to dispatch duplicate alert: ${err.message}`));
          }
        } else if (item.type === 'credit') {
          // Exact same SMS or Reference ID already processed — silently skip as idempotent no-op!
          if (!item.addAnyway && (existingIncome.some(isIdenticalCredit) || newIncomeRecords.some(isIdenticalCredit))) {
            continue;
          }

          if (!isDuplicate) {
            const incId = 'income_ocr_' + Math.random().toString(36).substr(2, 9);
            const newInc = this.incomeRecordRepository.create({
              id: incId,
              userId,
              amount,
              source: item.merchant || 'Direct Credit',
              category: item.category ? item.category.toLowerCase() : 'money_received',
              timestamp: exactTimestamp,
              bankProfileId: isUnassigned ? null : data.bankProfileId,
              // The reference, so the same credit is recognised next time
              smsId: itemSmsId || null,
              transferGroupId: item.transferGroupId || null,
              detectedFrom,
              updatedAt: Date.now(),
              isDeleted: false,
            });
            (newInc as any)._balanceAfter = item.balanceAfter;
            newIncomeRecords.push(newInc);
            addedIncomeCount++;
            netBalanceChange += amount;
          } else {
            const timeStr = new Date(exactTimestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
            this.notificationsService.sendNotification(userId, {
              title: `Potential Duplicate: ₹${amount}`,
              body: `We noticed another credit of ₹${amount} from ${item.merchant || 'Direct Credit'} around ${timeStr}. Add this income?`,
              type: 'review',
              payload: {
                action: 'duplicate_transaction_review',
                source: 'upload',
                transactionData: {
                  amount,
                  type: 'credit',
                  merchant: item.merchant || 'Direct Credit',
                  category: 'salary',
                  timestamp: exactTimestamp,
                  bankProfileId: isUnassigned ? null : data.bankProfileId,
                  smsId: itemSmsId || 'ocr_duplicate_review',
                  detectedFrom: detectedFrom ?? undefined,
                  referenceId: itemRef || undefined,
                  balanceAfter: item.balanceAfter != null ? item.balanceAfter : undefined,
                },
              },
            }).catch((err) => this.logger.warn(`Failed to dispatch duplicate alert: ${err.message}`));
          }
        }
      }

    if (!isUnassigned && bank) {
      if (data.applyBalanceChange === false) {
        // User explicitly toggled off balance update -> retain current balance
        this.logger.log(`User toggled off balance update for bank ${bank.bankName}. Balance preserved at ${bank.currentBalance}`);
      } else if (data.updatedBalance !== undefined && data.updatedBalance !== null && !isNaN(Number(data.updatedBalance))) {
        // Direct authoritative or user-confirmed updated balance
        bank.currentBalance = Math.round(parseFloat(String(data.updatedBalance)) * 100) / 100;
        bank.lastSyncTimestamp = Date.now();
        bank.updatedAt = Date.now();
        await this.bankProfileRepository.save(bank);
      } else if (addedTransactionsCount > 0 || addedIncomeCount > 0) {
        // Fallback: apply net flow of imported transactions directly to balance
        let applicableChange = 0;
        for (const tx of newTransactions) {
          applicableChange -= tx.amount;
        }
        for (const inc of newIncomeRecords) {
          applicableChange += inc.amount;
        }

        if (applicableChange !== 0) {
          const updatedBal = Math.round((parseFloat(String(bank.currentBalance || 0)) + applicableChange) * 100) / 100;
          bank.currentBalance = updatedBal;
          bank.lastSyncTimestamp = Date.now();
          bank.updatedAt = Date.now();
          await this.bankProfileRepository.save(bank);
        }
      }
    }

    if (newTransactions.length > 0) {
      for (const tx of newTransactions) {
        const rawAmt = tx.amount;
        const rawMerch = tx.merchant;
        const enc = await this.fieldCipherService.encryptTransactionFields(
          userId,
          tx.id,
          { amount: rawAmt, merchant: rawMerch },
        );
        tx.encAmount = enc.encAmount;
        tx.encMerchant = enc.encMerchant;
        tx.merchantIdx = enc.merchantIdx;
        tx.rowVersion = enc.rowVersion;
        (tx as any).amount = null;
        (tx as any).merchant = null;
      }
      await this.transactionRepository.save(newTransactions);
      await this.transferLinker.linkRows(userId, 'transactions', newTransactions.map((t) => t.id));
    }
    if (newIncomeRecords.length > 0) {
      for (const inc of newIncomeRecords) {
        const rawAmt = inc.amount;
        const rawSource = inc.source;
        const enc = await this.fieldCipherService.encryptIncomeFields(
          userId,
          inc.id,
          { amount: rawAmt, source: rawSource },
        );
        inc.encAmount = enc.encAmount;
        inc.encSource = enc.encSource;
        inc.sourceIdx = enc.sourceIdx;
        inc.rowVersion = enc.rowVersion;
        (inc as any).amount = null;
        (inc as any).source = null;
      }
      await this.incomeRecordRepository.save(newIncomeRecords);
      await this.transferLinker.linkRows(userId, 'income', newIncomeRecords.map((i) => i.id));
    }

    await this.invalidateUserSyncCache(userId);

    return {
      success: true,
      addedTransactionsCount,
      addedIncomeCount,
      updatedBalance: bank ? bank.currentBalance : null,
    };
    });
  }

  private async classifyCategory(
    merchantName: string,
    userId?: string,
    preloadedUserRules?: Array<{ merchantNormalized: string; tag: string }>,
    /** The SMS text, when there is one: lets phrases like "income tax" or "towards credit card" count */
    body?: string,
    /** The parser's SmsKind ("card_bill_payment", "emi_debit"...), checked after the user's rules */
    kind?: string,
  ): Promise<string> {
    const name = merchantKey(merchantName);

    if (!name && !body) return 'miscellaneous';

    // 1. The user's own rules: same name, same sound, or every word of a saved name (never part
    // of a word: a rule for "ola" doesn't tag "Coca Cola"). Same matching as the app (findSavedRule).
    // Rules passed in (even an empty list: the user has none) mean no database lookup per row
    let rules = preloadedUserRules;
    if (!rules && userId) {
      rules = await this.userMerchantTagRepository.find({ where: { userId } }).catch((err: any) => {
        this.logger.warn(`Failed to check user merchant rules: ${err?.message || err}`);
        return [];
      });
    }
    const prepared =
      rules && rules.length && name
        ? prepareRules(rules.filter((r) => r && r.tag).map((r) => ({ merchant: r.merchantNormalized, category: r.tag })))
        : undefined;

    // 2. Then what the message says, the brand dictionary and the shared rules: the same engine
    // as the app's SMS tagging and voice entry (category-engine.ts)
    return categoryForTransaction({ merchant: merchantName, body, type: 'debit', kind, rules: prepared }).category;
  }

  /**
   * Tag for a transaction read from a statement or screenshot. The user's own rules and the
   * shared keyword rules know brands exactly, so they come first; the AI's pick fills in the
   * rest, and only when it is one of the app's tags (never a made-up "General" tag).
   */
  async scanCategory(
    tx: { merchant: string; category?: string; type?: string },
    userId: string,
    userRules?: Array<{ merchantNormalized: string; tag: string }>,
  ): Promise<string> {
    const ai = normalizeScanCategory(tx.category);
    if (tx.type === 'credit') {
      return ai && SCAN_CREDIT_TAGS.has(ai) ? ai : categoryForTransaction({ merchant: tx.merchant, type: 'credit' }).category;
    }
    const ruled = await this.classifyCategory(tx.merchant, userId, userRules);
    if (ruled !== 'miscellaneous') return ruled;
    return ai && !SCAN_CREDIT_TAGS.has(ai) ? ai : 'miscellaneous';
  }

  async processScreenshotUpload(userId: string, bankProfileId: string, imageBuffer: Buffer, mimeType: string) {
    this.logger.log(`Extracting screenshot data via Vision AI for user ${userId}, bank: ${bankProfileId}`);
    const bank = await this.bankProfileRepository.findOne({
      where: { id: bankProfileId, userId, isDeleted: false },
    });
    if (!bank) {
      throw new BadRequestException('Bank account profile not found.');
    }

    const ocrResult = await this.aiService.parseImageOcr(imageBuffer, mimeType || 'image/jpeg');
    if (!ocrResult.isValid || !ocrResult.transactions || ocrResult.transactions.length === 0) {
      const errorMsg = ocrResult.rejectionReason || 'No transactions could be extracted from this screenshot. Please upload a clear bank transaction screenshot.';
      this.logger.warn(`[Screenshot Validation Rejection] User: ${userId}, Reason: ${errorMsg}`);
      throw new BadRequestException(errorMsg);
    }

    const userRules = await this.userMerchantTagRepository.find({
      where: { userId },
    }).catch(() => []);

    const enrichedTransactions = await Promise.all(
      ocrResult.transactions.map(async (tx, idx) => ({
        id: `extracted_${Date.now()}_${idx}`,
        date: tx.date,
        time: tx.time ?? null,
        timestamp: tx.timestamp ?? null,
        amount: tx.amount,
        type: tx.type,
        merchant: tx.merchant,
        category: await this.scanCategory(tx, userId, userRules),
        balanceAfter: tx.balanceAfter ?? null,
        referenceId: tx.referenceId ?? null,
      }))
    );

    return {
      success: true,
      bankProfileId,
      detectedFinalBalance: ocrResult.finalDetectedBalance ?? null,
      transactions: enrichedTransactions,
    };
  }

  async syncStatementFile(userId: string, bankProfileId: string, fileBuffer: Buffer, mimeType?: string, password?: string) {
    this.logger.log(`Extracting bank statement data for user ${userId}, bank: ${bankProfileId}`);

    const bank = await this.bankProfileRepository.findOne({
      where: { id: bankProfileId, userId, isDeleted: false },
    });
    if (!bank) {
      throw new BadRequestException('Bank account profile not found.');
    }

    let transactions: any[] = [];
    let detectedFinalBalance: number | null = null;

    if (mimeType && mimeType.startsWith('image/')) {
      const ocrResult = await this.aiService.parseImageOcr(fileBuffer, mimeType);
      if (!ocrResult.isValid || !ocrResult.transactions || ocrResult.transactions.length === 0) {
        const errorMsg = ocrResult.rejectionReason || 'No transactions could be extracted from this statement image. Please upload a clear bank statement photo.';
        this.logger.warn(`[Statement Image Validation Rejection] User: ${userId}, Reason: ${errorMsg}`);
        throw new BadRequestException(errorMsg);
      }
      transactions = ocrResult.transactions;
      detectedFinalBalance = ocrResult.finalDetectedBalance ?? null;
    } else {
      // Strict Data Minimization: Statement passwords (DOB/PAN/phone) are NEVER stored in the database.
      // Password is used strictly in-memory to decrypt the PDF buffer and discarded immediately.
      const passwordToUse = password || '';
      let extractedText = '';

      extractedText = await this.extractTextFromPdfBuffer(fileBuffer, passwordToUse);

      // Structure extracted PDF text using backend AI
      const statementResult = await this.aiService.parseStatementText(extractedText);
      if (!statementResult.isValid || !statementResult.transactions || statementResult.transactions.length === 0) {
        const errorMsg = statementResult.rejectionReason || 'No transactions could be structured from this statement. Please verify the PDF format.';
        this.logger.warn(`[Statement PDF Validation Rejection] User: ${userId}, Reason: ${errorMsg}`);
        throw new BadRequestException(errorMsg);
      }
      transactions = statementResult.transactions;
      detectedFinalBalance = statementResult.finalDetectedBalance ?? null;
    }

    const userRules = await this.userMerchantTagRepository.find({
      where: { userId },
    }).catch(() => []);

    const enrichedTransactions = await Promise.all(
      transactions.map(async (tx, idx) => ({
        id: `extracted_${Date.now()}_${idx}`,
        date: tx.date,
        time: tx.time ?? null,
        timestamp: tx.timestamp ?? null,
        amount: tx.amount,
        type: tx.type,
        merchant: tx.merchant,
        category: await this.scanCategory(tx, userId, userRules),
        balanceAfter: tx.balanceAfter ?? null,
        referenceId: tx.referenceId ?? null,
      }))
    );

    return {
      success: true,
      bankProfileId,
      detectedFinalBalance,
      transactions: enrichedTransactions,
    };
  }

  async syncStatementPdf(userId: string, bankProfileId: string, fileBuffer: Buffer, password?: string) {
    return this.syncStatementFile(userId, bankProfileId, fileBuffer, 'application/pdf', password);
  }

  /** Also used by GlobalScanService for statements whose account isn't chosen yet. */
  async extractTextFromPdfBuffer(buffer: Buffer, password?: string): Promise<string> {
    const PDFExtract = await loadPdfExtract();
    const pdfExtract = new PDFExtract();
    const options: PDFExtractOptions = { password };

    return new Promise((resolve, reject) => {
      pdfExtract.extractBuffer(buffer, options, (err, data) => {
        if (err) {
          const errMsg = err.message || '';
          if (errMsg.includes('Password') || errMsg.includes('password') || errMsg.includes('decrypt') || errMsg.includes('Exception') || errMsg.includes('Incorrect') || errMsg.includes('Invalid')) {
            const isInvalidPassword = !!password;
            return reject(new BadRequestException({
              error: isInvalidPassword ? 'INVALID_PASSWORD' : 'PASSWORD_REQUIRED',
              message: isInvalidPassword ? 'Incorrect password for this PDF statement.' : 'Password is required to decrypt this PDF statement.',
            }));
          }
          return reject(new BadRequestException(`Failed to read PDF: ${errMsg}`));
        }
        if (!data || !data.pages) {
          return reject(new Error('PDF extraction returned empty pages.'));
        }

        let text = '';
        for (const page of data.pages) {
          for (const content of page.content) {
            text += content.str + ' ';
          }
          text += '\n';
        }
        resolve(text);
      });
    });
  }

  async updateSmsConsent(userId: string, id: string, smsConsent: boolean) {
    const bank = await this.bankProfileRepository.findOne({
      where: { id, userId, isDeleted: false },
    });
    if (!bank) {
      throw new BadRequestException('Bank profile not found.');
    }
    bank.smsConsent = smsConsent;
    bank.updatedAt = Date.now();
    await this.bankProfileRepository.save(bank);
    return {
      success: true,
      bankProfileId: bank.id,
      smsConsent: bank.smsConsent,
    };
  }

  /**
   * Runs one outbox-style write for the older endpoints below: one database transaction that
   * saves the entry (encrypted) and moves the account balance together. The caller holds the
   * user lock.
   */
  private async applyLegacyOp(userId: string, op: any): Promise<OpResult> {
    try {
      const result = await this.dataSource.transaction((m) => this.applyOne(m, userId, op));
      await this.linkAppliedOps(userId, [op], [result]);
      return result;
    } catch (e: any) {
      if (e instanceof RejectOp) {
        throw new BadRequestException(LEGACY_REJECT_MESSAGES[e.message] || 'This entry could not be saved.');
      }
      throw e;
    }
  }

  private legacyAmount(value: unknown): number {
    const amount = Math.round(parseFloat(String(value)) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) {
      throw new BadRequestException('Amount must be a positive number.');
    }
    return amount;
  }

  private async balanceOfBank(userId: string, bankProfileId: string | null | undefined) {
    if (!bankProfileId) return null;
    return this.bankProfileRepository.findOne({ where: { id: bankProfileId, userId, isDeleted: false } });
  }

  /**
   * Older app versions add a manual entry here (current versions use /sync/outbox). The entry
   * and the balance change are saved together, and the same request arriving twice (a retry
   * after a slow reply) is saved only once.
   */
  async addManualTransaction(userId: string, data: ManualTransactionDto, from?: string) {
    return this.withUserLock(userId, async () => {
      this.logger.log(`Adding manual ${data.type} transaction for user ${userId}, bank: ${data.bankProfileId}`);

      const bank = await this.bankProfileRepository.findOne({
        where: { id: data.bankProfileId, userId, isDeleted: false },
      });
      if (!bank) {
        throw new BadRequestException('Bank profile not found or does not belong to you.');
      }

      const amount = this.legacyAmount(data.amount);
      if (data.type !== 'debit' && data.type !== 'credit') {
        throw new BadRequestException("Transaction type must be 'debit' or 'credit'.");
      }
      const cleanCategory = (data.category || '').trim();
      if (!cleanCategory) {
        throw new BadRequestException('Category is required.');
      }

      const isDebit = data.type === 'debit';
      const category = cleanCategory.toLowerCase().slice(0, 40);
      const note = ((data.note || '').trim() || cleanCategory).slice(0, 120);
      const now = Date.now();
      const claimedTime = Math.floor(Number(data.timestamp));
      const timestamp = Number.isFinite(claimedTime) && claimedTime > 0 ? claimedTime : now;

      // The same details within the same 2 minutes are one entry: a retry gets the same id
      const fingerprint = createHash('sha256')
        .update([userId, bank.id, data.type, amount, category, note, timestamp, Math.floor(now / 120_000)].join('|'))
        .digest('hex');
      const entityId = (isDebit ? 'tx_manual_' : 'inc_manual_') + fingerprint.slice(0, 24);
      const detectedFrom = pickSource(from, ENTRY_SOURCES);

      const result = await this.applyLegacyOp(userId, {
        idemKey: 'op_manual_' + fingerprint.slice(0, 40),
        entity: isDebit ? 'transaction' : 'income',
        op: 'upsert',
        entityId,
        payload: {
          amount,
          category,
          [isDebit ? 'merchant' : 'source']: note,
          timestamp,
          bankProfileId: bank.id,
          ...(detectedFrom ? { detectedFrom } : {}),
          updatedAt: now,
        },
      });

      if (result.status === 'applied' && note) {
        await this.saveMerchantTagRule(userId, note, category).catch(() => {});
      }
      await this.invalidateUserSyncCache(userId);

      const freshBank = (await this.balanceOfBank(userId, bank.id)) ?? bank;
      const record: any = {
        id: entityId,
        userId,
        amount,
        category,
        timestamp,
        bankProfileId: bank.id,
        detectedFrom,
        updatedAt: now,
        isDeleted: false,
      };
      if (isDebit) {
        record.merchant = note;
        record.smsId = 'manual_entry';
        record.status = 'cleared';
      } else {
        record.source = note;
      }

      return {
        success: true,
        type: data.type,
        record,
        updatedBalance: freshBank.currentBalance,
        bankProfile: freshBank,
      };
    });
  }

  /**
   * Older app versions edit an entry here. Uses the same write as the outbox, so the stored
   * (encrypted) amount is what changes and the balance moves by the difference.
   */
  async updateTransactionEntry(
    userId: string,
    data: {
      id: string;
      type: 'credit' | 'debit';
      amount: number;
      category: string;
      note?: string;
      timestamp?: number;
      bankProfileId?: string | null;
      updateMerchantRule?: boolean;
    },
  ) {
    return this.withUserLock(userId, async () => {
      this.logger.log(`Updating ${data.type} transaction entry ${data.id} for user ${userId}`);

      const amount = this.legacyAmount(data.amount);
      const cleanCategory = (data.category || '').trim();
      if (!cleanCategory) {
        throw new BadRequestException('Category is required.');
      }
      const category = cleanCategory.toLowerCase().slice(0, 40);
      const cleanNote = (data.note || '').trim().slice(0, 120);
      const isDebit = data.type === 'debit';

      const repo: Repository<any> = isDebit ? this.transactionRepository : this.incomeRecordRepository;
      const existing = await repo.findOne({ where: { id: data.id, userId, isDeleted: false } });
      if (!existing) {
        throw new BadRequestException(isDebit ? 'Debit transaction not found.' : 'Income/credit record not found.');
      }

      const payload: Record<string, any> = {
        amount,
        category,
        updatedAt: Math.max(Date.now(), Number(existing.updatedAt || 0) + 1),
      };
      if (cleanNote) payload[isDebit ? 'merchant' : 'source'] = cleanNote;
      const claimedTime = Math.floor(Number(data.timestamp));
      if (data.timestamp && Number.isFinite(claimedTime)) payload.timestamp = claimedTime;
      if (data.bankProfileId !== undefined) payload.bankProfileId = data.bankProfileId || null;

      await this.applyLegacyOp(userId, {
        idemKey: `op_edit_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
        entity: isDebit ? 'transaction' : 'income',
        op: 'upsert',
        entityId: data.id,
        payload,
      });

      if (isDebit && cleanNote && data.updateMerchantRule === true) {
        await this.saveMerchantTagRule(userId, cleanNote, category).catch(() => {});
      }
      await this.invalidateUserSyncCache(userId);

      const targetBankId = data.bankProfileId !== undefined ? data.bankProfileId || null : existing.bankProfileId || null;
      const bank = await this.balanceOfBank(userId, targetBankId);
      const record: any = { ...existing, amount, category, bankProfileId: targetBankId };
      if (cleanNote) record[isDebit ? 'merchant' : 'source'] = cleanNote;
      if (payload.timestamp) record.timestamp = payload.timestamp;

      return {
        success: true,
        type: data.type === 'debit' ? 'debit' : 'credit',
        record,
        updatedBalance: bank ? bank.currentBalance : null,
      };
    });
  }

  /** Older app versions delete an entry here; the money goes back to (or comes off) the account. */
  /** keepBalance: the person chose to leave the account's balance as it is. */
  async deleteTransactionEntry(userId: string, id: string, type: 'credit' | 'debit', keepBalance = false) {
    return this.withUserLock(userId, async () => {
      this.logger.log(`Deleting ${type} transaction entry ${id} for user ${userId}`);
      const isDebit = type === 'debit';

      const repo: Repository<any> = isDebit ? this.transactionRepository : this.incomeRecordRepository;
      const existing = await repo.findOne({ where: { id, userId, isDeleted: false } });
      if (!existing) {
        throw new BadRequestException(isDebit ? 'Debit transaction not found.' : 'Income record not found.');
      }

      await this.applyLegacyOp(userId, {
        idemKey: `op_del_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
        entity: isDebit ? 'transaction' : 'income',
        op: 'delete',
        entityId: id,
        payload: { updatedAt: Math.max(Date.now(), Number(existing.updatedAt || 0) + 1), ...(keepBalance ? { keepBalance: true } : {}) },
      });
      await this.invalidateUserSyncCache(userId);

      const bank = await this.balanceOfBank(userId, existing.bankProfileId);
      return {
        success: true,
        type: isDebit ? 'debit' : 'credit',
        deletedId: id,
        updatedBalance: bank ? bank.currentBalance : null,
      };
    });
  }

  /**
   * A self transfer, changed from one of its sides (PATCH /sync/transfer):
   * - delete, scope "both" or "this": the entry goes; the other side goes too, or leaves the
   *   transfer ("this"). A side the app added always goes. Offline, the same is an outbox delete
   *   with payload.transferScope.
   * - set_account: "Link account" / change the other account. The entry is linked to a saved
   *   entry in that account, or that side is added.
   */
  async changeTransfer(
    userId: string,
    body: { id?: unknown; type?: unknown; action?: unknown; scope?: unknown; accountId?: unknown },
  ) {
    const id = typeof body?.id === 'string' ? body.id : '';
    const type = body?.type === 'credit' || body?.type === 'debit' ? body.type : null;
    if (!id || id.length > 80 || !type) throw new BadRequestException('Send the entry id and type.');
    const ledger = type === 'debit' ? 'transactions' : 'income';

    if (body.action === 'delete') {
      const scope = body.scope === 'both' || body.scope === 'this' ? body.scope : null;
      if (!scope) throw new BadRequestException('Choose "both" or "this".');
      return this.withUserLock(userId, async () => {
        const repo: Repository<any> = type === 'debit' ? this.transactionRepository : this.incomeRecordRepository;
        const existing = await repo.findOne({ where: { id, userId, isDeleted: false } });
        if (!existing) throw new BadRequestException('Entry not found.');
        await this.applyLegacyOp(userId, {
          idemKey: `op_xdel_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
          entity: type === 'debit' ? 'transaction' : 'income',
          op: 'delete',
          entityId: id,
          payload: { updatedAt: Math.max(Date.now(), Number(existing.updatedAt || 0) + 1), transferScope: scope },
        });
        await this.invalidateUserSyncCache(userId);
        return { success: true, deletedId: id };
      });
    }

    if (body.action === 'set_account') {
      const accountId = typeof body.accountId === 'string' ? body.accountId : '';
      if (!accountId) throw new BadRequestException('Choose an account.');
      return this.withUserLock(userId, async () => {
        let outcome: string;
        try {
          outcome = await this.transferLinker.moveOtherSide(userId, ledger, id, accountId);
        } catch (e: any) {
          const msg = String(e?.message || '');
          if (msg === 'not_found') throw new BadRequestException('Entry not found.');
          if (msg === 'unknown_account') throw new BadRequestException('Account not found.');
          if (msg === 'same_account') throw new BadRequestException('Choose a different account from this one.');
          throw e;
        }
        await this.invalidateUserSyncCache(userId);
        return { success: true, outcome };
      });
    }

    throw new BadRequestException('Unknown action.');
  }

  /**
   * Create a new wealth goal
   */
  async createGoal(
    userId: string,
    dto: {
      id?: string;
      name: string;
      category?: string;
      targetAmount: number;
      currentAmount?: number;
      monthlyContribution?: number;
      expectedReturnRate?: number;
      targetDate?: number | string;
      priority?: string;
      color?: string;
      icon?: string;
      strategy?: string;
      linkedBankId?: string;
      keptIn?: string[];
      entries?: any[];
    },
  ) {
    await this.rejectIfErased('wealth.savings_goals', dto.id);
    await this.assertIdNotOwnedByAnother(this.savingsGoalRepository, dto.id, userId);
    const goalId = dto.id || 'goal_' + Math.random().toString(36).substr(2, 9);
    const placesIn = dto.keptIn !== undefined ? parsePlaces(dto.keptIn) : dto.linkedBankId ? [dto.linkedBankId] : [];
    if (typeof placesIn === 'string') throw new BadRequestException(placesIn);
    const keptIn = placesIn;
    const initialAmount = parseFloat(String(dto.currentAmount || 0));
    const goalTarget = parseFloat(String(dto.targetAmount || 0));
    if (!Number.isFinite(initialAmount) || initialAmount < 0 || !Number.isFinite(goalTarget) || goalTarget < 0) {
      throw new BadRequestException('Enter valid amounts for this goal.');
    }
    const todayStr = istDay(); // the date in India, not UTC
    const now = Date.now();

    const initialEntries = dto.entries || (initialAmount > 0 ? [{
      id: 'init_' + goalId,
      amount: initialAmount,
      at: todayStr,
      type: 'opening',
      note: 'Opening balance',
    }] : []);

    const goal = this.savingsGoalRepository.create({
      id: goalId,
      userId,
      name: dto.name,
      category: dto.category || 'custom',
      targetAmount: parseFloat(String(dto.targetAmount || 0)),
      currentAmount: initialAmount,
      monthlyContribution: parseFloat(String(dto.monthlyContribution || 0)),
      expectedReturnRate: parseFloat(String(dto.expectedReturnRate || 10)),
      targetDate: goalDateToMs(dto.targetDate) ?? Date.now() + 365 * 24 * 60 * 60 * 1000,
      priority: dto.priority || 'medium',
      color: dto.color || '#2dba4e',
      icon: dto.icon || 'trophy',
      strategy: dto.strategy || 'equity_sip',
      linkedBankId: primaryAccount(keptIn),
      keptIn: keptIn.length ? keptIn : null,
      entries: initialEntries,
      streakMonths: 0,
      status: 'active',
      updatedAt: now,
      isDeleted: false,
    });

    const saved = await this.savingsGoalRepository.save(goal);

    // Record initial opening balance in history table if present
    if (initialAmount > 0) {
      try {
        const hist = this.goalHistoryRepository.create({
          id: 'init_' + goalId,
          userId,
          goalId,
          type: 'opening',
          amount: initialAmount,
          note: 'Opening balance',
          at: todayStr,
          createdAt: now,
          updatedAt: now,
          isDeleted: false,
        });
        await this.goalHistoryRepository.save(hist);
      } catch (e: any) {
        this.logger.warn(`Failed to write initial goal history: ${e.message}`);
      }
    }

    return saved;
  }

  /**
   * Update an existing wealth goal
   */
  async updateGoal(
    userId: string,
    id: string,
    dto: Partial<{
      name: string;
      category: string;
      targetAmount: number;
      currentAmount: number;
      monthlyContribution: number;
      expectedReturnRate: number;
      targetDate: number | string | null;
      priority: string;
      color: string;
      icon: string;
      strategy: string;
      status: string;
      coverPresetKey: string;
      coverImageUri: string;
      linkedBankId: string | null;
      keptIn: string[];
      entries: any[];
    }>,
  ) {
    const goal = await this.savingsGoalRepository.findOne({
      where: { id, userId, isDeleted: false },
    });
    if (!goal) {
      throw new BadRequestException('Goal not found.');
    }

    if (dto.name !== undefined) goal.name = dto.name;
    if (dto.category !== undefined) goal.category = dto.category;
    if (dto.targetAmount !== undefined) goal.targetAmount = parseFloat(String(dto.targetAmount));
    if (dto.currentAmount !== undefined) goal.currentAmount = parseFloat(String(dto.currentAmount));
    if (dto.monthlyContribution !== undefined) goal.monthlyContribution = parseFloat(String(dto.monthlyContribution));
    if (dto.expectedReturnRate !== undefined) goal.expectedReturnRate = parseFloat(String(dto.expectedReturnRate));
    if (dto.targetDate !== undefined) goal.targetDate = goalDateToMs(dto.targetDate);
    if (dto.priority !== undefined) goal.priority = dto.priority;
    if (dto.color !== undefined) goal.color = dto.color;
    if (dto.icon !== undefined) goal.icon = dto.icon;
    if (dto.strategy !== undefined) goal.strategy = dto.strategy;
    if (dto.status !== undefined) goal.status = dto.status;
    if (dto.coverPresetKey !== undefined) goal.coverPresetKey = dto.coverPresetKey;
    if (dto.coverImageUri !== undefined) goal.coverImageUri = dto.coverImageUri;
    // Where the money is kept. Older app versions send one linkedBankId.
    if (dto.keptIn !== undefined || dto.linkedBankId !== undefined) {
      const next = dto.keptIn !== undefined ? parsePlaces(dto.keptIn) : dto.linkedBankId ? [dto.linkedBankId] : [];
      if (typeof next === 'string') throw new BadRequestException(next);
      // Moving money into an account needs that much free there
      for (const [accountId, more] of Object.entries(placeIncreases(goal, next))) {
        await this.assertFreeInAccount(this.dataSource, userId, accountId, more);
      }
      goal.keptIn = next.length ? next : null;
      goal.linkedBankId = primaryAccount(next);
    }
    if (dto.entries !== undefined) {
      goal.entries = dto.entries;
      goal.currentAmount = Math.max(0, goal.entries.reduce((acc: number, e: any) => {
        const val = parseFloat(String(e.amount || 0));
        return acc + (e.type === 'withdraw' ? -val : val);
      }, 0));
    }
    goal.updatedAt = Date.now();

    const saved = await this.savingsGoalRepository.save(goal);
    return saved;
  }

  /**
   * Add contribution / funds to a goal
   */
  /** One at a time per user, so two savings logged at the same moment are both kept. */
  /**
   * Goals never hold more in an account than its balance: putting `amount` more there needs that
   * much free (balance minus what all goals already keep there). Unknown accounts aren't checked.
   */
  private async assertFreeInAccount(m: Queryable, userId: string, accountId: string, amount: number) {
    if (!accountId || accountId === NOT_LINKED || !(amount > 0)) return;
    const [bank] = await m.query(
      `SELECT current_balance, bank_name FROM core.bank_profiles WHERE id=$1 AND user_id=$2 AND is_deleted=false`,
      [accountId, userId],
    );
    if (!bank) return;
    const goals = await m.query(
      `SELECT id, entries, kept_in, linked_bank_id FROM wealth.savings_goals WHERE user_id=$1 AND is_deleted=false`,
      [userId],
    );
    const free = freeInAccount(parseFloat(String(bank.current_balance ?? 0)), goals || [], accountId);
    if (amount > free) {
      throw new BadRequestException(`Only ₹${free.toLocaleString('en-IN')} is free for goals in ${bank.bank_name || 'this account'}.`);
    }
  }

  /** Which of the goal's places a saving or withdrawal is in (the first place if none is chosen). */
  private placeFor(goal: SavingsGoal, bankId: unknown): string {
    const places = placesOf(goal);
    if (bankId !== undefined && bankId !== null && bankId !== '' && places.length > 1 && !places.includes(String(bankId))) {
      throw new BadRequestException('This goal isn’t kept in that account.');
    }
    return placeOfEntry(places, { bankId: bankId === undefined || bankId === '' ? undefined : (bankId as string | null) });
  }

  async contributeToGoal(userId: string, id: string, amount: number, note?: string, bankId?: string | null) {
    return this.withUserLock(userId, () => this.contributeToGoalLocked(userId, id, amount, note, bankId));
  }

  private async contributeToGoalLocked(userId: string, id: string, amount: number, note?: string, bankId?: string | null) {
    const goal = await this.savingsGoalRepository.findOne({
      where: { id, userId, isDeleted: false },
    });
    if (!goal) {
      throw new BadRequestException('Goal not found.');
    }

    const add = parseFloat(String(amount || 0));
    if (!Number.isFinite(add) || add <= 0) {
      throw new BadRequestException('Contribution amount must be greater than 0.');
    }

    const place = this.placeFor(goal, bankId);
    await this.assertFreeInAccount(this.dataSource, userId, place, add);

    const now = Date.now();
    const todayStr = istDay(); // the date in India, not UTC
    const entryId = `entry_${now}_${Math.random().toString(36).substr(2, 6)}`;

    const newEntry = {
      id: entryId,
      amount: add,
      at: todayStr,
      type: 'save',
      note: note || 'Logged savings',
      bankId: place,
    };

    const currentEntries = Array.isArray(goal.entries) ? goal.entries : [];
    goal.entries = [newEntry, ...currentEntries];

    // Recalculate current amount dynamically
    goal.currentAmount = Math.max(0, goal.entries.reduce((acc: number, e: any) => {
      const val = parseFloat(String(e.amount || 0));
      return acc + (e.type === 'withdraw' ? -val : val);
    }, 0));

    goal.streakMonths = savingStreakMonths(goal.entries, todayStr);
    if (goal.currentAmount >= parseFloat(String(goal.targetAmount))) {
      goal.status = 'achieved';
    }
    goal.updatedAt = now;

    // Save in history table
    try {
      const hist = this.goalHistoryRepository.create({
        id: entryId,
        userId,
        goalId: id,
        type: 'save',
        amount: add,
        note: note || 'Logged savings',
        at: todayStr,
        bankId: place,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
      });
      await this.goalHistoryRepository.save(hist);
    } catch (e: any) {
      this.logger.warn(`Failed to save goal history entry: ${e.message}`);
    }

    const saved = await this.savingsGoalRepository.save(goal);
    return saved;
  }

  /**
   * Withdraw funds from a goal
   */
  async withdrawFromGoal(userId: string, id: string, amount: number, note?: string, bankId?: string | null) {
    return this.withUserLock(userId, () => this.withdrawFromGoalLocked(userId, id, amount, note, bankId));
  }

  private async withdrawFromGoalLocked(userId: string, id: string, amount: number, note?: string, bankId?: string | null) {
    try {
      this.logger.log(`[withdrawFromGoal] User: ${userId}, Goal: ${id}, Amount: ${amount}`);
      const goal = await this.savingsGoalRepository.findOne({
        where: { id, userId, isDeleted: false },
      });
      if (!goal) {
        this.logger.warn(`[withdrawFromGoal] Goal ${id} not found for user ${userId}`);
        throw new BadRequestException('Goal not found.');
      }

      const cur = parseFloat(String(goal.currentAmount || 0));
      const withdrawAmt = parseFloat(String(amount || 0));
      if (!Number.isFinite(withdrawAmt) || withdrawAmt <= 0) {
        throw new BadRequestException('Withdrawal amount must be greater than 0.');
      }
      if (withdrawAmt > cur) {
        this.logger.warn(`[withdrawFromGoal] withdrawAmt (${withdrawAmt}) > cur (${cur}) for goal ${id}`);
        throw new BadRequestException(`Withdrawal amount (₹${withdrawAmt}) exceeds available savings (₹${cur}).`);
      }
      // Taken out of one place: it can't take more than this goal keeps there
      const place = this.placeFor(goal, bankId);
      const there = heldByPlace(goal)[place] || 0;
      if (withdrawAmt > there) {
        throw new BadRequestException(`Only ₹${there.toLocaleString('en-IN')} of this goal is kept there.`);
      }

    const now = Date.now();
    const todayStr = istDay(); // the date in India, not UTC
    const entryId = `entry_${now}_${Math.random().toString(36).substr(2, 6)}`;

    const newEntry = {
      id: entryId,
      amount: withdrawAmt,
      at: todayStr,
      type: 'withdraw',
      note: note || 'Goal withdrawal',
      bankId: place,
    };

    const currentEntries = Array.isArray(goal.entries) ? goal.entries : [];
    goal.entries = [newEntry, ...currentEntries];

    // Recalculate current amount dynamically
    goal.currentAmount = Math.max(0, goal.entries.reduce((acc: number, e: any) => {
      const val = parseFloat(String(e.amount || 0));
      return acc + (e.type === 'withdraw' ? -val : val);
    }, 0));

    if (goal.currentAmount < parseFloat(String(goal.targetAmount)) && goal.status === 'achieved') {
      goal.status = 'active';
    }
    goal.updatedAt = now;

    // Save in history table
    try {
      const hist = this.goalHistoryRepository.create({
        id: entryId,
        userId,
        goalId: id,
        type: 'withdraw',
        amount: withdrawAmt,
        note: note || 'Goal withdrawal',
        at: todayStr,
        bankId: place,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
      });
      await this.goalHistoryRepository.save(hist);
    } catch (e: any) {
      this.logger.warn(`Failed to save goal withdrawal history entry: ${e.message}`);
    }

    const saved = await this.savingsGoalRepository.save(goal);
    return saved;
  } catch (err: any) {
    this.logger.error(`[withdrawFromGoal] Error: ${err.message}`, err.stack);
    throw err;
  }
}

  /**
   * Delete an entry from a goal's history and reverse its financial effect:
   * - Deleting an added amount ('save' or 'opening') deducts that amount from current balance
   * - Deleting a withdrawal ('withdraw') restores that withdrawn amount back into current balance
   */
  async deleteGoalEntry(userId: string, goalId: string, entryId: string) {
    return this.withUserLock(userId, () => this.deleteGoalEntryLocked(userId, goalId, entryId));
  }

  private async deleteGoalEntryLocked(userId: string, goalId: string, entryId: string) {
    const goal = await this.savingsGoalRepository.findOne({
      where: { id: goalId, userId, isDeleted: false },
    });
    if (!goal) {
      throw new BadRequestException('Goal not found.');
    }

    const currentEntries = Array.isArray(goal.entries) ? goal.entries : [];
    const remainingEntries = currentEntries.filter((e: any) => e.id !== entryId);
    goal.entries = remainingEntries;

    // Recalculate current amount strictly based on remaining entries
    goal.currentAmount = Math.max(0, goal.entries.reduce((acc: number, e: any) => {
      const val = parseFloat(String(e.amount || 0));
      return acc + (e.type === 'withdraw' ? -val : val);
    }, 0));

    const target = parseFloat(String(goal.targetAmount || 0));
    if (goal.currentAmount < target && goal.status === 'achieved') {
      goal.status = 'active';
    } else if (goal.currentAmount >= target && goal.status === 'active') {
      goal.status = 'achieved';
    }
    goal.streakMonths = savingStreakMonths(goal.entries, istDay());
    goal.updatedAt = Date.now();

    // Mark as deleted in GoalHistory table
    try {
      await this.goalHistoryRepository.update(
        { id: entryId, userId, goalId },
        { isDeleted: true, updatedAt: Date.now() },
      );
    } catch (e: any) {
      this.logger.warn(`Failed to soft-delete from goalHistoryRepository: ${e.message}`);
    }

    const saved = await this.savingsGoalRepository.save(goal);
    return saved;
  }

  /**
   * A payment tagged into a goal, or taken off it (PUT /sync/goal-link, see
   * docs/plans/payment-to-goal.md). Any entry this payment already made in any goal is removed
   * first, so changing the goal, the amount or switching it off is one call. A payment links to
   * one goal at most.
   */
  async linkPaymentToGoal(userId: string, body: any) {
    const input = parseGoalLink(body);
    if (typeof input === 'string') throw new BadRequestException(input);

    const result = await this.withUserLock(userId, () => this.dataSource.transaction((m) => this.applyGoalLinkIn(m, userId, input)));
    await this.invalidateUserSyncCache(userId);
    return result;
  }

  /** linkPaymentToGoal's work, inside a transaction (also used when the link comes with an outbox op). */
  private async applyGoalLinkIn(m: Queryable, userId: string, input: GoalLinkInput) {
    if (input.goalId) {
      const table = input.kind === 'transaction' ? 'finance.transactions' : 'finance.income_records';
      const found = await m.query(`SELECT 1 FROM ${table} WHERE id=$1 AND user_id=$2 AND is_deleted=false`, [input.txnId, userId]);
      if (!found.length) throw new BadRequestException('Payment not found.');
    }

    const unlinked = await this.unlinkGoalPayment(m, userId, input.txnId);
    if (!input.goalId) return { success: true, goalIds: unlinked, entry: null };

    const [goal] = await m.query(
      `SELECT id, entries, target_amount, status, linked_bank_id, kept_in FROM wealth.savings_goals
        WHERE id=$1 AND user_id=$2 AND is_deleted=false FOR UPDATE`,
      [input.goalId, userId],
    );
    if (!goal) throw new BadRequestException('Goal not found.');

    // The money lands in the account the payment was tagged from, if the goal is kept there;
    // otherwise in the goal's first place. Adding needs that much free in that account (this
    // payment's old entry is gone by now).
    const places = placesOf(goal);
    const place = input.bankId && places.includes(input.bankId) ? input.bankId : placeOfEntry(places, {});
    if (input.type !== 'withdraw') await this.assertFreeInAccount(m, userId, place, input.amount as number);

    const entries: any[] = Array.isArray(goal.entries) ? goal.entries : [];
    const type = input.type === 'withdraw' ? 'withdraw' : 'save';
    const amount = input.amount as number;
    if (type === 'withdraw') {
      const there = heldByPlace({ ...goal, entries }, places)[place] || 0;
      if (amount > there) {
        throw new BadRequestException(`Only ₹${there.toLocaleString('en-IN')} of this goal is kept there.`);
      }
    }

    const now = Date.now();
    const today = istDay();
    const entry = {
      id: input.entryId || `entry_${now}_${Math.random().toString(36).slice(2, 8)}`,
      amount,
      at: input.at || today,
      type,
      note: input.note || (type === 'withdraw' ? 'Goal withdrawal' : 'Logged savings'),
      sourceTxnId: input.txnId,
      sourceKind: input.kind,
      bankId: place,
    };
    const next = [entry, ...entries.filter((e) => e?.id !== entry.id)];
    const saved = savedFromEntries(next);
    const status = statusFor(goal.status, saved, parseFloat(String(goal.target_amount || 0)));

    await m.query(
      `UPDATE wealth.savings_goals
          SET entries=$1::jsonb, current_amount=$2, status=$3, streak_months=$4, updated_at=$5
        WHERE id=$6 AND user_id=$7`,
      [JSON.stringify(next), saved, status, savingStreakMonths(next, today), now, goal.id, userId],
    );
    await m.query(
      `INSERT INTO wealth.goal_history
         (id, user_id, goal_id, type, amount, note, at, created_at, updated_at, is_deleted, source_txn_id, source_kind, bank_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,false,$9,$10,$11)
       ON CONFLICT (id) DO UPDATE SET
         goal_id=EXCLUDED.goal_id, type=EXCLUDED.type, amount=EXCLUDED.amount, note=EXCLUDED.note,
         at=EXCLUDED.at, updated_at=EXCLUDED.updated_at, is_deleted=false,
         source_txn_id=EXCLUDED.source_txn_id, source_kind=EXCLUDED.source_kind, bank_id=EXCLUDED.bank_id
       WHERE wealth.goal_history.user_id=EXCLUDED.user_id`,
      [entry.id, userId, goal.id, type, amount, entry.note, entry.at, now, input.txnId, input.kind, place],
    );
    return { success: true, goalIds: Array.from(new Set([...unlinked, goal.id])), entry: { ...entry, goalId: goal.id } };
  }

  /**
   * Removes the goal entries that came from this payment (payment deleted, goal switched off
   * or changed). Returns the ids of the goals that changed. Runs inside the caller's transaction.
   */
  private async unlinkGoalPayment(m: Queryable, userId: string, txnId: string): Promise<string[]> {
    const goals = await m.query(
      `SELECT id, entries, target_amount, status FROM wealth.savings_goals
        WHERE user_id=$1 AND is_deleted=false AND entries @> $2::jsonb FOR UPDATE`,
      [userId, JSON.stringify([{ sourceTxnId: txnId }])],
    );
    const now = Date.now();
    const changed: string[] = [];
    for (const g of goals || []) {
      const left = withoutPayment(Array.isArray(g.entries) ? g.entries : [], txnId);
      const saved = savedFromEntries(left);
      await m.query(
        `UPDATE wealth.savings_goals
            SET entries=$1::jsonb, current_amount=$2, status=$3, streak_months=$4, updated_at=$5
          WHERE id=$6 AND user_id=$7`,
        [JSON.stringify(left), saved, statusFor(g.status, saved, parseFloat(String(g.target_amount || 0))), savingStreakMonths(left, istDay()), now, g.id, userId],
      );
      changed.push(g.id);
    }
    await m.query(
      `UPDATE wealth.goal_history SET is_deleted=true, updated_at=$1
        WHERE user_id=$2 AND source_txn_id=$3 AND is_deleted=false`,
      [now, userId, txnId],
    );
    return changed;
  }

  /**
   * Retrieve full audit history of goal transactions
   */
  async getGoalHistory(userId: string, goalId: string) {
    try {
      this.logger.log(`[getGoalHistory] Fetching history for user: ${userId}, goal: ${goalId}`);
      const history = await this.goalHistoryRepository.find({
        where: { userId, goalId, isDeleted: false },
        order: { createdAt: 'DESC' },
      });
      return history;
    } catch (err: any) {
      this.logger.error(`[getGoalHistory] Error: ${err.message}`, err.stack);
      throw err;
    }
  }

  /**
   * Delete a wealth goal (soft delete)
   */
  async deleteGoal(userId: string, id: string) {
    const goal = await this.savingsGoalRepository.findOne({
      where: { id, userId, isDeleted: false },
    });
    if (!goal) {
      throw new BadRequestException('Goal not found.');
    }

    goal.isDeleted = true;
    goal.updatedAt = Date.now();
    await this.savingsGoalRepository.save(goal);
    return { success: true, deletedId: id };
  }

  /**
   * Create a new custom-date or monthly budget
   */
  async createBudget(
    userId: string,
    dto: {
      id?: string;
      name?: string;
      category?: string;
      limitAmount: number;
      period?: string;
      periodType?: string;
      startDate?: number;
      endDate?: number;
      isOverall?: boolean;
      fixedObligations?: number;
      isManuallyActivated?: boolean;
      effectiveStartDate?: number;
      parentBudgetId?: string;
      isPaused?: boolean;
    },
  ) {
    await this.rejectIfErased('finance.budget_declarations', dto.id);
    await this.assertIdNotOwnedByAnother(this.budgetDeclarationRepository, dto.id, userId);
    const budget = this.budgetDeclarationRepository.create({
      id: dto.id || 'budget_' + Math.random().toString(36).substr(2, 9),
      userId,
      name: dto.name || (dto.isOverall ? 'Total Spending Budget' : dto.category || 'Custom Budget'),
      category: dto.isOverall ? 'all' : (dto.category?.toLowerCase() || 'other_expense'),
      limitAmount: parseFloat(String(dto.limitAmount || 0)),
      spentAmount: 0,
      period: dto.period || 'Current Cycle',
      periodType: dto.periodType || 'monthly',
      startDate: dto.startDate ? Number(dto.startDate) : Date.now(),
      endDate: dto.endDate ? Number(dto.endDate) : Date.now() + 30 * 24 * 60 * 60 * 1000,
      isOverall: !!dto.isOverall,
      fixedObligations: parseFloat(String(dto.fixedObligations || 0)),
      isManuallyActivated: !!dto.isManuallyActivated,
      effectiveStartDate: dto.effectiveStartDate ? Number(dto.effectiveStartDate) : null,
      parentBudgetId: dto.parentBudgetId || null,
      isPaused: !!dto.isPaused,
      updatedAt: Date.now(),
      isDeleted: false,
    });

    const saved = await this.budgetDeclarationRepository.save(budget);
    return saved;
  }

  /**
   * Update an existing budget ceiling or dates
   */
  async updateBudget(
    userId: string,
    id: string,
    dto: Partial<{
      name: string;
      category: string;
      limitAmount: number;
      spentAmount: number;
      period: string;
      periodType: string;
      startDate: number;
      endDate: number;
      isOverall: boolean;
      fixedObligations: number;
      isManuallyActivated: boolean;
      effectiveStartDate: number;
      parentBudgetId: string;
      isPaused: boolean;
    }>,
  ) {
    const budget = await this.budgetDeclarationRepository.findOne({
      where: { id, userId, isDeleted: false },
    });
    if (!budget) {
      throw new BadRequestException('Budget not found.');
    }

    if (dto.name !== undefined) budget.name = dto.name;
    if (dto.category !== undefined) budget.category = dto.category.toLowerCase();
    if (dto.limitAmount !== undefined) budget.limitAmount = parseFloat(String(dto.limitAmount));
    if (dto.spentAmount !== undefined) budget.spentAmount = parseFloat(String(dto.spentAmount));
    if (dto.period !== undefined) budget.period = dto.period;
    if (dto.periodType !== undefined) budget.periodType = dto.periodType;
    if (dto.startDate !== undefined) budget.startDate = Number(dto.startDate);
    if (dto.endDate !== undefined) budget.endDate = Number(dto.endDate);
    if (dto.isOverall !== undefined) budget.isOverall = !!dto.isOverall;
    if (dto.fixedObligations !== undefined) budget.fixedObligations = parseFloat(String(dto.fixedObligations));
    if (dto.isManuallyActivated !== undefined) budget.isManuallyActivated = !!dto.isManuallyActivated;
    if (dto.effectiveStartDate !== undefined) budget.effectiveStartDate = dto.effectiveStartDate ? Number(dto.effectiveStartDate) : null;
    if (dto.parentBudgetId !== undefined) budget.parentBudgetId = dto.parentBudgetId || null;
    if (dto.isPaused !== undefined) budget.isPaused = !!dto.isPaused;

    budget.updatedAt = Date.now();
    return this.budgetDeclarationRepository.save(budget);
  }

  /**
   * Soft-delete a budget
   */
  async deleteBudget(userId: string, id: string) {
    const budget = await this.budgetDeclarationRepository.findOne({
      where: { id, userId, isDeleted: false },
    });
    if (!budget) {
      throw new BadRequestException('Budget not found.');
    }
    budget.isDeleted = true;
    budget.updatedAt = Date.now();
    await this.budgetDeclarationRepository.save(budget);
    return { success: true, message: 'Budget deleted successfully.' };
  }

  /**
   * Directly ingests SMS from native Android receiver without React Native overhead.
   */
  /**
   * Loads the rows an SMS batch could match: everything carrying one of its identities
   * (including deleted rows, so a deleted or dismissed transaction never comes back) and
   * everything stored around its timestamps.
   */
  private async loadSmsLedgerRows(
    userId: string,
    ledger: 'transactions' | 'income',
    items: SmsLedgerItem[],
  ): Promise<{ entities: Map<string, Transaction | IncomeRecord>; rows: LedgerRow[] }> {
    const keys = new Set<string>();
    for (const item of items) {
      for (const k of smsReviewKeys(item)) keys.add(k);
      const ref = (item.referenceId || '').trim();
      if (ref) keys.add(ref);
      if (item.notifId) keys.add(item.notifId);
      if (item.emailId) keys.add(item.emailId);
    }
    const times = items.map((i) => i.timestamp);
    // Wide enough for a notification and its SMS arriving minutes apart, and for a bank email
    // that arrived hours after its SMS (or holds only the time it was received)
    const window = Math.max(SAME_SMS_WINDOW_MS, NOTIF_SMS_WINDOW_MS, EMAIL_WINDOW_MS);
    const from = Math.min(...times) - window;
    const to = Math.max(...times) + window;
    const keyList = Array.from(keys);

    const repo: Repository<Transaction | IncomeRecord> =
      ledger === 'transactions' ? (this.transactionRepository as any) : (this.incomeRecordRepository as any);
    const found = await repo
      .createQueryBuilder('r')
      .where('r.userId = :userId', { userId })
      .andWhere(
        new Brackets((qb) => {
          qb.where('r.timestamp BETWEEN :from AND :to', { from: String(from), to: String(to) });
          if (keyList.length > 0) {
            qb.orWhere('r.smsId IN (:...keys)', { keys: keyList })
              .orWhere('r.contentId IN (:...keys)', { keys: keyList })
              .orWhere('r.notifId IN (:...keys)', { keys: keyList })
              .orWhere('r.emailId IN (:...keys)', { keys: keyList });
          }
        }),
      )
      .getMany();

    const entities = new Map<string, Transaction | IncomeRecord>();
    const rows: LedgerRow[] = [];
    for (const entity of found) {
      let amount: number | null = entity.amount ?? null;
      let party: string | null =
        ledger === 'transactions' ? (entity as Transaction).merchant : (entity as IncomeRecord).source;
      if (entity.encAmount != null) {
        try {
          if (ledger === 'transactions') {
            const dec = await this.fieldCipherService.readTransactionDualRun(userId, entity as Transaction);
            amount = dec.amount;
            party = dec.merchant || party;
          } else {
            const dec = await this.fieldCipherService.readIncomeDualRun(userId, entity as IncomeRecord);
            amount = dec.amount;
            party = dec.source || party;
          }
        } catch {
          // Unread, this row would not match its own SMS and a duplicate would be saved
          this.refuseUnreadable('SMS duplicate check', 1, userId, entity.id);
        }
      }
      entities.set(entity.id, entity);
      rows.push({
        id: entity.id,
        amount,
        timestamp: Number(entity.timestamp),
        smsId: entity.smsId ?? null,
        contentId: entity.contentId ?? null,
        party,
        bankProfileId: entity.bankProfileId ?? null,
        isDeleted: !!entity.isDeleted,
        notifId: entity.notifId ?? null,
        notifSeen: entity.notifSeen ?? null,
        emailId: entity.emailId ?? null,
        balanceMoved: entity.balanceMoved ?? null,
      });
    }
    return { entities, rows };
  }

  /**
   * The single SMS ingestion path, shared by the live receiver and inbox re-scans.
   * - Same SMS already stored → silent no-op (and any stale review for it is closed).
   * - Row stored before SMS identities existed → claimed: the SMS identity is written onto it.
   * - A different SMS, same amount and merchant within 2 minutes → one duplicate review, asked once.
   * - Completes a row created from a payment notification (merged): identity + account written,
   *   amount counted in insertedTotal only if the notification didn't move the balance already.
   * - Otherwise → new row.
   * Callers hold the user lock and move the balance by `insertedTotal` (what isn't in it yet).
   */
  private async ingestSmsItems(
    userId: string,
    ledger: 'transactions' | 'income',
    rawItems: SmsLedgerItem[],
    options: { status?: string; preloadedRules?: UserMerchantTag[] } = {},
  ): Promise<{ outcomes: SmsOutcome[]; inserted: (Transaction | IncomeRecord)[]; insertedTotal: number }> {
    if (rawItems.length === 0) return { outcomes: [], inserted: [], insertedTotal: 0 };

    // Oldest first, so each SMS claims its own legacy row before a later look-alike can
    const order = rawItems.map((item, idx) => ({ item, idx })).sort((a, b) => a.item.timestamp - b.item.timestamp);
    const { rows, entities } = await this.loadSmsLedgerRows(userId, ledger, rawItems);
    const claimed = new Set<string>();
    const outcomes: SmsOutcome[] = new Array(rawItems.length);
    const inserted: (Transaction | IncomeRecord)[] = [];
    let insertedTotal = 0;
    const recordedKeys: string[] = [];
    const repo: Repository<any> = ledger === 'transactions' ? this.transactionRepository : this.incomeRecordRepository;

    for (const { item, idx } of order) {
      const match = classifySms(rows, item, claimed);

      if (match.kind === 'same' || match.kind === 'legacy') {
        claimed.add(match.row.id);
        // Write the SMS identity onto the row so future scans match it directly
        const patch: { smsId?: string; contentId?: string; encCounterparty?: Buffer } = {};
        if (item.contentId && !match.row.contentId) patch.contentId = item.contentId;
        if (item.smsId && !isSmsIdentity(match.row.smsId)) patch.smsId = item.smsId;
        // Rows saved before the parser kept who it was with get it from a re-scan of the same SMS
        const stored = entities.get(match.row.id);
        if (item.counterpartyKey && stored && !stored.encCounterparty) {
          patch.encCounterparty = await this.fieldCipherService.encryptCounterparty(
            userId,
            ledger,
            match.row.id,
            item.counterpartyKey,
          );
          stored.encCounterparty = patch.encCounterparty;
        }
        if (Object.keys(patch).length > 0) {
          await this.updateLedgerRow(userId, ledger, match.row.id, patch);
          if (patch.contentId) match.row.contentId = patch.contentId;
          if (patch.smsId) match.row.smsId = patch.smsId;
        }
        recordedKeys.push(...smsReviewKeys(item));
        outcomes[idx] = 'already_recorded';
        continue;
      }

      if (match.kind === 'email') {
        // The bank's email came first and already moved the balance, unless it didn't know the
        // account. The SMS gives the row its identity, the bank's exact time and the account.
        claimed.add(match.row.id);
        const patch: { smsId?: string; contentId?: string; bankProfileId?: string; timestamp?: number; encCounterparty?: Buffer } = {};
        if (item.smsId) patch.smsId = item.smsId;
        if (item.contentId) {
          patch.contentId = item.contentId;
          patch.timestamp = item.timestamp;
        }
        if (item.bankProfileId && !match.row.bankProfileId) patch.bankProfileId = item.bankProfileId;
        const stored = entities.get(match.row.id);
        if (item.counterpartyKey && stored && !stored.encCounterparty) {
          patch.encCounterparty = await this.fieldCipherService.encryptCounterparty(userId, ledger, match.row.id, item.counterpartyKey);
        }
        if (Object.keys(patch).length > 0) {
          // Through updateLedgerRow: raises row_version (re-encrypting the row) as the guard requires
          await this.updateLedgerRow(userId, ledger, match.row.id, patch);
          if (patch.smsId) match.row.smsId = patch.smsId;
          if (patch.contentId) match.row.contentId = patch.contentId;
          if (patch.bankProfileId) match.row.bankProfileId = patch.bankProfileId;
          if (patch.timestamp) match.row.timestamp = patch.timestamp;
        }
        recordedKeys.push(...smsReviewKeys(item));
        if (patch.bankProfileId) {
          // The email didn't say the account, so it moved no balance ("Which account?" was
          // pending): this SMS names the account and moves it, once
          insertedTotal += item.amount;
          outcomes[idx] = 'merged';
        } else {
          outcomes[idx] = 'already_recorded';
        }
        continue;
      }

      if (match.kind === 'merge') {
        // The payment notification came first; this SMS confirms it. Write the SMS identity and
        // account onto that row. It moves the balance only if the notification didn't (it hadn't
        // said which account).
        claimed.add(match.row.id);
        const alreadyMoved = isBalanceMoved(match.row);
        const patch: {
          smsId?: string;
          contentId?: string;
          bankProfileId?: string;
          timestamp?: number;
          encCounterparty?: Buffer;
          balanceMoved?: boolean;
        } = {};
        if (item.bankProfileId && !alreadyMoved) patch.balanceMoved = true;
        if (item.smsId) patch.smsId = item.smsId;
        if (item.contentId) {
          patch.contentId = item.contentId;
          // A row with a content_id holds that SMS's exact sent time (isSameSms relies on it), and
          // the bank's time is the authoritative one anyway
          patch.timestamp = item.timestamp;
        }
        if (item.bankProfileId && !match.row.bankProfileId) patch.bankProfileId = item.bankProfileId;
        // Scan & pay saved it to the account the person picked; the bank says another one
        const movedFrom = alreadyMoved && smsMovesScanPay(match.row, item.bankProfileId) ? match.row.bankProfileId : null;
        if (movedFrom) patch.bankProfileId = item.bankProfileId!;
        const stored = entities.get(match.row.id);
        if (item.counterpartyKey && stored && !stored.encCounterparty) {
          patch.encCounterparty = await this.fieldCipherService.encryptCounterparty(
            userId,
            ledger,
            match.row.id,
            item.counterpartyKey,
          );
        }
        if (Object.keys(patch).length > 0) {
          await this.updateLedgerRow(userId, ledger, match.row.id, patch);
          if (patch.smsId) match.row.smsId = patch.smsId;
          if (patch.contentId) match.row.contentId = patch.contentId;
          if (patch.bankProfileId) match.row.bankProfileId = patch.bankProfileId;
          if (patch.timestamp) match.row.timestamp = patch.timestamp;
        }
        recordedKeys.push(...smsReviewKeys(item));
        if (patch.balanceMoved) match.row.balanceMoved = true;
        if (movedFrom) {
          // Give the amount back to the picked account; the caller takes it from the bank's one
          const wrong = await this.bankProfileRepository.findOne({ where: { id: movedFrom, userId } });
          if (wrong) {
            const back = ledger === 'transactions' ? item.amount : -item.amount;
            await this.applySmsBalance(userId, wrong, item.timestamp, { delta: back });
          }
        }
        if (!alreadyMoved || movedFrom) insertedTotal += item.amount;
        outcomes[idx] = 'merged';
        continue;
      }

      // The other side of a self transfer the app already added (it would look like a double
      // payment): this SMS fills it in, its balance already moved, instead of a second row
      const adopted = await this.transferLinker.adoptMirror(userId, ledger, {
        amount: item.amount,
        timestamp: item.timestamp,
        bankProfileId: item.bankProfileId ?? null,
        smsId: item.smsId ?? null,
        contentId: item.contentId ?? null,
        referenceId: item.referenceId ?? null,
      });
      if (adopted) {
        claimed.add(adopted);
        recordedKeys.push(...smsReviewKeys(item));
        outcomes[idx] = 'already_recorded';
        continue;
      }

      if (match.kind === 'duplicate') {
        const keys = smsReviewKeys(item);
        const previous = await this.notificationsService.findDuplicateReviews(userId, keys).catch(() => []);
        if (previous.length > 0) {
          outcomes[idx] = 'review_pending';
          continue;
        }
        await this.sendSmsDuplicateReview(userId, item, ledger).catch((err) =>
          this.logger.warn(`Failed to dispatch duplicate alert: ${err.message}`),
        );
        outcomes[idx] = 'review';
        continue;
      }

      const entity = await this.buildSmsLedgerEntity(userId, ledger, item, options);
      inserted.push(entity);
      insertedTotal += item.amount;
      claimed.add(entity.id);
      rows.push({
        id: entity.id,
        amount: item.amount,
        timestamp: item.timestamp,
        smsId: item.smsId ?? null,
        contentId: item.contentId ?? null,
        party: item.merchant,
        bankProfileId: item.bankProfileId ?? null,
        isDeleted: false,
      });
      outcomes[idx] = 'recorded';
    }

    if (inserted.length > 0) {
      await repo.save(inserted);
      await this.transferLinker.linkRows(userId, ledger, inserted.map((e) => e.id));
    }
    if (recordedKeys.length > 0) {
      await this.notificationsService.resolveStaleDuplicateReviews(userId, recordedKeys).catch(() => 0);
    }
    return { outcomes, inserted, insertedTotal };
  }

  /** Creates (unsaved) an encrypted ledger row for an SMS, carrying its identity. */
  private async buildSmsLedgerEntity(
    userId: string,
    ledger: 'transactions' | 'income',
    item: SmsLedgerItem,
    options: { status?: string; preloadedRules?: UserMerchantTag[]; isDeleted?: boolean; idPrefix?: string } = {},
  ): Promise<Transaction | IncomeRecord> {
    const isDeleted = !!options.isDeleted;
    if (ledger === 'transactions') {
      const txId = (options.idPrefix || 'tx_sms_') + Math.random().toString(36).substr(2, 9);
      const category =
        item.category ||
        (item.merchant || item.body
          ? await this.classifyCategory(item.merchant, userId, options.preloadedRules, item.body, item.kind)
          : 'miscellaneous');
      const enc = await this.fieldCipherService.encryptTransactionFields(userId, txId, {
        amount: item.amount,
        merchant: item.merchant || 'Merchant',
      });
      const tx = this.transactionRepository.create({
        id: txId,
        userId,
        amount: null as any,
        category,
        merchant: null as any,
        encAmount: enc.encAmount,
        encMerchant: enc.encMerchant,
        merchantIdx: enc.merchantIdx,
        rowVersion: enc.rowVersion,
        timestamp: item.timestamp,
        bankProfileId: item.bankProfileId ?? null,
        smsId: item.smsId || item.contentId || undefined,
        contentId: item.contentId ?? null,
        isAnomaly: item.amount > 5000,
        status: options.status || 'cleared',
        templateKey: item.templateKey ?? null,
        detectedFrom: item.detectedFrom ?? null,
        updatedAt: Date.now(),
        isDeleted,
      });
      if (item.counterpartyKey) {
        tx.encCounterparty = await this.fieldCipherService.encryptCounterparty(userId, 'transactions', txId, item.counterpartyKey);
      }
      return tx;
    }

    const incId = (options.idPrefix || 'income_sms_') + Math.random().toString(36).substr(2, 9);
    const enc = await this.fieldCipherService.encryptIncomeFields(userId, incId, {
      amount: item.amount,
      source: item.merchant || 'Direct Credit',
    });
    const income = this.incomeRecordRepository.create({
      id: incId,
      userId,
      amount: null as any,
      source: null as any,
      encAmount: enc.encAmount,
      encSource: enc.encSource,
      sourceIdx: enc.sourceIdx,
      rowVersion: enc.rowVersion,
      // Same rules as the app: salary, refund/cashback, interest, money from yourself, else Money in
      category: item.category
        ? item.category.toLowerCase()
        : categoryForTransaction({ merchant: item.merchant, body: item.body, type: 'credit', isSalary: !!item.isSalary, kind: item.kind }).category,
      timestamp: item.timestamp,
      bankProfileId: item.bankProfileId ?? null,
      smsId: item.smsId || item.contentId || null,
      contentId: item.contentId ?? null,
      status: options.status === 'needs_review' ? 'needs_review' : null,
      templateKey: item.templateKey ?? null,
      detectedFrom: item.detectedFrom ?? null,
      updatedAt: Date.now(),
      isDeleted,
    });
    if (item.counterpartyKey) {
      income.encCounterparty = await this.fieldCipherService.encryptCounterparty(userId, 'income', incId, item.counterpartyKey);
    }
    return income;
  }

  /** "Did you pay twice?" for a second, distinct SMS that matches an existing payment. */
  private async sendSmsDuplicateReview(userId: string, item: SmsLedgerItem, ledger: 'transactions' | 'income') {
    const timeStr = new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const isCredit = item.type === 'credit';
    await this.notificationsService.sendNotification(userId, {
      title: `Potential Duplicate: ₹${item.amount}`,
      body: isCredit
        ? `We received another ₹${item.amount} credit from ${item.merchant || 'Direct Credit'} around ${timeStr}. Add this income?`
        : `We detected another ₹${item.amount} payment to ${item.merchant || 'Merchant'} around ${timeStr}. Was this a second payment?`,
      type: 'review',
      payload: {
        action: 'duplicate_transaction_review',
        source: 'sms',
        ledger,
        transactionData: {
          amount: item.amount,
          type: item.type,
          merchant: item.merchant || (isCredit ? 'Direct Credit' : 'Merchant'),
          category: item.category,
          timestamp: item.timestamp,
          bankProfileId: item.bankProfileId ?? null,
          smsId: item.smsId || item.contentId,
          contentId: item.contentId,
          referenceId: item.referenceId || undefined,
          source: 'sms',
          detectedFrom: item.detectedFrom,
        },
      },
    });
  }

  /**
   * Inbox re-scan (manual 48h sync, 30-day setup, app resume). Uses SMS identity rules,
   * never statement-upload rules, so re-reading an SMS can't raise a review.
   */
  async syncSmsCatchup(userId: string, data: OcrSyncDto) {
    return this.withUserLock(userId, async () => {
      const isUnassigned = !data.bankProfileId || data.bankProfileId === 'unassigned';
      let bank: BankProfile | null = null;
      if (!isUnassigned) {
        bank = await this.bankProfileRepository.findOne({
          where: { id: data.bankProfileId, userId, isDeleted: false },
        });
        if (!bank) {
          throw new BadRequestException('Bank account profile not found.');
        }
      }
      const bankProfileId = bank ? bank.id : null;

      const toItem = (t: OcrSyncDto['transactions'][number]): SmsLedgerItem | null => {
        const amount = parseFloat(String(t.amount));
        if (isNaN(amount) || amount <= 0) return null;
        let timestamp = Number(t.timestamp);
        if (!timestamp || isNaN(timestamp)) {
          timestamp = new Date(`${t.date}T${(t.time || '12:00:00').trim()}`).getTime();
        }
        if (isNaN(timestamp)) return null;
        const ref = t.referenceId ? String(t.referenceId).trim() : undefined;
        return {
          type: t.type,
          amount,
          merchant: t.merchant || '',
          category: t.category,
          timestamp,
          referenceId: ref,
          smsId: t.smsId || (ref ? `ref_${ref}` : t.contentId),
          contentId: t.contentId,
          bankProfileId,
          counterpartyKey: cleanCounterpartyKey(t.counterpartyKey),
          kind: t.kind,
          confidence: t.confidence,
          templateKey: t.templateKey,
        };
      };
      const items = data.transactions.map(toItem).filter((i): i is SmsLedgerItem => !!i);

      // Credits: the user's template answers first, then the confidence guard (as for real-time SMS)
      const templateRules = items.some((i) => i.templateKey)
        ? await this.loadTemplateRules(userId)
        : new Map<string, TemplateAnswer>();
      const decide = (i: SmsLedgerItem) => smsDecision(i.type, i.confidence, i.templateKey, templateRules);

      const preloadedRules = await this.userMerchantTagRepository.find({ where: { userId } }).catch(() => []);
      const debits = await this.ingestSmsItems(
        userId,
        'transactions',
        items.filter((i) => i.type === 'debit' && decide(i) !== 'drop'),
        { preloadedRules },
      );
      const credits = await this.ingestSmsItems(
        userId,
        'income',
        items.filter((i) => i.type === 'credit' && decide(i) === 'count'),
        { preloadedRules },
      );
      // Held for review: saved, but they never move the balance by their amount
      const held = await this.ingestSmsItems(
        userId,
        'income',
        items.filter((i) => i.type === 'credit' && decide(i) === 'review'),
        { preloadedRules, status: 'needs_review' },
      );

      const addedTransactionsCount = debits.inserted.length;
      const addedIncomeCount = credits.inserted.length + held.inserted.length;
      const all = [...debits.outcomes, ...credits.outcomes, ...held.outcomes];

      if (bank) {
        if (data.applyBalanceChange === false) {
          // Balance left as is
        } else if (data.updatedBalance !== undefined && data.updatedBalance !== null && !isNaN(Number(data.updatedBalance))) {
          // Newest available balance stated by the bank in the scanned SMS
          bank.currentBalance = Math.round(parseFloat(String(data.updatedBalance)) * 100) / 100;
          bank.lastSyncTimestamp = Date.now();
          bank.updatedAt = Date.now();
          await this.bankProfileRepository.save(bank);
          // When that balance was stated: a credit held for review before it is already included
          const statedAt = Math.max(
            0,
            ...data.transactions
              .filter((t) => t.availableBalance !== undefined && t.availableBalance !== null)
              .map((t) => Number(t.timestamp) || 0),
          );
          if (statedAt > 0) {
            await this.dataSource
              .query(
                `UPDATE core.bank_profiles SET balance_as_of = GREATEST(COALESCE(balance_as_of, 0), $3) WHERE id = $1 AND user_id = $2`,
                [bank.id, userId, Math.min(statedAt, Date.now() + 5 * 60 * 1000)],
              )
              .catch(() => undefined);
          }
        } else {
          // Only amounts not counted yet: rows inserted, and rows an SMS completed (not credits
          // held for review)
          const change = credits.insertedTotal - debits.insertedTotal;
          if (change !== 0) {
            bank.currentBalance = Math.round((parseFloat(String(bank.currentBalance || 0)) + change) * 100) / 100;
            bank.lastSyncTimestamp = Date.now();
            bank.updatedAt = Date.now();
            await this.bankProfileRepository.save(bank);
          }
        }
      }

      await this.invalidateUserSyncCache(userId);
      return {
        success: true,
        addedTransactionsCount,
        addedIncomeCount,
        alreadyRecordedCount: all.filter((o) => o === 'already_recorded').length,
        reviewCount: all.filter((o) => o === 'review').length,
        needsReviewCount: held.inserted.length,
        updatedBalance: bank ? bank.currentBalance : null,
      };
    });
  }

  async ingestDirectSms(userId: string, data: DirectSmsDto) {
    return this.withUserLock(userId, async () => {
    this.logger.log(`Direct native SMS ingestion for user ${userId} from ${data.sender}`);
    const bankProfiles = await this.bankProfileRepository.find({
      where: { userId, isDeleted: false },
    });

    // Only bank alerts may be processed; personal or unknown senders are dropped unparsed
    if (!isBankSmsSender(data.sender, bankProfiles.map((b) => b.smsSenderId))) {
      this.logger.log(`Direct SMS ignored: sender is not a bank`);
      return { success: false, reason: 'not_bank_sender' };
    }

    // Current apps parse on the phone and send only the extracted fields; legacy apps send the text
    // Apps older than message kinds send neither kind nor confidence
    const parsed: (Omit<ParsedTransaction, 'kind' | 'confidence'> & Partial<Pick<ParsedTransaction, 'kind' | 'confidence'>>) | null =
      data.parsed ? { ...data.parsed, kind: data.parsed.kind as SmsKind | undefined } : parseSMS(data.sender, data.body || '');
    if (!parsed) {
      this.logger.log(`Direct SMS ignored: Not a financial transaction pattern`);
      return { success: false, reason: 'not_transaction_pattern' };
    }
    // Shadow mode: confidence is measured before anything acts on it (no message content logged)
    this.logger.log(`Direct SMS parsed: kind=${parsed.kind ?? 'none'} confidence=${parsed.confidence ?? 'none'}`);
    // A credit the parser isn't sure is real money in (a card repayment, a lender's message...)
    // is kept but asked about, never counted or announced on its own. Older phones send no score.
    const templateKey = data.parsed?.templateKey;
    const rules = templateKey ? await this.loadTemplateRules(userId) : new Map<string, TemplateAnswer>();
    const decision = smsDecision(parsed.type, parsed.confidence, templateKey, rules);
    if (decision === 'drop') {
      this.logger.log(`Direct SMS ignored: the user marked this template as not ${parsed.type === 'credit' ? 'money in' : 'money out'}`);
      return { success: false, reason: 'user_template_rule' };
    }
    const needsReview = decision === 'review';

    const parsedSuffix = (parsed.accountSuffix || '').replace(/\D/g, '').slice(-4);

    const senderBank = detectBankFromSender(data.sender) || (parsed.bankName !== 'Bank' ? parsed.bankName : null);

    const candidateBanks = bankProfiles.filter((b) => {
      const profileBankName = (b.bankName || '').toLowerCase();
      const senderMatches = this.matchesSmsSender(data.sender, b.smsSenderId);
      const bankNameMatches = senderBank && profileBankName.includes(senderBank.toLowerCase());
      return senderMatches || bankNameMatches;
    });

    let matchedBank: BankProfile | null = null;

    if (parsedSuffix && parsedSuffix !== 'XXXX') {
      matchedBank = candidateBanks.find((b) => {
        const dbSuffix = (b.accountNumberSuffix || '').replace(/\D/g, '').slice(-4);
        return dbSuffix === parsedSuffix;
      }) || null;
      // A linked debit card routes its spends to the card's account
      if (!matchedBank) {
        matchedBank = candidateBanks.find((b) => this.debitCardsOf(b).includes(parsedSuffix)) || null;
      }
      if (!matchedBank && parsed.isDebitCard) {
        const owners = bankProfiles.filter((b) => this.debitCardsOf(b).includes(parsedSuffix));
        if (owners.length === 1) matchedBank = owners[0];
      }
    } else if (candidateBanks.length === 1) {
      matchedBank = candidateBanks[0];
    }

    if (matchedBank && matchedBank.smsConsent === false) {
      this.logger.log(`SMS consent disabled for bank ${matchedBank.bankName}`);
      return { success: false, reason: 'consent_disabled' };
    }

    const txTime = data.timestamp && !isNaN(Number(data.timestamp)) ? Number(data.timestamp) : Date.now();

    const incomingRef = parsed.referenceId;
    let directSmsId: string;
    // Legacy apps send the text; current apps send the phone-computed hash (same algorithm)
    const contentId = data.contentId || (data.body ? smsContentId(data.body) : undefined);
    if (incomingRef) {
      directSmsId = `ref_${incomingRef}`;
    } else if (data.smsId) {
      directSmsId = data.smsId;
    } else {
      directSmsId = contentId || smsContentId(data.body || '');
    }

    const smsItem: SmsLedgerItem = {
      type: parsed.type,
      amount: parsed.amount,
      merchant: parsed.merchant || '',
      isSalary: parsed.isSalary,
      body: data.body || '',
      timestamp: txTime,
      referenceId: incomingRef,
      smsId: directSmsId,
      contentId,
      bankProfileId: matchedBank ? matchedBank.id : null,
      counterpartyKey: cleanCounterpartyKey(parsed.counterpartyKey),
      kind: parsed.kind,
      confidence: parsed.confidence,
      templateKey,
    };

    if (!matchedBank) {
      // Review Queue (bankProfileId: null) without touching any bank balance; a retried SMS is still a no-op
      const { outcomes, inserted: queued } = await this.ingestSmsItems(userId, 'transactions', [smsItem], { status: 'pending_review' });
      if (outcomes[0] === 'merged') {
        await this.invalidateUserSyncCache(userId);
        return { success: true, merged: true, message: 'Matched to the payment notification' };
      }
      if (outcomes[0] !== 'recorded') {
        return {
          success: true,
          duplicate: true,
          idempotent: outcomes[0] === 'already_recorded',
          message: outcomes[0] === 'already_recorded' ? 'Transaction already recorded' : 'Potential duplicate queued for review',
        };
      }
      await this.invalidateUserSyncCache(userId);

      if (parsed.isDebitCard && parsed.type === 'debit' && /^\d{4}$/.test(parsedSuffix) && candidateBanks.length > 0) {
        this.promptDebitCardLink(userId, parsedSuffix, parsed, candidateBanks).catch((err) =>
          this.logger.warn(`Failed to dispatch debit card prompt: ${err.message}`),
        );
      }

      return {
        success: true,
        ingested: true,
        type: parsed.type,
        amount: parsed.amount,
        updatedBalance: null,
        bankName: 'Unassigned',
        accountSuffix: parsedSuffix || 'XXXX',
        merchant: parsed.merchant,
        isUnassigned: true,
        // The phone's alert opens this row when tapped
        id: queued[0]?.id ?? null,
        ledger: 'transactions',
      };
    }

    const ledger = parsed.type === 'debit' ? 'transactions' : 'income';
    const { outcomes, inserted, insertedTotal } = await this.ingestSmsItems(
      userId,
      ledger,
      [smsItem],
      needsReview ? { status: 'needs_review' } : {},
    );
    const outcome = outcomes[0];

    if (outcome === 'already_recorded') {
      return {
        success: true,
        duplicate: true,
        idempotent: true,
        message: parsed.type === 'debit' ? 'Transaction already recorded' : 'Income already recorded',
      };
    }
    if (outcome === 'review' || outcome === 'review_pending') {
      return { success: true, duplicate: true, message: 'Potential duplicate queued for review' };
    }

    const ingested = true;
    const statedBalance =
      parsed.availableBalance !== undefined && !isNaN(parsed.availableBalance) && parsed.availableBalance >= 0
        ? parsed.availableBalance
        : undefined;
    // A credit under review moves the balance only by a balance the bank states, never by its amount
    const balanceChange =
      statedBalance !== undefined
        ? { absolute: statedBalance }
        : (needsReview && outcome !== 'merged') || (outcome === 'merged' && insertedTotal === 0) // the notification moved it
          ? null
          : { delta: parsed.type === 'debit' ? -parsed.amount : parsed.amount };
    const newBalance = balanceChange
      ? await this.applySmsBalance(
          userId,
          matchedBank,
          Math.min(txTime, Date.now() + 5 * 60 * 1000), // a phone clock set ahead can't block later SMS
          balanceChange,
        )
      : null;

    await this.invalidateUserSyncCache(userId);

    const underReview = needsReview && outcome !== 'merged';
    return {
      success: true,
      // A merged SMS completed a payment the notification already announced: no second alert.
      // A credit under review isn't announced as money received either.
      ingested: outcome === 'merged' || underReview ? false : ingested,
      merged: outcome === 'merged' || undefined,
      needsReview: underReview || undefined,
      type: parsed.type,
      amount: parsed.amount,
      updatedBalance: newBalance,
      bankName: matchedBank.bankName,
      accountSuffix: matchedBank.accountNumberSuffix,
      merchant: parsed.merchant,
      // The phone's alert opens this row when tapped
      id: inserted[0]?.id ?? null,
      ledger,
    };
    });
  }

  /**
   * A payment-app notification (GPay, PhonePe, a bank app...) parsed on the phone.
   *
   * Notifications usually arrive seconds before the bank SMS for the same payment, and some
   * users get no SMS at all. One payment must be one row, so (sms-dedupe.util.ts):
   *  - already announced (retry, or a second app with the same UPI reference) → no-op
   *  - SMS already stored → the notification is attached to that row
   *  - otherwise → a new row, which the SMS completes when it arrives (`merged`)
   * A new row moves the balance of its account when that is known, and is marked `balanceMoved` so
   * the SMS or email that follows doesn't count it twice (many small payments never get one).
   * Without an account, the SMS or email that names it moves the balance.
   */
  async ingestDirectNotification(userId: string, data: DirectNotificationDto) {
    return this.withUserLock(userId, async () => {
      const source = resolveNotificationSource(data.source, data.appName);
      if (!source) {
        this.logger.log(`Direct notification ignored: ${data.source} is never read`);
        return { success: false, reason: 'unsupported_source' };
      }

      const parsed = data.parsed;
      const bankProfiles = await this.bankProfileRepository.find({ where: { userId, isDeleted: false } });
      const suffix = (parsed.accountSuffix || '').replace(/\D/g, '').slice(-4);
      const sourceBank = (source.bankName || '').toLowerCase();
      const ofSourceBank = sourceBank
        ? bankProfiles.filter((b) => (b.bankName || '').toLowerCase().includes(sourceBank))
        : bankProfiles;

      let matchedBank: BankProfile | null = null;
      if (/^\d{4}$/.test(suffix)) {
        matchedBank =
          ofSourceBank.find((b) => (b.accountNumberSuffix || '').replace(/\D/g, '').slice(-4) === suffix) ||
          ofSourceBank.find((b) => this.debitCardsOf(b).includes(suffix)) ||
          null;
      } else if (sourceBank && ofSourceBank.length === 1) {
        // A bank app with one account at that bank
        matchedBank = ofSourceBank[0];
      }
      if (matchedBank && matchedBank.smsConsent === false) {
        return { success: false, reason: 'consent_disabled' };
      }

      // A phone clock set ahead can't place a payment in the future
      const timestamp = Math.min(Number(data.timestamp) || Date.now(), Date.now() + 5 * 60 * 1000);
      const ref = (parsed.referenceId || '').trim() || undefined;
      const ledger = parsed.type === 'debit' ? 'transactions' : 'income';
      const item: SmsLedgerItem = {
        type: parsed.type,
        amount: parsed.amount,
        merchant: parsed.merchant || '',
        timestamp,
        referenceId: ref,
        // The UPI reference is the identity the bank SMS will carry too
        smsId: ref ? `ref_${ref}` : data.notifId,
        bankProfileId: matchedBank ? matchedBank.id : null,
        counterpartyKey: cleanCounterpartyKey(parsed.counterpartyKey),
        notifId: data.notifId,
        detectedFrom: fromApp(data.source),
      };

      const { rows, entities } = await this.loadSmsLedgerRows(userId, ledger, [item]);
      const match = classifyNotification(rows, {
        amount: item.amount,
        timestamp,
        notifId: data.notifId,
        app: data.source,
        merchant: item.merchant,
        referenceId: ref,
        bankProfileId: item.bankProfileId,
      });
      const repo: Repository<any> = ledger === 'transactions' ? this.transactionRepository : this.incomeRecordRepository;

      const moveBalance = (bank: BankProfile) =>
        this.applySmsBalance(userId, bank, timestamp, { delta: parsed.type === 'debit' ? -parsed.amount : parsed.amount });

      // PhonePe announced it first without saying the account; the bank's own app names it now
      const namesAccount =
        match.kind !== 'new' && !!matchedBank && !match.row.bankProfileId && !match.row.isDeleted && isNotificationOnly(match.row);

      if (match.kind === 'same') {
        if (matchedBank && namesAccount) {
          await this.updateLedgerRow(userId, ledger, match.row.id, { bankProfileId: matchedBank.id, balanceMoved: true });
          await moveBalance(matchedBank);
          await this.invalidateUserSyncCache(userId);
        }
        return { success: true, duplicate: true, idempotent: true };
      }

      if (match.kind === 'attach' || match.kind === 'join') {
        const patch: LedgerRowChanges = { notifSeen: markNotifSeen(match.row.notifSeen, data.source, data.notifId) };
        if (match.kind === 'attach') {
          patch.notifId = data.notifId;
          // Already counted when it was saved: keep that known now that it carries a notification
          if (isBalanceMoved(match.row)) patch.balanceMoved = true;
        } else if (!match.row.isDeleted) {
          if (matchedBank && namesAccount) {
            patch.bankProfileId = matchedBank.id;
            patch.balanceMoved = true;
          }
          // The bank SMS will carry the same reference
          if (ref && isNotificationOnly(match.row) && !match.row.smsId?.startsWith('ref_')) patch.smsId = `ref_${ref}`;
          // A bank app often says no name where the UPI app does
          if (isRealName(item.merchant) && !isRealName(match.row.party)) {
            patch.text = item.merchant;
            if (ledger === 'transactions' && entities.get(match.row.id)?.category === 'miscellaneous') {
              patch.category = await this.classifyCategory(item.merchant, userId);
            }
          }
        }
        const stored = entities.get(match.row.id);
        if (item.counterpartyKey && stored && !stored.encCounterparty) {
          patch.encCounterparty = await this.fieldCipherService.encryptCounterparty(
            userId,
            ledger,
            match.row.id,
            item.counterpartyKey,
          );
        }
        await this.updateLedgerRow(userId, ledger, match.row.id, patch);
        if (matchedBank && match.kind === 'join' && namesAccount) await moveBalance(matchedBank);
        await this.invalidateUserSyncCache(userId);
        return { success: true, duplicate: true, merged: true };
      }

      const entity = await this.buildSmsLedgerEntity(userId, ledger, item, {
        status: 'cleared',
        idPrefix: ledger === 'transactions' ? 'tx_notif_' : 'income_notif_',
      });
      entity.notifId = data.notifId;
      entity.notifSeen = markNotifSeen(null, data.source, data.notifId);
      entity.balanceMoved = !!matchedBank;
      await repo.save(entity);
      const updatedBalance = matchedBank ? await moveBalance(matchedBank) : null;
      await this.invalidateUserSyncCache(userId);

      return {
        success: true,
        ingested: true,
        type: parsed.type,
        amount: parsed.amount,
        merchant: parsed.merchant,
        appName: source.appName,
        updatedBalance,
        bankName: matchedBank ? matchedBank.bankName : null,
        accountSuffix: matchedBank ? matchedBank.accountNumberSuffix : null,
        // The phone's alert opens this row when tapped
        id: entity.id,
        ledger,
      };
    });
  }

  /**
   * Scan & pay (scan-pay.util.ts): a payment the UPI app reported as successful. Stored like a
   * payment-app notification, so the UPI app's own notification and the bank SMS for it complete
   * this row. When one of them arrived first, that row gets the payee, tag and account instead.
   */
  async recordScanPay(userId: string, data: ScanPayDto) {
    return this.withUserLock(userId, async () => {
      const amount = Math.round(Number(data.amount) * 100) / 100;
      const banks = await this.bankProfileRepository.find({ where: { userId, isDeleted: false } });
      const picked = data.bankProfileId ? banks.find((b) => b.id === data.bankProfileId) || null : null;
      const timestamp = Math.min(Number(data.timestamp) || Date.now(), Date.now() + 5 * 60 * 1000);
      const ref = cleanUpiRef(data.referenceId);
      const notifId = scanPayNotifId(data.clientId);
      const payee = (data.payee || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'UPI payment';
      const item: SmsLedgerItem = {
        type: 'debit',
        amount,
        merchant: payee,
        category: data.category,
        timestamp,
        referenceId: ref,
        smsId: ref ? `ref_${ref}` : notifId,
        bankProfileId: picked ? picked.id : null,
        counterpartyKey: cleanCounterpartyKey(`vpa:${data.vpa}`),
        notifId,
        detectedFrom: fromApp(data.app),
      };

      const { rows, entities } = await this.loadSmsLedgerRows(userId, 'transactions', [item]);
      const match = classifyNotification(rows, {
        amount,
        timestamp,
        notifId,
        app: SCAN_PAY_APP,
        merchant: payee,
        referenceId: ref,
        bankProfileId: item.bankProfileId,
      });
      const bankOf = (id?: string | null) => banks.find((b) => b.id === id) || null;
      const answer = (id: string, bankId: string | null, updatedBalance: number | null) => {
        const bank = bankOf(bankId);
        return {
          success: true,
          id,
          bankProfileId: bank ? bank.id : null,
          bankName: bank ? bank.bankName : null,
          accountSuffix: bank ? bank.accountNumberSuffix : null,
          updatedBalance,
        };
      };

      if (match.kind === 'same') return answer(match.row.id, match.row.bankProfileId ?? null, null);

      if (match.kind === 'attach' || match.kind === 'join') {
        // The bank SMS or the UPI app's notification came first: it keeps its identity, and gets
        // what only the person knows (who, the tag) and, if it had none, the account
        const row = match.row;
        const patch: LedgerRowChanges = { notifSeen: markNotifSeen(row.notifSeen, SCAN_PAY_APP, notifId) };
        if (data.category) patch.category = data.category;
        if (match.kind === 'attach') {
          patch.notifId = notifId;
          if (isBalanceMoved(row)) patch.balanceMoved = true;
        }
        if (isRealName(payee)) patch.text = payee;
        if (ref && isNotificationOnly(row) && !row.smsId?.startsWith('ref_')) patch.smsId = `ref_${ref}`;
        const namesAccount = !!picked && !row.bankProfileId && !row.isDeleted && isNotificationOnly(row);
        if (namesAccount) {
          patch.bankProfileId = picked!.id;
          patch.balanceMoved = true;
        }
        const stored = entities.get(row.id);
        if (item.counterpartyKey && stored && !stored.encCounterparty) {
          patch.encCounterparty = await this.fieldCipherService.encryptCounterparty(userId, 'transactions', row.id, item.counterpartyKey);
        }
        await this.updateLedgerRow(userId, 'transactions', row.id, patch);
        const updatedBalance =
          namesAccount && !isBalanceMoved(row)
            ? await this.applySmsBalance(userId, picked!, timestamp, { delta: -amount })
            : null;
        await this.invalidateUserSyncCache(userId);
        return answer(row.id, patch.bankProfileId ?? row.bankProfileId ?? null, updatedBalance);
      }

      const entity = (await this.buildSmsLedgerEntity(userId, 'transactions', item, {
        status: 'cleared',
        idPrefix: 'tx_notif_',
      })) as Transaction;
      const note = (data.note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (note) {
        const enc = await this.fieldCipherService.encryptTransactionFields(userId, entity.id, { amount, merchant: payee, note });
        entity.encAmount = enc.encAmount;
        entity.encMerchant = enc.encMerchant;
        entity.encNote = enc.encNote;
        entity.merchantIdx = enc.merchantIdx;
        entity.rowVersion = enc.rowVersion;
      }
      entity.notifId = notifId;
      entity.notifSeen = markNotifSeen(null, SCAN_PAY_APP, notifId);
      entity.balanceMoved = !!picked;
      await this.transactionRepository.save(entity);
      const updatedBalance = picked ? await this.applySmsBalance(userId, picked, timestamp, { delta: -amount }) : null;
      await this.invalidateUserSyncCache(userId);
      return answer(entity.id, picked ? picked.id : null, updatedBalance);
    });
  }

  /**
   * Bank alert emails parsed on the phone (docs/plans/email-reading.md). Only senders on the list
   * whose DKIM passed count. Each goes to the mailbox's linked account it names (routeEmail), then
   * classifyEmail decides: same (no-op), attach (an SMS or typed row: the balance already moved),
   * merge (completes a notification row and moves the balance), duplicate (asks), or new.
   */
  async ingestEmailItems(userId: string, data: EmailIngestDto) {
    return this.withUserLock(userId, async () => {
      const [mailbox] = await this.dataSource.query(
        `SELECT id, status, provider FROM core.mailbox_connections WHERE id = $1 AND user_id = $2 AND is_deleted = false`,
        [data.mailboxId, userId],
      );
      if (!mailbox) throw new BadRequestException('Mailbox not found.');
      if (mailbox.status !== 'active') return { success: false, reason: 'mailbox_paused' };
      // Reading switched off for this provider in Render (EMAIL_READING_PROVIDERS)
      if (!canRead(mailbox.provider, providersFromEnv())) return { success: false, reason: 'provider_off' };

      const links: { bank_profile_id: string }[] = await this.dataSource.query(
        `SELECT bank_profile_id FROM core.mailbox_account_links WHERE mailbox_id = $1 AND user_id = $2`,
        [mailbox.id, userId],
      );
      const allBanks = await this.bankProfileRepository.find({ where: { userId, isDeleted: false } });
      const linkedIds = new Set(links.map((l) => l.bank_profile_id));
      const linked = allBanks.filter((b) => linkedIds.has(b.id));
      const bankById = new Map(allBanks.map((b) => [b.id, b] as const));

      const templateRules = data.items.some((i) => i.templateKey)
        ? await this.loadTemplateRules(userId)
        : new Map<string, TemplateAnswer>();
      const preloadedRules = await this.userMerchantTagRepository.find({ where: { userId } }).catch(() => []);
      const counts = {
        added: 0,
        needsReview: 0,
        attached: 0,
        merged: 0,
        alreadyRecorded: 0,
        review: 0,
        unassigned: 0,
        ignored: 0,
        rejected: 0,
      };
      const now = Date.now();

      type Planned = {
        item: SmsLedgerItem;
        timeApprox: boolean;
        held: boolean;
        availableBalance?: number;
        bankName: string;
        /** The mailbox's accounts at this bank, when the email didn't say which one. */
        candidates?: string[];
      };
      const asks: EmailAccountAsk[] = [];
      const planned: Planned[] = [];
      const rejectedDomains = new Map<string, number>();
      for (const e of data.items) {
        const sender = resolveEmailSender(e.senderDomain);
        if (!sender || !e.dkimPass) {
          counts.rejected++;
          // Bank domain only (never the user or the mailbox): spots senders that changed signing
          rejectedDomains.set(`${e.senderDomain}:${sender ? 'dkim' : 'unknown'}`, (rejectedDomains.get(`${e.senderDomain}:${sender ? 'dkim' : 'unknown'}`) || 0) + 1);
          continue;
        }
        const route = routeEmail(linked, allBanks, sender.bankName, e.accountSuffix);
        if (route.kind === 'not_linked') {
          counts.ignored++;
          continue;
        }
        const bank = route.kind === 'routed' ? bankById.get(route.bankId) || null : null;
        if (bank && bank.smsConsent === false) {
          counts.ignored++;
          continue;
        }
        const decision = smsDecision(e.type, e.confidence, e.templateKey, templateRules);
        if (decision === 'drop') {
          counts.ignored++;
          continue;
        }
        const ref = (e.referenceId || '').trim() || undefined;
        planned.push({
          item: {
            type: e.type,
            amount: Math.round(e.amount * 100) / 100,
            merchant: cleanEmailMerchant(e.merchant),
            // A phone clock set ahead can't place a payment in the future
            timestamp: Math.min(Number(e.timestamp) || now, now + 5 * 60 * 1000),
            referenceId: ref,
            // The bank reference is the identity the SMS will carry too
            smsId: ref ? `ref_${ref}` : e.emailId,
            bankProfileId: bank ? bank.id : null,
            counterpartyKey: cleanCounterpartyKey(e.counterpartyKey),
            kind: e.kind,
            confidence: e.confidence,
            templateKey: e.templateKey,
            emailId: e.emailId,
            detectedFrom: fromMailbox(mailbox.provider),
          },
          timeApprox: !!e.timeApprox,
          held: decision === 'review',
          availableBalance: e.availableBalance,
          bankName: sender.bankName,
          candidates: bank ? undefined : linked.filter((b) => isSameBank(b.bankName, sender.bankName)).map((b) => b.id),
        });
        if (!bank) counts.unassigned++;
      }

      // Balance changes, applied oldest first once every row is saved
      const moves: { bank: BankProfile; time: number; change: { absolute?: number; delta?: number } }[] = [];
      const noteMove = (p: Planned, ledger: 'transactions' | 'income', counted: boolean) => {
        const bank = p.item.bankProfileId ? bankById.get(p.item.bankProfileId) : undefined;
        if (!bank) return;
        const stated = !p.timeApprox && p.availableBalance != null && isFinite(p.availableBalance) ? p.availableBalance : undefined;
        if (stated !== undefined) moves.push({ bank, time: p.item.timestamp, change: { absolute: stated } });
        else if (counted) {
          moves.push({ bank, time: p.item.timestamp, change: { delta: ledger === 'transactions' ? -p.item.amount : p.item.amount } });
        }
      };

      for (const ledger of ['transactions', 'income'] as const) {
        const batch = planned
          .filter((p) => (p.item.type === 'debit') === (ledger === 'transactions'))
          .sort((a, b) => a.item.timestamp - b.item.timestamp);
        if (batch.length === 0) continue;
        const { rows, entities } = await this.loadSmsLedgerRows(userId, ledger, batch.map((p) => p.item));
        const repo: Repository<any> = ledger === 'transactions' ? this.transactionRepository : this.incomeRecordRepository;
        const claimed = new Set<string>();
        const inserted: (Transaction | IncomeRecord)[] = [];
        const recordedKeys: string[] = [];

        for (const p of batch) {
          const { item } = p;
          const match = classifyEmail(
            rows,
            {
              amount: item.amount,
              timestamp: item.timestamp,
              emailId: item.emailId!,
              referenceId: item.referenceId,
              bankProfileId: item.bankProfileId,
              timeApprox: p.timeApprox,
            },
            claimed,
          );

          if (match.kind === 'same') {
            claimed.add(match.row.id);
            recordedKeys.push(...smsReviewKeys(item));
            counts.alreadyRecorded++;
            noteMove(p, ledger, false);
            continue;
          }

          if (match.kind === 'attach' || match.kind === 'merge') {
            claimed.add(match.row.id);
            const patch: LedgerRowChanges & { emailId: string } = {
              emailId: item.emailId!,
            };
            const movesBalance = match.kind === 'merge' && !!item.bankProfileId && !isBalanceMoved(match.row);
            if (movesBalance) patch.balanceMoved = true;
            // Only a merge moves the balance, so only a merge may give the row its account
            if (match.kind === 'merge' && item.bankProfileId && !match.row.bankProfileId) {
              patch.bankProfileId = item.bankProfileId;
            }
            const stored = entities.get(match.row.id);
            if (item.counterpartyKey && stored && !stored.encCounterparty) {
              patch.encCounterparty = await this.fieldCipherService.encryptCounterparty(userId, ledger, match.row.id, item.counterpartyKey);
            }
            await this.updateLedgerRow(userId, ledger, match.row.id, patch);
            match.row.emailId = item.emailId!;
            if (patch.bankProfileId) match.row.bankProfileId = patch.bankProfileId;
            if (patch.balanceMoved) match.row.balanceMoved = true;
            recordedKeys.push(...smsReviewKeys(item));
            if (match.kind === 'merge') counts.merged++;
            else counts.attached++;
            noteMove(p, ledger, movesBalance);
            continue;
          }

          if (match.kind === 'duplicate') {
            const previous = await this.notificationsService.findDuplicateReviews(userId, smsReviewKeys(item)).catch(() => []);
            if (previous.length === 0) {
              await this.sendSmsDuplicateReview(userId, item, ledger).catch((err) =>
                this.logger.warn(`Failed to dispatch duplicate alert: ${err.message}`),
              );
            }
            counts.review++;
            continue;
          }

          // The other side of a self transfer the app already added: the email fills it in
          const adopted = await this.transferLinker.adoptMirror(userId, ledger, {
            amount: item.amount,
            timestamp: item.timestamp,
            bankProfileId: item.bankProfileId ?? null,
            smsId: item.smsId ?? null,
            contentId: null,
            referenceId: item.referenceId ?? null,
          });
          if (adopted) {
            claimed.add(adopted);
            await this.updateLedgerRow(userId, ledger, adopted, { emailId: item.emailId });
            recordedKeys.push(...smsReviewKeys(item));
            counts.alreadyRecorded++;
            continue;
          }

          const entity = await this.buildSmsLedgerEntity(userId, ledger, item, {
            status: p.held ? 'needs_review' : undefined,
            preloadedRules,
            idPrefix: ledger === 'transactions' ? 'tx_mail_' : 'income_mail_',
          });
          entity.emailId = item.emailId;
          inserted.push(entity);
          claimed.add(entity.id);
          rows.push({
            id: entity.id,
            amount: item.amount,
            timestamp: item.timestamp,
            smsId: item.smsId ?? null,
            contentId: null,
            party: item.merchant,
            bankProfileId: item.bankProfileId ?? null,
            isDeleted: false,
            emailId: item.emailId,
          });
          if (p.held) counts.needsReview++;
          else counts.added++;
          if (!item.bankProfileId && p.candidates?.length) {
            asks.push({
              ledger,
              id: entity.id,
              type: item.type,
              amount: item.amount,
              merchant: item.merchant,
              timestamp: item.timestamp,
              bankName: p.bankName,
              bankProfileIds: p.candidates,
            });
          }
          // A credit held for review never moves the balance by its amount
          noteMove(p, ledger, !p.held);
        }

        if (inserted.length > 0) {
          await repo.save(inserted);
          await this.transferLinker.linkRows(userId, ledger, inserted.map((e) => e.id));
        }
        if (recordedKeys.length > 0) {
          await this.notificationsService.resolveStaleDuplicateReviews(userId, recordedKeys).catch(() => 0);
        }
      }

      moves.sort((a, b) => a.time - b.time);
      for (const m of moves) await this.applySmsBalance(userId, m.bank, m.time, m.change);

      await this.dataSource.query(
        `UPDATE core.mailbox_connections SET last_synced_at = $3, last_error = NULL, updated_at = $3 WHERE id = $1 AND user_id = $2`,
        [mailbox.id, userId, Date.now()],
      );
      await this.invalidateUserSyncCache(userId);
      if (asks.length > 0) await this.sendEmailAccountPrompt(userId, asks).catch((e) => this.logger.warn(`[email-ingest] prompt: ${e?.message}`));
      for (const [key, n] of rejectedDomains) this.logger.warn(`[email-ingest] rejected ${n} from ${key}`);
      return { success: true, ...counts };
    });
  }

  /**
   * "Which account?": one notification per email check for the rows it saved without an account
   * (the bank has several of the mailbox's accounts and the email didn't say which). One push,
   * however many rows, so a 90-day first read can't send dozens.
   */
  private async sendEmailAccountPrompt(userId: string, asks: EmailAccountAsk[]) {
    const rows = asks.slice(0, EMAIL_PROMPT_MAX_ROWS);
    const first = rows[0];
    const one = rows.length === 1;
    // Shown like a bank's own alert (amount and merchant). The stored copy is encrypted
    // (NotificationsService); the payload carries only row ids, and the app shows each row's
    // details from its own copy.
    await this.notificationsService.sendNotification(userId, {
      title: one ? `Which account? ₹${first.amount}` : `Which account? ${rows.length} payments`,
      body: one
        ? `${first.merchant || (first.type === 'credit' ? 'Money received' : 'A payment')}, from a ${first.bankName} email.`
        : 'From your bank emails. Choose the account for each.',
      type: 'review',
      payload: {
        action: 'choose_account',
        source: 'email',
        rows: rows.map((r) => ({ ledger: r.ledger, id: r.id, bankProfileIds: r.bankProfileIds })),
      },
    });
  }

  /**
   * The user's answer to "Which account?" for one row an email saved without an account: puts it
   * on that account and moves the balance as the email would have (a credit held for review
   * doesn't). A row that already has an account (an SMS filled it in meanwhile) is left alone.
   */
  async assignEmailRowAccount(
    userId: string,
    input: { ledger: 'transactions' | 'income'; id: string; bankProfileId: string; notificationId?: string; resolve?: boolean },
  ) {
    return this.withUserLock(userId, async () => {
      const table = input.ledger === 'transactions' ? 'finance.transactions' : 'finance.income_records';
      const textCol = input.ledger === 'transactions' ? 'enc_merchant' : 'enc_source';
      const [row] = await this.dataSource.query(
        `SELECT id, email_id, bank_profile_id, status, "timestamp", row_version, amount, enc_amount, ${textCol} AS enc_text, enc_note
           FROM ${table} WHERE id = $1 AND user_id = $2 AND is_deleted = false`,
        [input.id, userId],
      );
      if (!row || !row.email_id) throw new BadRequestException('Transaction not found.');
      let already = !!row.bank_profile_id;
      if (!already) {
        const bank = await this.bankProfileRepository.findOne({ where: { id: input.bankProfileId, userId, isDeleted: false } });
        if (!bank) throw new BadRequestException('Bank account not found.');

        let amount = Number(row.amount) || 0;
        if (row.enc_amount) {
          const ver = BigInt(row.row_version ?? 1);
          try {
            amount =
              input.ledger === 'transactions'
                ? (await this.fieldCipherService.decryptTransactionFields(userId, { id: row.id, encAmount: row.enc_amount, encMerchant: row.enc_text, encNote: row.enc_note, rowVersion: ver } as any)).amount
                : (await this.fieldCipherService.decryptIncomeFields(userId, { id: row.id, encAmount: row.enc_amount, encSource: row.enc_text, encNote: row.enc_note, rowVersion: ver } as any)).amount;
          } catch {
            this.refuseUnreadable(`assign ${input.ledger} row`, 1, userId, row.id);
          }
        }

        const changed = await this.updateLedgerRow(userId, input.ledger, row.id, { bankProfileId: bank.id });
        if (!changed) throw new BadRequestException('Transaction not found.');
        // Same rule as when the email first arrived: a credit held for review isn't counted
        if (row.status !== 'needs_review' && amount > 0) {
          await this.applySmsBalance(userId, bank, Number(row.timestamp), { delta: input.ledger === 'transactions' ? -amount : amount });
        }
        await this.transferLinker.linkRows(userId, input.ledger, [row.id]);
        await this.invalidateUserSyncCache(userId);
      }
      if (input.notificationId && input.resolve) {
        await this.notificationsService.resolveNotification(userId, input.notificationId, 'assigned').catch(() => undefined);
      }
      return { success: true, already };
    });
  }

  /** Saves the user's answer for the template of an income row's SMS (no-op when it has none). */
  private async saveTemplateRule(
    m: EntityManager,
    userId: string,
    entity: 'income' | 'transaction',
    rowId: string,
    answer: TemplateAnswer,
  ) {
    const table = entity === 'income' ? 'finance.income_records' : 'finance.transactions';
    const [row] = await m.query(`SELECT template_key FROM ${table} WHERE id = $1 AND user_id = $2`, [rowId, userId]);
    const key = row?.template_key;
    if (!key || !/^tpl_[0-9a-f]{8}$/.test(key)) return;
    await m.query(
      `INSERT INTO finance.sms_template_rules (user_id, template_key, answer, updated_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, template_key) DO UPDATE SET answer = EXCLUDED.answer, updated_at = EXCLUDED.updated_at`,
      [userId, key, answer, Date.now()],
    );
  }

  /** The user's saved answers per SMS template. Unreadable table: no rules (never blocks an SMS). */
  private async loadTemplateRules(userId: string): Promise<Map<string, TemplateAnswer>> {
    try {
      const rows = await this.dataSource.query(
        `SELECT template_key, answer FROM finance.sms_template_rules WHERE user_id = $1`,
        [userId],
      );
      return new Map((rows || []).map((r: any) => [String(r.template_key), r.answer as TemplateAnswer]));
    } catch {
      return new Map();
    }
  }

  /**
   * Moves an account balance for a bank SMS, in one database statement.
   *  - The SMS states the balance: use it, unless a newer SMS has already stated one (bank SMS
   *    can arrive out of order; an older message must not overwrite a newer balance).
   *  - It doesn't: add or subtract the amount, unless a newer stated balance already includes it.
   * Returns the account's balance afterwards.
   */
  private async applySmsBalance(
    userId: string,
    bank: BankProfile,
    smsTime: number,
    change: { absolute?: number; delta?: number },
  ): Promise<number> {
    const now = Date.now();
    // An UPDATE ... RETURNING comes back as [rows, count] from the Postgres driver
    const rowsOf = (res: any): any[] => (Array.isArray(res?.[0]) ? res[0] : Array.isArray(res) ? res : []);
    try {
      const res =
        change.absolute !== undefined
          ? await this.dataSource.query(
              `UPDATE core.bank_profiles
                  SET current_balance = ROUND($3::numeric, 2), balance_as_of = $4, last_sync_timestamp = $5, updated_at = $5
                WHERE id = $1 AND user_id = $2 AND is_deleted = false
                  AND (balance_as_of IS NULL OR balance_as_of <= $4)
              RETURNING current_balance`,
              [bank.id, userId, change.absolute, smsTime, now],
            )
          : await this.dataSource.query(
              `UPDATE core.bank_profiles
                  SET current_balance = ROUND((COALESCE(current_balance, 0) + $3)::numeric, 2), last_sync_timestamp = $5, updated_at = $5
                WHERE id = $1 AND user_id = $2 AND is_deleted = false
                  AND (balance_as_of IS NULL OR balance_as_of < $4)
              RETURNING current_balance`,
              [bank.id, userId, change.delta ?? 0, smsTime, now],
            );
      const rows = rowsOf(res);
      if (rows.length > 0 && rows[0]?.current_balance != null) return Number(rows[0].current_balance);

      // Nothing changed: a newer SMS already set the balance. Report what is stored.
      const current = await this.dataSource.query(
        `SELECT current_balance FROM core.bank_profiles WHERE id = $1 AND user_id = $2`,
        [bank.id, userId],
      );
      const stored = current?.[0]?.current_balance;
      return stored != null ? Number(stored) : Number(bank.currentBalance || 0);
    } catch (err: any) {
      // e.g. the balance_as_of column could not be added: keep the previous behaviour
      this.logger.warn(`Atomic SMS balance update failed, using fallback: ${err?.message || err}`);
      const base = parseFloat(String(bank.currentBalance || 0));
      const next = Math.round((change.absolute !== undefined ? change.absolute : base + (change.delta ?? 0)) * 100) / 100;
      bank.currentBalance = next;
      bank.lastSyncTimestamp = now;
      bank.updatedAt = now;
      await this.bankProfileRepository.save(bank);
      return next;
    }
  }

  /** Debit card last-4s linked to a bank account. */
  private debitCardsOf(bank: BankProfile): string[] {
    return (bank.debitCardSuffixes || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d{4}$/.test(s));
  }

  /**
   * Asks the user once a week per card whether an unrecognised debit card belongs to one of
   * their accounts at the issuing bank.
   */
  private async promptDebitCardLink(
    userId: string,
    cardSuffix: string,
    parsed: Pick<ParsedTransaction, 'amount' | 'merchant' | 'type' | 'bankName'>,
    candidateBanks: BankProfile[],
  ) {
    const key = `debit_card_prompt:${userId}:${cardSuffix}`;
    if (await this.redisService.get(key)) return;
    await this.redisService.set(key, '1', 7 * 24 * 60 * 60);

    const bankName = candidateBanks[0].bankName || parsed.bankName || 'your bank';
    const where = parsed.merchant && !/^(?:spends|credits)$/i.test(parsed.merchant) ? ` at ${parsed.merchant}` : '';
    await this.notificationsService.sendNotification(userId, {
      title: `New ${bankName} debit card spotted`,
      body: `₹${parsed.amount} was spent${where} with card ••${cardSuffix}. Link it to your account so card spends are tracked automatically.`,
      type: 'review',
      payload: {
        action: 'link_debit_card',
        cardSuffix,
        bankName,
        bankProfileIds: candidateBanks.map((b) => b.id),
      },
    });
  }

  /** Replaces the debit cards linked to one account. */
  async setDebitCards(userId: string, bankProfileId: string, cardSuffixes: string[]) {
    const clean = Array.from(new Set((cardSuffixes || []).map((s) => String(s).trim())));
    if (clean.some((s) => !/^\d{4}$/.test(s))) {
      throw new BadRequestException('Enter the last 4 digits of the card.');
    }
    if (clean.length > 4) {
      throw new BadRequestException('An account can have up to 4 debit cards.');
    }

    const banks = await this.bankProfileRepository.find({ where: { userId, isDeleted: false } });
    const bank = banks.find((b) => b.id === bankProfileId);
    if (!bank) {
      throw new BadRequestException('Bank account not found.');
    }
    for (const other of banks) {
      if (other.id === bank.id) continue;
      const clash = clean.find((s) => this.debitCardsOf(other).includes(s));
      if (clash) {
        throw new BadRequestException(`Card ••${clash} is already linked to ${other.bankName} ••${other.accountNumberSuffix}.`);
      }
    }

    bank.debitCardSuffixes = clean.length ? clean.join(',') : null;
    bank.updatedAt = Date.now();
    await this.bankProfileRepository.save(bank);
    await Promise.all(clean.map((s) => this.redisService.del(`debit_card_prompt:${userId}:${s}`)));
    await this.invalidateUserSyncCache(userId);
    return { success: true, bankProfile: bank };
  }

  /**
   * Helper to check if incoming SMS sender header matches any of the bank's configured tags.
   */
  private matchesSmsSender(incomingSender: string, bankSmsSenderId?: string | null): boolean {
    if (!incomingSender) return false;
    if (!bankSmsSenderId) return true;
    const tags = bankSmsSenderId
      .split(/[,;\s]+/)
      .map((t) => t.replace(/[^A-Za-z0-9]/g, '').toUpperCase().trim())
      .filter((t) => t.length >= 3);
    if (tags.length === 0) return true;

    const cleanSender = incomingSender
      .toUpperCase()
      .replace(/^[A-Z]{2}-/i, '')
      .replace(/[^A-Z0-9]/g, '')
      .trim();

    return tags.some(
      (tag) => cleanSender === tag || cleanSender.includes(tag) || tag.includes(cleanSender),
    );
  }

  /**
   * Persistently excludes a transaction from budget calculations without deleting it from bank statements.
   */
  async excludeTransactionFromBudget(userId: string, data: { transactionId: string; budgetId?: string }) {
    if (!data.transactionId) {
      throw new BadRequestException('Transaction ID is required.');
    }
    const existing = await this.budgetExclusionRepository.findOne({
      where: { userId, transactionId: data.transactionId },
    });
    const now = Date.now();
    if (existing) {
      existing.isDeleted = false;
      existing.budgetId = data.budgetId || existing.budgetId;
      existing.updatedAt = now;
      await this.budgetExclusionRepository.save(existing);
      await this.invalidateUserSyncCache(userId);
      return { success: true, exclusion: existing };
    }
    const exclusion = this.budgetExclusionRepository.create({
      id: 'b_excl_' + Math.random().toString(36).substr(2, 9),
      userId,
      transactionId: data.transactionId,
      budgetId: data.budgetId || null,
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
    });
    await this.budgetExclusionRepository.save(exclusion);
    await this.invalidateUserSyncCache(userId);
    return { success: true, exclusion };
  }

  /**
   * Restores a previously excluded transaction back to budget calculations.
   */
  async restoreTransactionToBudget(userId: string, data: { transactionId: string }) {
    if (!data.transactionId) {
      throw new BadRequestException('Transaction ID is required.');
    }
    const existing = await this.budgetExclusionRepository.findOne({
      where: { userId, transactionId: data.transactionId, isDeleted: false },
    });
    if (existing) {
      existing.isDeleted = true;
      existing.updatedAt = Date.now();
      await this.budgetExclusionRepository.save(existing);
    }
    await this.invalidateUserSyncCache(userId);
    return { success: true, restoredId: data.transactionId };
  }

  /**
   * Interactively resolves a potential duplicate transaction flagged during SMS, OCR, or Statement processing.
   */
  async confirmDuplicateTransaction(userId: string, dto: ConfirmDuplicateDto) {
    return this.withUserLock(userId, () => this.confirmDuplicateTransactionLocked(userId, dto));
  }

  private async confirmDuplicateTransactionLocked(userId: string, dto: ConfirmDuplicateDto) {
    this.logger.log(`User ${userId} resolving duplicate notification ${dto.notificationId} with decision: ${dto.decision}`);

    // The server's copy of the review is authoritative; a second tap on an answered review does nothing
    const stored = dto.notificationId
      ? await this.notificationsService.findNotification(userId, dto.notificationId).catch(() => null)
      : null;
    if (stored?.payload?.resolved) {
      return { success: true, decision: stored.payload.decision, message: 'This review was already answered.' };
    }
    const txData: any = { ...(dto.transactionData || {}), ...(stored?.payload?.transactionData || {}) };

    // Reviews raised from an SMS carry its identity. Storing it with the answer means the same SMS
    // is recognised on every later scan and the question is never asked again.
    const smsItem: SmsLedgerItem | null =
      txData.amount && txData.type && (isSmsIdentity(txData.smsId) || txData.contentId)
        ? {
            type: txData.type,
            amount: parseFloat(String(txData.amount)),
            merchant: txData.merchant || '',
            category: txData.category,
            timestamp: Number(txData.timestamp) || Date.now(),
            referenceId: txData.referenceId,
            smsId: isSmsIdentity(txData.smsId) ? txData.smsId : txData.contentId,
            contentId: txData.contentId,
            bankProfileId: txData.bankProfileId ?? null,
          }
        : null;
    const smsLedger = smsItem ? (smsItem.type === 'debit' ? 'transactions' : 'income') : null;
    const smsAlreadyStored = smsItem
      ? (await this.loadSmsLedgerRows(userId, smsLedger!, [smsItem])).rows.some((row) =>
          isSameSms(row, smsItem),
        )
      : false;

    if (dto.decision === 'ignore' && smsItem && !smsAlreadyStored) {
      // Dismissal is remembered as a deleted row with the SMS identity: never shown, never re-asked
      const tombstone = await this.buildSmsLedgerEntity(userId, smsLedger!, smsItem, {
        isDeleted: true,
        idPrefix: smsLedger === 'transactions' ? 'tx_dismissed_' : 'income_dismissed_',
      });
      if (smsLedger === 'transactions') {
        await this.transactionRepository.save(tombstone as Transaction);
      } else {
        await this.incomeRecordRepository.save(tombstone as IncomeRecord);
      }
    }

    if (dto.decision === 'add' && !smsAlreadyStored) {
      if (!txData || !txData.amount || !txData.type) {
        throw new BadRequestException('Transaction details are required to confirm adding this transaction.');
      }

      const amount = parseFloat(String(txData.amount));
      let txTime = txData.timestamp && !isNaN(Number(txData.timestamp)) ? Number(txData.timestamp) : Date.now();
      const uniqueConfirmedSmsId =
        smsItem?.smsId || `user_confirmed_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      const confirmedContentId = smsItem?.contentId ?? null;

      let bank: BankProfile | null = null;
      if (txData.bankProfileId) {
        bank = await this.bankProfileRepository.findOne({
          where: { id: txData.bankProfileId, userId, isDeleted: false },
        });
      }

      if (txData.type === 'debit') {
        // Prevent timestamp collisions: if an existing transaction already occupies this exact millisecond,
        // offset by +1 second (1000 ms) so the confirmed duplicate sits immediately adjacent to the sister transaction.
        // An SMS keeps its exact sent time: that time is part of how a re-scan recognises it.
        let collision = smsItem ? null : await this.transactionRepository.findOne({
          where: { userId, timestamp: txTime, isDeleted: false },
        });
        while (collision) {
          txTime += 1000;
          collision = await this.transactionRepository.findOne({
            where: { userId, timestamp: txTime, isDeleted: false },
          });
        }

        const category = txData.category || (txData.merchant ? await this.classifyCategory(txData.merchant, userId) : 'miscellaneous');
        const txId = 'tx_confirmed_' + Math.random().toString(36).substr(2, 9);
        const enc = await this.fieldCipherService.encryptTransactionFields(
          userId,
          txId,
          { amount, merchant: txData.merchant || 'Merchant' },
        );
        const newTx = this.transactionRepository.create({
          id: txId,
          userId,
          amount: null as any,
          category,
          merchant: null as any,
          encAmount: enc.encAmount,
          encMerchant: enc.encMerchant,
          merchantIdx: enc.merchantIdx,
          rowVersion: enc.rowVersion,
          timestamp: txTime,
          bankProfileId: bank ? bank.id : null,
          smsId: uniqueConfirmedSmsId,
          contentId: confirmedContentId,
          detectedFrom: storedSource(txData.detectedFrom),
          isAnomaly: amount > 5000,
          status: 'cleared',
          updatedAt: Date.now(),
          isDeleted: false,
        });
        await this.transactionRepository.save(newTx);

        const shouldAdjustBalance = dto.adjustBalance !== undefined
          ? dto.adjustBalance
          : (txData.source !== 'upload');

        if (bank && shouldAdjustBalance) {
          bank.currentBalance = Math.round((parseFloat(String(bank.currentBalance || 0)) - amount) * 100) / 100;
          bank.lastSyncTimestamp = Date.now();
          bank.updatedAt = Date.now();
          await this.bankProfileRepository.save(bank);
        }
      } else {
        let incTime = txTime;
        let collision = smsItem ? null : await this.incomeRecordRepository.findOne({
          where: { userId, timestamp: incTime, isDeleted: false },
        });
        while (collision) {
          incTime += 1000;
          collision = await this.incomeRecordRepository.findOne({
            where: { userId, timestamp: incTime, isDeleted: false },
          });
        }

        const incId = 'income_confirmed_' + Math.random().toString(36).substr(2, 9);
        const enc = await this.fieldCipherService.encryptIncomeFields(
          userId,
          incId,
          { amount, source: txData.merchant || 'Direct Credit' },
        );
        const newInc = this.incomeRecordRepository.create({
          id: incId,
          userId,
          amount: null as any,
          source: null as any,
          encAmount: enc.encAmount,
          encSource: enc.encSource,
          sourceIdx: enc.sourceIdx,
          rowVersion: enc.rowVersion,
          category: txData.category ? txData.category.toLowerCase() : 'money_received',
          timestamp: incTime,
          bankProfileId: bank ? bank.id : null,
          smsId: uniqueConfirmedSmsId,
          contentId: confirmedContentId,
          detectedFrom: storedSource(txData.detectedFrom),
          updatedAt: Date.now(),
          isDeleted: false,
        });
        await this.incomeRecordRepository.save(newInc);

        const shouldAdjustBalance = dto.adjustBalance !== undefined
          ? dto.adjustBalance
          : (txData.source !== 'upload');

        if (bank && shouldAdjustBalance) {
          bank.currentBalance = Math.round((parseFloat(String(bank.currentBalance || 0)) + amount) * 100) / 100;
          bank.lastSyncTimestamp = Date.now();
          bank.updatedAt = Date.now();
          await this.bankProfileRepository.save(bank);
        }
      }

      await this.invalidateUserSyncCache(userId);
    }

    if (dto.notificationId) {
      await this.notificationsService.resolveNotification(userId, dto.notificationId, dto.decision).catch(() => {});
    }

    return {
      success: true,
      decision: dto.decision,
      message: dto.decision === 'add' ? 'Transaction added successfully!' : 'Duplicate dismissed.',
    };
  }

  /**
   * Nightly: forget "already applied" markers older than 45 days. They only exist so a retried
   * save isn't applied twice; a phone replaying an edit that old is harmless (the row already
   * exists and the edit is older than what is stored). Deleted in small batches.
   */
  @Cron('10 3 * * *')
  async purgeOldAppliedOps() {
    try {
      for (let i = 0; i < 50; i++) {
        const res = await this.dataSource.query(
          `DELETE FROM finance.applied_ops WHERE idem_key IN (
             SELECT idem_key FROM finance.applied_ops WHERE applied_at < now() - interval '45 days' LIMIT 5000
           )`,
        );
        const removed = Array.isArray(res) && typeof res[1] === 'number' ? res[1] : 0;
        if (removed < 5000) break;
      }
    } catch (err: any) {
      this.logger.warn(`[AppliedOpsPurge] failed: ${err?.message || err}`);
    }
  }

  /**
   * One at a time per user, together with SMS ingest and the other balance writers, so two
   * writes arriving at the same moment can't overwrite each other's balance change.
   */
  async applyOutbox(userId: string, ops: any[]) {
    if (!Array.isArray(ops) || ops.length > 100) throw new BadRequestException();
    return this.withUserLock(userId, () => this.applyOutboxLocked(userId, ops));
  }

  private async applyOutboxLocked(userId: string, ops: any[]) {
    const results: OpResult[] = [];
    let stopped = false;
    let touched = false;

    for (const op of ops) {
      const idemKey = typeof op?.idemKey === 'string' ? op.idemKey : '';
      if (stopped) {
        results.push({ idemKey, status: 'retry' });
        continue; // preserve order
      }
      try {
        const r = await this.dataSource.transaction((m) => this.applyOne(m, userId, op));
        if (r.status === 'applied') touched = true;
        results.push(r);
      } catch (e: any) {
        if (e instanceof RejectOp) {
          results.push({ idemKey, status: 'rejected', reason: e.message });
        } else {
          this.logger.error(`outbox op failed: ${e?.message || e}`, e?.stack);
          results.push({ idemKey, status: 'retry' });
          stopped = true;
        }
      }
    }
    if (touched) {
      await this.linkAppliedOps(userId, ops, results);
      await this.invalidateUserSyncCache(userId).catch(() => undefined); // after commit, never inside
    }
    return { results };
  }

  /** Adds `delta` to an account's balance inside the outbox transaction. */
  private async adjustBankBalance(m: Queryable, userId: string, bankProfileId: string, delta: number) {
    return adjustBankBalanceIn(m, userId, bankProfileId, delta);
  }

  /**
   * Amount and text (merchant or source) of an existing outbox row, read from its encrypted
   * copy, or from the legacy plaintext columns for a row that was never encrypted. Refuses
   * (503) when neither can be read, so nothing is ever re-saved as ₹0.
   */
  private async outboxRowFields(
    userId: string,
    entity: string,
    entityId: string,
    row: any,
    rowVersion: bigint,
  ): Promise<{ amount: number; text: string | null }> {
    if (!row.enc_amount) {
      if (row.amount == null || isNaN(Number(row.amount))) return this.refuseUnreadable('outbox row (no amount)', 1, userId, entityId);
      return { amount: Number(row.amount), text: row.text_field ?? null };
    }
    try {
      if (entity === 'transaction') {
        const dec = await this.fieldCipherService.decryptTransactionFields(userId, {
          id: entityId,
          encAmount: row.enc_amount,
          encMerchant: row.enc_text,
          rowVersion,
        } as any);
        return { amount: Number(dec.amount), text: dec.merchant };
      }
      const dec = await this.fieldCipherService.decryptIncomeFields(userId, {
        id: entityId,
        encAmount: row.enc_amount,
        encSource: row.enc_text,
        rowVersion,
      } as any);
      return { amount: Number(dec.amount), text: dec.source };
    } catch {
      return this.refuseUnreadable('outbox row', 1, userId, entityId);
    }
  }

  /** Plain amount of an existing outbox row (stored encrypted-only for manual entries). */
  private async outboxRowAmount(
    userId: string,
    entity: string,
    entityId: string,
    row: any,
    rowVersion: bigint,
  ): Promise<number> {
    if (row.amount != null && !isNaN(Number(row.amount))) return Math.abs(Number(row.amount));
    if (!row.enc_amount) return 0;
    try {
      if (entity === 'transaction') {
        const dec = await this.fieldCipherService.decryptTransactionFields(userId, {
          id: entityId,
          encAmount: row.enc_amount,
          encMerchant: row.enc_text,
          rowVersion,
        } as any);
        return Math.abs(Number(dec.amount) || 0);
      }
      const dec = await this.fieldCipherService.decryptIncomeFields(userId, {
        id: entityId,
        encAmount: row.enc_amount,
        encSource: row.enc_text,
        rowVersion,
      } as any);
      return Math.abs(Number(dec.amount) || 0);
    } catch {
      // Returning 0 here would leave the old amount on the account balance forever
      return this.refuseUnreadable('outbox balance update', 1, userId, entityId);
    }
  }

  /**
   * Changes plain columns (category, deleted flag, transfer group) on a transaction or income
   * row the way the database requires: every update raises row_version by exactly 1 (trigger
   * finance.enforce_row_version_rules), and row_version is bound into each encrypted field, so
   * the row is decrypted and re-encrypted under the next version in the same UPDATE. Locked
   * while it changes, and written only if nobody changed it meanwhile. Returns false when the
   * row doesn't exist (or isn't this user's); refuses (503) when it can't be read.
   */
  async updateLedgerRow(
    userId: string,
    ledger: 'transactions' | 'income',
    id: string,
    changes: LedgerRowChanges,
  ): Promise<boolean> {
    return this.dataSource.transaction((m) => this.updateLedgerRowWith(m, userId, ledger, id, changes));
  }

  /** updateLedgerRow inside the caller's transaction (the self transfer linker locks both sides first). */
  async updateLedgerRowWith(
    m: Queryable,
    userId: string,
    ledger: 'transactions' | 'income',
    id: string,
    changes: LedgerRowChanges,
  ): Promise<boolean> {
    return updateLedgerRowIn(m, this.fieldCipherService, userId, ledger, id, changes, () =>
      this.refuseUnreadable(`update ${ledger} row`, 1, userId, id),
    );
  }

  /**
   * Stops a request that would act on a row it could not read: raises an alert and answers
   * 503, so the phone keeps the change in its outbox and retries, instead of the server
   * guessing 0 (a wrong balance, a row re-saved as ₹0, or a duplicate).
   */
  private refuseUnreadable(where: string, rows: number, userId: string, rowId?: string): never {
    this.dataHealth?.record(
      'decrypt_failure',
      `${where}: ${rows} row(s) could not be read${rowId ? ` (${rowId})` : ''}; request refused`,
      userId,
    );
    throw new ServiceUnavailableException('Some of your data cannot be read right now. Please try again in a minute.');
  }

  private async applyOne(m: EntityManager, userId: string, op: any): Promise<OpResult> {
    if (typeof op?.idemKey !== 'string' || op.idemKey.length < 8 || op.idemKey.length > 64) {
      throw new RejectOp('bad_key');
    }
    const spec = ENTITIES[op.entity as keyof typeof ENTITIES];
    if (!spec) throw new RejectOp('bad_entity');
    if (op.op !== 'upsert' && op.op !== 'delete') throw new RejectOp('bad_op');
    if (typeof op.entityId !== 'string' || op.entityId.length < 1 || op.entityId.length > 80) {
      throw new RejectOp('bad_id');
    }

    // 1. Idempotency. A concurrent duplicate blocks on the PK until the first commits, then hits DO NOTHING.
    const fresh = await m.query(
      `INSERT INTO finance.applied_ops (idem_key, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1`,
      [op.idemKey, userId],
    );
    if (!fresh.length) return { idemKey: op.idemKey, status: 'duplicate' };

    const textCol = op.entity === 'transaction' ? 'enc_merchant' : 'enc_source';
    const idxCol = op.entity === 'transaction' ? 'merchant_idx' : 'source_idx';

    // 2. Lock the row so two devices editing it are serialized, then check ownership.
    const [row] = await m.query(
      `SELECT user_id, updated_at, row_version, amount, ${spec.textField} as text_field, enc_amount, ${textCol} as enc_text, bank_profile_id, is_deleted, status, timestamp,
              category, transfer_group_id, transfer_origin, sms_id, content_id, notif_id, email_id, balance_moved
         FROM ${spec.table} WHERE id=$1 FOR UPDATE`,
      [op.entityId],
    );
    if (row && row.user_id !== userId) throw new RejectOp('forbidden');
    // False only for a notification's row whose amount never reached the account's balance
    const inBalance =
      !!row &&
      isBalanceMoved({
        id: op.entityId,
        amount: null,
        timestamp: 0,
        isDeleted: false,
        bankProfileId: row.bank_profile_id,
        smsId: row.sms_id,
        contentId: row.content_id,
        notifId: row.notif_id,
        emailId: row.email_id,
        balanceMoved: row.balance_moved,
      });

    // An edit for a row the 30-day purge already erased (e.g. from a phone that was offline
    // for weeks) is dropped: "applied" so the phone clears it, the next pull removes the local copy.
    if (!row && (await isErasedRow(m, spec.table, op.entityId))) {
      return { idemKey: op.idemKey, status: 'applied' };
    }

    // 3. Clamp only the upper bound. Offline edits are legitimately old.
    const now = Date.now();
    const claimed = Number(op.payload?.updatedAt);
    const updatedAt = Number.isFinite(claimed) && claimed > 0 ? Math.min(Math.floor(claimed), now + 30_000) : now;

    // 4. Last-write-wins. A stale op is a no-op, but still "applied" so the client drops it.
    if (row && Number(row.updated_at ?? 0) > updatedAt) return { idemKey: op.idemKey, status: 'applied' };

    if (op.op === 'delete') {
      if (row) {
        // Read these before the tombstone write below.
        const wasDeleted = !!row.is_deleted;
        const rowBankProfileId: string | null = row.bank_profile_id ?? null;
        const expectedRowVersion = BigInt(row.row_version ?? 1);
        const nextRowVersion = expectedRowVersion + 1n;
        let encAmount: Buffer;
        let encText: Buffer | null = null;
        let textIdx: Buffer | null = null;

        // The deletion marker keeps the row's real amount and text, read from its encrypted
        // copy (the plaintext columns are empty: re-encrypting them would save ₹0 and a blank
        // name over the deleted row). Unreadable: the delete is refused and retried.
        const kept = await this.outboxRowFields(userId, op.entity, op.entityId, row, expectedRowVersion);
        if (op.entity === 'transaction') {
          const enc = await this.fieldCipherService.encryptTransactionFields(
            userId,
            op.entityId,
            { amount: kept.amount, merchant: kept.text },
            expectedRowVersion,
          );
          encAmount = enc.encAmount;
          encText = enc.encMerchant;
          textIdx = enc.merchantIdx;
        } else {
          const enc = await this.fieldCipherService.encryptIncomeFields(
            userId,
            op.entityId,
            { amount: kept.amount, source: kept.text },
            expectedRowVersion,
          );
          encAmount = enc.encAmount;
          encText = enc.encSource;
          textIdx = enc.sourceIdx;
        }

        const res = await m.query(
          `UPDATE ${spec.table}
           SET is_deleted=true, updated_at=$3, row_version=$4, enc_amount=$5, ${textCol}=$6, ${idxCol}=$7
           WHERE id=$1 AND user_id=$2 AND row_version=$8 RETURNING 1`,
          [op.entityId, userId, updatedAt, nextRowVersion.toString(), encAmount, encText, textIdx, expectedRowVersion.toString()],
        );
        if (Array.isArray(res) && res.length === 0) throw new Error('delete_concurrency_race');

        // Same balance effect as deleteTransactionEntry: a removed spend goes back to the
        // account, a removed income comes off it. Skipped if the row was already deleted, and
        // for an amount never counted in the balance: a credit still under review, or a
        // notification's row still waiting for its SMS. Also skipped when the person chose to keep
        // the balance as it is ("Change balance" off when deleting).
        const neverCounted = !inBalance || (op.entity === 'income' && row.status === 'needs_review');
        const keepBalance = op.payload?.keepBalance === true;
        if (!wasDeleted && rowBankProfileId && !neverCounted && !keepBalance) {
          const amount = await this.outboxRowAmount(userId, op.entity, op.entityId, row, expectedRowVersion);
          if (amount) {
            await this.adjustBankBalance(m, userId, rowBankProfileId, op.entity === 'transaction' ? amount : -amount);
          }
        }
        // A payment tagged into a goal leaves the goal with it (docs/plans/payment-to-goal.md)
        if (!wasDeleted) await this.unlinkGoalPayment(m, userId, op.entityId);
        // One side of a self transfer: "Delete both sides" / "Only this side" (a side the app
        // added always goes with it)
        const scope = op.payload?.transferScope;
        const deleteScope = scope === 'both' || scope === 'this' ? scope : undefined;
        if (!wasDeleted && row.transfer_group_id && (deleteScope || transferLinkerEnabled())) {
          const leg = { amount: kept.amount, timestamp: Number(row.timestamp), bankProfileId: rowBankProfileId, category: row.category ?? null };
          await this.transferLinker.keepOtherSideTrue(
            m,
            userId,
            op.entity === 'transaction' ? 'transactions' : 'income',
            op.entityId,
            { ...leg, isDeleted: false, transferGroupId: row.transfer_group_id, transferOrigin: row.transfer_origin ?? null },
            { ...leg, isDeleted: true },
            deleteScope ?? 'this',
          );
        }
        // "Not money in" / "not money out" for every SMS like this one
        if (op.payload?.rememberTemplate === true) {
          await this.saveTemplateRule(m, userId, op.entity, op.entityId, op.entity === 'income' ? 'not_money_in' : 'not_money_out');
        }
      }
      return { idemKey: op.idemKey, status: 'applied' }; // unknown id: nothing to tombstone
    }

    const isInsert = !row;
    if (isInsert && !op.entityId.startsWith(spec.prefix)) throw new RejectOp('bad_id_prefix'); // can't claim SMS-style IDs
    const f = this.validateOutboxPayload(spec, op.payload, isInsert, now);

    if (f.bankProfileId) {
      const ok = await m.query(
        `SELECT 1 FROM core.bank_profiles WHERE id=$1 AND user_id=$2`,
        [f.bankProfileId, userId],
      );
      if (!ok.length) throw new RejectOp('bad_bank_profile');
    }

    // Single-write encrypted-only mode: plaintext fields are NOT stored in the database
    const dbPayload = { ...f };
    delete dbPayload.amount;
    delete dbPayload[spec.textField];

    const cols = Object.keys(dbPayload); // keys come from the whitelist, never from the client
    const dbCols = cols.map((c) => (spec.cols as any)[c]);
    const vals = cols.map((c) => dbPayload[c]);

    if (isInsert) {
      let encAmount: Buffer;
      let encText: Buffer | null = null;
      let textIdx: Buffer | null = null;

      if (op.entity === 'transaction') {
        const enc = await this.fieldCipherService.encryptTransactionFields(
          userId,
          op.entityId,
          { amount: f.amount, merchant: f.merchant },
          undefined, // row_version = 1
        );
        encAmount = enc.encAmount;
        encText = enc.encMerchant;
        textIdx = enc.merchantIdx;
      } else {
        const enc = await this.fieldCipherService.encryptIncomeFields(
          userId,
          op.entityId,
          { amount: f.amount, source: f.source },
          undefined, // row_version = 1
        );
        encAmount = enc.encAmount;
        encText = enc.encSource;
        textIdx = enc.sourceIdx;
      }

      const ph = vals.map((_, i) => `$${i + 7}`).join(',');
      const ins = await m.query(
        `INSERT INTO ${spec.table} (
           id, user_id, updated_at, row_version, enc_amount, ${textCol}, ${idxCol},
           ${dbCols.join(',')}, is_deleted${op.entity === 'transaction' ? ', sms_id' : ''}
         )
         VALUES ($1,$2,$3,1,$4,$5,$6,${ph}, false${op.entity === 'transaction' ? `, 'manual_entry'` : ''})
         ON CONFLICT (id) DO NOTHING RETURNING 1`,
        [op.entityId, userId, updatedAt, encAmount, encText, textIdx, ...vals],
      );
      if (!ins.length) throw new Error('insert_race'); // another writer took the id: retry, next pass rejects as forbidden

      // Manual entries move the account balance, same as the /sync/manual-transaction path.
      if (f.bankProfileId) {
        const amount = Math.abs(Number(f.amount) || 0);
        await this.adjustBankBalance(m, userId, f.bankProfileId, op.entity === 'transaction' ? -amount : amount);
      }
    } else {
      const expectedRowVersion = BigInt(row.row_version ?? 1);
      // What this row currently takes off (or adds to) its account, read before it changes
      const oldAmount = row.is_deleted
        ? 0
        : await this.outboxRowAmount(userId, op.entity, op.entityId, row, expectedRowVersion);
      const oldBankId: string | null = row.bank_profile_id ?? null;
      const newBankId: string | null = 'bankProfileId' in f ? f.bankProfileId ?? null : oldBankId;
      // Given an account by this edit: the balance moves below, so its SMS must not move it again
      const marksMoved = !!newBankId && newBankId !== oldBankId;
      let targetAmount = f.amount;
      let targetText = f[spec.textField];

      if ((targetAmount == null || targetText == null) && row.enc_amount) {
        // An edit that doesn't send the amount keeps the stored one. If it can't be read, the
        // edit is refused: falling through would re-save the row as ₹0.
        if (op.entity === 'transaction') {
          try {
            const dec = await this.fieldCipherService.decryptTransactionFields(userId, {
              id: op.entityId,
              encAmount: row.enc_amount,
              encMerchant: row.enc_text,
              rowVersion: expectedRowVersion,
            } as any);
            if (targetAmount == null) targetAmount = dec.amount;
            if (targetText == null) targetText = dec.merchant;
          } catch {
            this.refuseUnreadable('outbox edit', 1, userId, op.entityId);
          }
        } else {
          try {
            const dec = await this.fieldCipherService.decryptIncomeFields(userId, {
              id: op.entityId,
              encAmount: row.enc_amount,
              encSource: row.enc_text,
              rowVersion: expectedRowVersion,
            } as any);
            if (targetAmount == null) targetAmount = dec.amount;
            if (targetText == null) targetText = dec.source;
          } catch {
            this.refuseUnreadable('outbox edit', 1, userId, op.entityId);
          }
        }
      }

      // No amount sent and none stored to keep: refuse rather than save the row as ₹0
      if (targetAmount == null) {
        if (row.amount == null || isNaN(Number(row.amount))) this.refuseUnreadable('outbox edit (no amount)', 1, userId, op.entityId);
        targetAmount = Number(row.amount);
      }
      if (targetText == null) targetText = row.text_field ?? '';

      let encAmount: Buffer;
      let encText: Buffer | null = null;
      let textIdx: Buffer | null = null;
      let nextRowVersion: bigint;

      if (op.entity === 'transaction') {
        const enc = await this.fieldCipherService.encryptTransactionFields(
          userId,
          op.entityId,
          { amount: targetAmount, merchant: targetText },
          expectedRowVersion,
        );
        encAmount = enc.encAmount;
        encText = enc.encMerchant;
        textIdx = enc.merchantIdx;
        nextRowVersion = enc.rowVersion;
      } else {
        const enc = await this.fieldCipherService.encryptIncomeFields(
          userId,
          op.entityId,
          { amount: targetAmount, source: targetText },
          expectedRowVersion,
        );
        encAmount = enc.encAmount;
        encText = enc.encSource;
        textIdx = enc.sourceIdx;
        nextRowVersion = enc.rowVersion;
      }

      const set = dbCols.map((c, i) => `${c}=$${i + 8}`).join(',');
      const expectedVerParam = vals.length + 8;
      const upd = await m.query(
        `UPDATE ${spec.table}
         SET ${set ? set + ',' : ''} updated_at=$3, row_version=$4, enc_amount=$5, ${textCol}=$6, ${idxCol}=$7, is_deleted=false${marksMoved ? ', balance_moved=true' : ''}
         WHERE id=$1 AND user_id=$2 AND row_version=$${expectedVerParam} RETURNING 1`,
        [op.entityId, userId, updatedAt, nextRowVersion.toString(), encAmount, encText, textIdx, ...vals, expectedRowVersion.toString()],
      );
      if (Array.isArray(upd) && upd.length === 0) throw new Error('update_concurrency_race');

      // An edit that changes the amount or the account moves the balance by the difference
      // (a spend takes money off the account, an income adds it). A row that was deleted had
      // its effect removed already, so only the new amount applies. An amount never counted in
      // the old account isn't given back to it, and stays uncounted while the account is the same.
      const sign = op.entity === 'transaction' ? -1 : 1;
      const cents = (n: number) => Math.round(n * 100) / 100;
      const newAmount = Math.abs(Number(targetAmount) || 0);
      if (oldBankId === newBankId) {
        if (newBankId && inBalance) await this.adjustBankBalance(m, userId, newBankId, cents(sign * (newAmount - oldAmount)));
      } else {
        if (oldBankId && inBalance) await this.adjustBankBalance(m, userId, oldBankId, cents(-sign * oldAmount));
        if (newBankId) await this.adjustBankBalance(m, userId, newBankId, cents(sign * newAmount));
      }

      // "Yes, money in" for a credit held back for review: its amount was never added to the
      // balance. Add it now, unless the bank stated a balance at or after that SMS (that
      // balance already includes it).
      if (op.entity === 'income' && row.status === 'needs_review' && f.status === 'cleared' && newBankId && newAmount) {
        await m.query(
          `UPDATE core.bank_profiles
              SET current_balance = ROUND((COALESCE(current_balance, 0) + $3)::numeric, 2),
                  last_sync_timestamp = $5, updated_at = $5
            WHERE id = $1 AND user_id = $2 AND is_deleted = false
              AND (balance_as_of IS NULL OR balance_as_of < $4)`,
          [newBankId, userId, cents(newAmount), Math.min(Number(row.timestamp) || 0, Date.now() + 5 * 60 * 1000), Date.now()],
        );
      }
      // One side of a self transfer changed: the other side follows or leaves the transfer.
      // Skipped when the phone sets the transfer group itself (older app versions pair rows).
      if (row.transfer_group_id && !row.is_deleted && !('transferGroupId' in f) && transferLinkerEnabled()) {
        await this.transferLinker.keepOtherSideTrue(
          m,
          userId,
          op.entity === 'transaction' ? 'transactions' : 'income',
          op.entityId,
          {
            amount: oldAmount,
            timestamp: Number(row.timestamp),
            bankProfileId: oldBankId,
            category: row.category ?? null,
            isDeleted: false,
            transferGroupId: row.transfer_group_id,
            transferOrigin: row.transfer_origin ?? null,
          },
          {
            amount: newAmount,
            timestamp: f.timestamp != null ? Number(f.timestamp) : Number(row.timestamp),
            bankProfileId: newBankId,
            category: f.category ?? row.category ?? null,
            isDeleted: false,
          },
        );
      }
      // "Money in" / "money out" for every SMS like this one: never asked about again
      if (f.status === 'cleared' && op.payload?.rememberTemplate === true) {
        await this.saveTemplateRule(m, userId, op.entity, op.entityId, op.entity === 'income' ? 'money_in' : 'money_out');
      }
    }
    // Tagged into a goal on the phone: the link travels with the payment, so it can't arrive
    // before it (docs/plans/payment-to-goal.md). A link the goal can't take (gone, not enough
    // saved) is dropped; the payment still saves.
    if (op.payload && typeof op.payload === 'object' && 'goalLink' in op.payload) {
      const g = op.payload.goalLink && typeof op.payload.goalLink === 'object' ? op.payload.goalLink : {};
      const input = parseGoalLink({ ...g, txnId: op.entityId, kind: op.entity, goalId: g.goalId ?? null });
      if (typeof input === 'string') {
        this.logger.warn(`[outbox] goal link skipped: ${input}`);
      } else {
        try {
          await this.applyGoalLinkIn(m, userId, input);
        } catch (e: any) {
          if (!(e instanceof BadRequestException)) throw e;
          this.logger.warn(`[outbox] goal link skipped: ${e.message}`);
        }
      }
    }
    return { idemKey: op.idemKey, status: 'applied' };
  }

  private validateOutboxPayload(
    spec: (typeof ENTITIES)[keyof typeof ENTITIES],
    p: any,
    isInsert: boolean,
    now: number,
  ) {
    if (!p || typeof p !== 'object') throw new RejectOp('bad_payload');
    const out: Record<string, any> = {};
    const str = (k: string, max: number, required: boolean) => {
      const v = p[k];
      if (v == null || v === '') {
        if (required) throw new RejectOp(`missing_${k}`);
        return;
      }
      if (typeof v !== 'string' || v.length > max) throw new RejectOp(`bad_${k}`);
      out[k] = v.trim();
    };

    if (p.amount != null || isInsert) {
      const a = p.amount;
      if (
        typeof a !== 'number' ||
        !Number.isFinite(a) ||
        Math.abs(a) > 1e9 ||
        Math.abs(a * 100 - Math.round(a * 100)) > 1e-6
      ) {
        throw new RejectOp('bad_amount');
      }
      out.amount = a;
    }
    if (p.timestamp != null || isInsert) {
      const t = Number(p.timestamp);
      if (!Number.isInteger(t) || t < 946_684_800_000 || t > now + 86_400_000) {
        throw new RejectOp('bad_timestamp');
      }
      out.timestamp = t;
    }
    str('category', 40, isInsert);
    str(spec.textField, 120, isInsert);
    // Where an entry came from is decided once, when it is added
    const detectedFrom = isInsert ? pickSource(p.detectedFrom, ENTRY_SOURCES) : null;
    if (detectedFrom) out.detectedFrom = detectedFrom;
    if (spec.table === 'finance.transactions' && p.status != null) {
      if (!['cleared', 'pending', 'needs_review_counted'].includes(p.status)) throw new RejectOp('bad_status');
      out.status = p.status;
    }
    // Income: the app answers a review ("yes, money in" → cleared), or flags an older row the
    // new parser doubts (needs_review_counted: its amount is already in the balance). Only the
    // server holds a new credit back (needs_review), since only it knows the balance wasn't moved.
    if (spec.table === 'finance.income_records' && p.status != null) {
      if (p.status !== 'cleared' && p.status !== 'needs_review_counted') throw new RejectOp('bad_status');
      out.status = p.status;
    }
    if (p.templateKey != null) {
      if (typeof p.templateKey !== 'string' || !/^tpl_[0-9a-f]{8}$/.test(p.templateKey)) throw new RejectOp('bad_template');
      out.templateKey = p.templateKey;
    }
    if ('bankProfileId' in p) {
      if (
        p.bankProfileId !== null &&
        (typeof p.bankProfileId !== 'string' || p.bankProfileId.length > 80)
      ) {
        throw new RejectOp('bad_bank_profile');
      }
      out.bankProfileId = p.bankProfileId;
    }
    // The person or merchant the user linked this row to; null unlinks it
    if ('counterpartyId' in p) {
      if (
        p.counterpartyId !== null &&
        (typeof p.counterpartyId !== 'string' || !COUNTERPARTY_ID_PATTERN.test(p.counterpartyId))
      ) {
        throw new RejectOp('bad_counterparty');
      }
      out.counterpartyId = p.counterpartyId;
    }
    // Self transfer: both sides carry the same id; null unlinks this side
    if ('transferGroupId' in p) {
      if (
        p.transferGroupId !== null &&
        (typeof p.transferGroupId !== 'string' || !TRANSFER_GROUP_ID_PATTERN.test(p.transferGroupId))
      ) {
        throw new RejectOp('bad_transfer_group');
      }
      out.transferGroupId = p.transferGroupId;
    }
    return out;
  }
}

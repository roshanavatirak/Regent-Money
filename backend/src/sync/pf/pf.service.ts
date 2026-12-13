import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { FieldCipherService } from '../../crypto/field-cipher.service';
import { extractQueryRows } from '../../common/query-rows';
import { SyncService } from '../sync.service';
import { SavePfAccountDto, SavePfEntryDto } from './pf.dto';
import { AiService } from '../../ai/ai.service';
import { AiStatusService } from '../../ai/ai-status.service';
import { DataHealthService } from '../../health/data-health.service';
import { type PassbookRead, passbookFromAi, passbookReadable, passbookTextForAi, yearAddsUp } from './pf-passbook.parser';
import { type SalarySlipRead, slipChecks, slipFromAi, slipTextForAi } from './pf-salary-slip.parser';
import {
  PF_ACCOUNT_TYPE,
  PF_BANK_NAME,
  dueMonthOf,
  isEmptyEntry,
  normaliseAmounts,
  pfAccountId,
  pfTotals,
  splitTotal,
  type PfAmounts,
  type PfKind,
  type PfTotals,
} from './pf.util';

const SETTINGS_TABLE = 'wealth.pf_details';
const SETTINGS_COLUMN = 'enc_settings';
const ENTRY_TABLE = 'wealth.pf_entries';
const ENTRY_COLUMN = 'enc_data';

interface PfSettings {
  employer: string | null;
  age: number | null;
  /** The savings balance EPFO last reported by SMS, and when that SMS arrived. */
  epfoBalance?: number | null;
  epfoBalanceAt?: number | null;
}

export interface PfEntryView extends PfAmounts {
  id: string;
  kind: PfKind;
  dueMonth: string | null;
  postedAt: number;
  source: string;
}

export interface PfAccountView {
  account: null | {
    id: string;
    uanLast4: string | null;
    employer: string | null;
    age: number | null;
    createdAt: number;
    /** What EPFO's own SMS last said the savings are; null until one is read. */
    epfo: { balance: number; at: number } | null;
    totals: PfTotals;
    /** Newest first. */
    entries: PfEntryView[];
  };
}

/**
 * The PF account (docs/plans/pf-account.md, Phase 1: added and kept up by hand).
 * Its balance on core.bank_profiles is always the savings total worked out here from the
 * entries, so net worth shows it; pension is kept apart and never counted in the balance.
 */
@Injectable()
export class PfService {
  private readonly logger = new Logger(PfService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cipher: FieldCipherService,
    private readonly sync: SyncService,
    @Optional() private readonly ai?: AiService,
    @Optional() private readonly aiStatus?: AiStatusService,
    @Optional() private readonly dataHealth?: DataHealthService,
  ) {}

  /**
   * EPFO messages the phone couldn't read: counted (no text, no amounts) so a change in EPFO's
   * wording shows up in data health instead of months silently not filling.
   */
  noteUnreadable(userId: string, count: number) {
    const n = Math.min(Math.max(Math.floor(Number(count) || 0), 0), 100);
    if (n > 0) this.dataHealth?.record('epfo_unreadable', `${n} EPFO message${n === 1 ? '' : 's'} could not be read`, userId);
  }

  /**
   * The passbook as read by the fixed rules, or, when they can't read every row (a new EPFO
   * layout, a row type not seen yet), by the AI fallback: only the rows go, without the header
   * or long numbers, and its reading is kept only if every year adds up to the passbook's own
   * closing balance. Uses the user's daily scan allowance. When neither works, the rules'
   * reading is returned and importPassbook refuses it.
   */
  async readPassbook(userId: string, lines: string[], byRules: PassbookRead, fileKey?: string): Promise<PassbookRead> {
    if (passbookReadable(byRules) || !this.ai) return { ...byRules, readBy: 'rules' };
    // Not a passbook at all: nothing for the AI to do
    if (byRules.years.length === 0) return byRules;
    // Preview then import send the same file: the AI reads it once
    const key = fileKey ? `${userId}:${fileKey}` : null;
    const seen = key ? this.aiReads.get(key) : undefined;
    if (seen && seen.until > Date.now()) return seen.read;
    try {
      this.aiStatus?.assertAvailable('statement');
      await this.sync.assertScanQuota(userId);
    } catch {
      return byRules;
    }
    const raw = await this.ai.parsePassbookText(passbookTextForAi(lines));
    void this.aiStatus?.recordUse('statement');
    const read = raw ? passbookFromAi(raw, byRules) : null;
    if (!read) this.logger.warn('PF passbook: AI fallback reading did not add up; refused');
    else if (key) {
      for (const [k, v] of this.aiReads) if (v.until <= Date.now()) this.aiReads.delete(k);
      this.aiReads.set(key, { read, until: Date.now() + 10 * 60_000 });
    }
    return read ?? byRules;
  }

  /**
   * A salary slip: the labels' reading when it checks out, else the AI fallback (a PDF's text
   * without the lines that identify the person, or a photo), kept only if it checks out.
   * Uses the user's daily scan allowance. Throws when nothing usable was found.
   */
  async readSalarySlip(
    userId: string,
    input: { lines: string[]; byRules: SalarySlipRead } | { imageBase64: string; mimeType: string },
  ): Promise<SalarySlipRead> {
    const byRules = 'lines' in input ? input.byRules : null;
    if (byRules && slipChecks(byRules)) return { ...byRules, readBy: 'rules' };
    let read: SalarySlipRead | null = null;
    if (this.ai) {
      try {
        this.aiStatus?.assertAvailable('lines' in input ? 'statement' : 'scan');
        await this.sync.assertScanQuota(userId);
        const raw = await this.ai.parseSalarySlip('lines' in input ? { text: slipTextForAi(input.lines) } : input);
        void this.aiStatus?.recordUse('lines' in input ? 'statement' : 'scan');
        read = raw ? slipFromAi(raw) : null;
        // The slip's own month wins when the labels found it
        if (read && byRules?.month) read.month = byRules.month;
      } catch {
        read = null;
      }
    }
    if (read) return read;
    // The labels found something, though not all of it: still better than nothing
    if (byRules && (byRules.you != null || byRules.pfSalary != null)) return { ...byRules, readBy: 'rules' };
    throw new BadRequestException('Could not find PF on this slip.');
  }

  /** AI readings of a passbook for 10 minutes, by a hash of the file (amounts only, no file). */
  private readonly aiReads = new Map<string, { read: PassbookRead; until: number }>();

  private async liveProfile(userId: string): Promise<boolean> {
    const rows: any[] = await this.dataSource.query(
      `SELECT id FROM core.bank_profiles WHERE id = $1 AND user_id = $2 AND is_deleted = false`,
      [pfAccountId(userId), userId],
    );
    return rows.length > 0;
  }

  private async readSettings(userId: string, id: string, enc: Buffer | null): Promise<PfSettings> {
    if (!enc) return { employer: null, age: null };
    try {
      const s = JSON.parse(await this.cipher.decryptText(userId, SETTINGS_TABLE, SETTINGS_COLUMN, id, enc));
      return {
        employer: typeof s.employer === 'string' ? s.employer : null,
        age: Number.isFinite(s.age) ? s.age : null,
        epfoBalance: Number.isFinite(s.epfoBalance) ? s.epfoBalance : null,
        epfoBalanceAt: Number.isFinite(s.epfoBalanceAt) ? s.epfoBalanceAt : null,
      };
    } catch {
      this.logger.warn(`PF account ${id}: details unreadable`);
      return { employer: null, age: null };
    }
  }

  private async writeSettings(userId: string, id: string, s: PfSettings): Promise<Buffer> {
    return this.cipher.encryptText(userId, SETTINGS_TABLE, SETTINGS_COLUMN, id, JSON.stringify(s));
  }

  private async readEntries(userId: string): Promise<PfEntryView[]> {
    const rows: any[] = await this.dataSource.query(
      `SELECT id, kind, due_month, posted_at, source, enc_data FROM wealth.pf_entries
        WHERE user_id = $1 AND bank_profile_id = $2 ORDER BY posted_at DESC, id`,
      [userId, pfAccountId(userId)],
    );
    const out: PfEntryView[] = [];
    for (const r of rows) {
      try {
        const data = JSON.parse(await this.cipher.decryptText(userId, ENTRY_TABLE, ENTRY_COLUMN, r.id, r.enc_data));
        out.push({
          id: r.id,
          kind: r.kind,
          dueMonth: r.due_month ?? null,
          postedAt: Number(r.posted_at),
          source: r.source,
          ...normaliseAmounts(r.kind, data),
        });
      } catch {
        // A retired key can't read it: left out of the list and the totals
        this.logger.warn(`PF entry ${r.id}: unreadable`);
      }
    }
    return out;
  }

  /** Puts the savings total on the account, so net worth and the account list show it. */
  private async refreshBalance(userId: string, entries?: PfEntryView[]): Promise<PfTotals> {
    const totals = pfTotals(entries ?? (await this.readEntries(userId)));
    const now = Date.now();
    await this.dataSource.query(
      `UPDATE core.bank_profiles SET current_balance = $3, last_sync_timestamp = $4, updated_at = $4
        WHERE id = $1 AND user_id = $2 AND is_deleted = false`,
      [pfAccountId(userId), userId, totals.savings, now],
    );
    await this.sync.invalidateUserSyncCache(userId);
    return totals;
  }

  async get(userId: string): Promise<PfAccountView> {
    if (!(await this.liveProfile(userId))) return { account: null };
    const id = pfAccountId(userId);
    const rows: any[] = await this.dataSource.query(
      `SELECT uan_last4, enc_settings, created_at FROM wealth.pf_details WHERE bank_profile_id = $1 AND user_id = $2`,
      [id, userId],
    );
    const details = rows[0];
    const settings = await this.readSettings(userId, id, details?.enc_settings ?? null);
    const entries = await this.readEntries(userId);
    return {
      account: {
        id,
        uanLast4: details?.uan_last4 ?? null,
        employer: settings.employer,
        age: settings.age,
        createdAt: details ? Number(details.created_at) : Date.now(),
        epfo:
          settings.epfoBalance != null && settings.epfoBalanceAt != null
            ? { balance: settings.epfoBalance, at: settings.epfoBalanceAt }
            : null,
        totals: pfTotals(entries),
        entries,
      },
    };
  }

  /** Adds the PF account (with its opening balances), or changes its details. */
  async saveAccount(userId: string, dto: SavePfAccountDto): Promise<PfAccountView> {
    const id = pfAccountId(userId);
    const now = Date.now();
    const exists = await this.liveProfile(userId);

    if (!exists) {
      // Anything left from a PF account removed earlier starts over
      await this.dataSource.query(`DELETE FROM wealth.pf_entries WHERE user_id = $1`, [userId]);
      await this.dataSource.query(`DELETE FROM wealth.pf_details WHERE user_id = $1`, [userId]);

      const settings: PfSettings = { employer: dto.employer?.trim() || null, age: dto.age ?? null };
      await this.dataSource.query(
        `INSERT INTO wealth.pf_details (bank_profile_id, user_id, uan_last4, enc_settings, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [id, userId, dto.uanLast4 ?? null, await this.writeSettings(userId, id, settings), now],
      );
      await this.sync.createBankProfile(userId, {
        id,
        bankName: PF_BANK_NAME,
        accountType: PF_ACCOUNT_TYPE,
        // Kept empty so bank SMS and emails can never match it by last 4
        accountNumberSuffix: '',
        currentBalance: 0,
        smsConsent: false,
      });
      const opening = normaliseAmounts('opening', { you: dto.openingYou, company: dto.openingCompany, pension: dto.openingPension });
      if (!isEmptyEntry(opening)) await this.insertEntry(userId, 'opening', null, now, opening);
      await this.refreshBalance(userId);
      return this.get(userId);
    }

    const rows: any[] = await this.dataSource.query(
      `SELECT enc_settings FROM wealth.pf_details WHERE bank_profile_id = $1 AND user_id = $2`,
      [id, userId],
    );
    const current = await this.readSettings(userId, id, rows[0]?.enc_settings ?? null);
    const next: PfSettings = {
      ...current,
      employer: dto.employer !== undefined ? dto.employer.trim() || null : current.employer,
      age: dto.age !== undefined ? dto.age : current.age,
    };
    const enc = await this.writeSettings(userId, id, next);
    if (rows.length === 0) {
      await this.dataSource.query(
        `INSERT INTO wealth.pf_details (bank_profile_id, user_id, uan_last4, enc_settings, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [id, userId, dto.uanLast4 ?? null, enc, now],
      );
    } else {
      await this.dataSource.query(
        `UPDATE wealth.pf_details SET enc_settings = $3, uan_last4 = COALESCE($4, uan_last4), updated_at = $5
          WHERE bank_profile_id = $1 AND user_id = $2`,
        [id, userId, enc, dto.uanLast4 ?? null, now],
      );
    }
    return this.get(userId);
  }

  private async insertEntry(
    userId: string,
    kind: PfKind,
    dueMonth: string | null,
    postedAt: number,
    amounts: PfAmounts,
    entryId?: string,
    source: 'manual' | 'sms' | 'passbook' = 'manual',
  ) {
    const id = entryId || `pfe_${randomUUID()}`;
    const enc = await this.cipher.encryptText(userId, ENTRY_TABLE, ENTRY_COLUMN, id, JSON.stringify(amounts));
    await this.dataSource.query(
      `INSERT INTO wealth.pf_entries (id, user_id, bank_profile_id, kind, due_month, posted_at, source, enc_data, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $9, $7, $8)
       ON CONFLICT (id) DO UPDATE SET kind = EXCLUDED.kind, due_month = EXCLUDED.due_month,
         posted_at = EXCLUDED.posted_at, source = EXCLUDED.source, enc_data = EXCLUDED.enc_data, updated_at = EXCLUDED.updated_at
       WHERE wealth.pf_entries.user_id = EXCLUDED.user_id`,
      [id, userId, pfAccountId(userId), kind, dueMonth, postedAt, enc, Date.now(), source],
    );
    return id;
  }

  /** Adds or changes one entry. A month's contribution saved again replaces the old one. */
  async saveEntry(userId: string, dto: SavePfEntryDto): Promise<PfAccountView> {
    if (!(await this.liveProfile(userId))) throw new NotFoundException('Add your EPFO account first.');
    const amounts = normaliseAmounts(dto.kind, dto);
    if (isEmptyEntry(amounts)) throw new BadRequestException('Enter an amount.');
    const dueMonth = dueMonthOf(dto.dueMonth);
    if (dto.kind === 'contribution' && !dueMonth) throw new BadRequestException('Pick the month.');
    const postedAt = Number.isFinite(dto.postedAt) && (dto.postedAt as number) > 0 ? Math.min(dto.postedAt as number, Date.now() + 86_400_000) : Date.now();

    let entryId: string | undefined;
    if (dto.id) {
      const own: any[] = await this.dataSource.query(`SELECT id FROM wealth.pf_entries WHERE id = $1 AND user_id = $2`, [dto.id, userId]);
      if (own.length === 0) throw new NotFoundException('Entry not found.');
      entryId = dto.id;
    }
    // One opening entry and one contribution per month: reuse the row that is already there
    if (!entryId && (dto.kind === 'opening' || dto.kind === 'contribution')) {
      const same: any[] = await this.dataSource.query(
        dto.kind === 'opening'
          ? `SELECT id FROM wealth.pf_entries WHERE user_id = $1 AND bank_profile_id = $2 AND kind = 'opening' LIMIT 1`
          : `SELECT id FROM wealth.pf_entries WHERE user_id = $1 AND bank_profile_id = $2 AND kind = 'contribution' AND due_month = $3 LIMIT 1`,
        dto.kind === 'opening' ? [userId, pfAccountId(userId)] : [userId, pfAccountId(userId), dueMonth],
      );
      entryId = same[0]?.id;
    }
    if (entryId && dto.kind === 'contribution') {
      // Moving an entry onto a month that already has one would break "one per month"
      const clash: any[] = await this.dataSource.query(
        `SELECT id FROM wealth.pf_entries WHERE user_id = $1 AND bank_profile_id = $2 AND kind = 'contribution' AND due_month = $3 AND id <> $4 LIMIT 1`,
        [userId, pfAccountId(userId), dueMonth, entryId],
      );
      if (clash.length > 0) throw new BadRequestException('That month is already added.');
    }

    await this.insertEntry(userId, dto.kind, dueMonth, postedAt, amounts, entryId);
    await this.refreshBalance(userId);
    return this.get(userId);
  }

  /**
   * Months read from EPFO SMS on the phone (only month, amount and when it arrived; the text
   * stays on the phone). A month the user typed in is never replaced; one from an earlier SMS is.
   * The total is split like the month before it, or by the standard rule.
   */
  async ingestSms(
    userId: string,
    items: { smsId: string; postedAt: number; dueMonth: string; contribution: number }[],
    balance?: { amount: number; postedAt: number } | null,
  ): Promise<PfAccountView & { added: number }> {
    if (!(await this.liveProfile(userId))) throw new NotFoundException('Add your EPFO account first.');
    if (balance) await this.saveEpfoBalance(userId, balance.amount, balance.postedAt);
    const byMonth = new Map<string, { postedAt: number; contribution: number }>();
    for (const it of items) {
      const dueMonth = dueMonthOf(it.dueMonth);
      const total = Number(it.contribution);
      if (!dueMonth || !Number.isFinite(total) || total <= 0 || total > 1e7) continue;
      const postedAt = Number.isFinite(it.postedAt) && it.postedAt > 0 ? Math.min(it.postedAt, Date.now() + 86_400_000) : Date.now();
      const seen = byMonth.get(dueMonth);
      // The newest SMS for a month wins (a corrected credit)
      if (!seen || postedAt >= seen.postedAt) byMonth.set(dueMonth, { postedAt, contribution: total });
    }

    let added = 0;
    if (byMonth.size > 0) {
      const all = await this.readEntries(userId);
      // The balance typed in at setup already holds every month credited before it
      const opening = all.find((e) => e.kind === 'opening');
      const coveredUntil = opening ? opening.postedAt : 0;
      const existing = all.filter((e) => e.kind === 'contribution');
      const sourceOf = new Map<string, { id: string; source: string; postedAt: number }>();
      const rows: any[] = await this.dataSource.query(
        `SELECT id, due_month, source, posted_at FROM wealth.pf_entries WHERE user_id = $1 AND bank_profile_id = $2 AND kind = 'contribution'`,
        [userId, pfAccountId(userId)],
      );
      for (const r of rows) sourceOf.set(r.due_month, { id: r.id, source: r.source, postedAt: Number(r.posted_at) });

      for (const [dueMonth, item] of [...byMonth.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
        if (item.postedAt <= coveredUntil) continue;
        const there = sourceOf.get(dueMonth);
        if (there && there.source !== 'sms') continue;
        if (there && there.postedAt > item.postedAt) continue;
        const previous = existing
          .filter((e) => e.dueMonth && e.dueMonth < dueMonth && e.you > 0)
          .sort((a, b) => ((a.dueMonth as string) < (b.dueMonth as string) ? 1 : -1))[0];
        const split = splitTotal(item.contribution, dueMonth, previous ?? null);
        const amounts = normaliseAmounts('contribution', split);
        const id = await this.insertEntry(userId, 'contribution', dueMonth, item.postedAt, amounts, there?.id, 'sms');
        existing.push({ id, kind: 'contribution', dueMonth, postedAt: item.postedAt, source: 'sms', ...amounts });
        added++;
      }
      if (added > 0) await this.refreshBalance(userId);
    }
    return { ...(await this.get(userId)), added };
  }

  /** Keeps the newest balance EPFO reported by SMS (encrypted with the account's details). */
  private async saveEpfoBalance(userId: string, amount: number, postedAt: number) {
    const value = Math.round(Number(amount) * 100) / 100;
    const at = Math.min(Number(postedAt) || Date.now(), Date.now() + 86_400_000);
    if (!Number.isFinite(value) || value < 0 || value > 1e9) return;
    const id = pfAccountId(userId);
    const rows: any[] = await this.dataSource.query(
      `SELECT enc_settings FROM wealth.pf_details WHERE bank_profile_id = $1 AND user_id = $2`,
      [id, userId],
    );
    if (rows.length === 0) return;
    const current = await this.readSettings(userId, id, rows[0].enc_settings ?? null);
    if (current.epfoBalanceAt != null && current.epfoBalanceAt > at) return;
    const enc = await this.writeSettings(userId, id, { ...current, epfoBalance: value, epfoBalanceAt: at });
    await this.dataSource.query(
      `UPDATE wealth.pf_details SET enc_settings = $3, updated_at = $4 WHERE bank_profile_id = $1 AND user_id = $2`,
      [id, userId, enc, Date.now()],
    );
  }

  /**
   * Makes the savings equal what EPFO last reported. The gap goes into the starting balance
   * (made if there was none), split between you and the company like the totals so far.
   */
  async matchEpfo(userId: string): Promise<PfAccountView> {
    const view = await this.get(userId);
    if (!view.account) throw new NotFoundException('Add your EPFO account first.');
    if (!view.account.epfo) throw new BadRequestException('No balance from EPFO yet.');
    const gap = Math.round((view.account.epfo.balance - view.account.totals.savings) * 100) / 100;
    if (Math.abs(gap) < 1) return view;

    const t = view.account.totals;
    const youShare = t.you + t.company > 0 ? t.you / (t.you + t.company) : 1;
    const opening = view.account.entries.find((e) => e.kind === 'opening');
    const base = opening ?? { you: 0, company: 0, pension: 0 };
    const dYou = Math.round(gap * youShare * 100) / 100;
    const next = { you: base.you + dYou, company: base.company + (gap - dYou), pension: base.pension };
    if (next.you < 0 || next.company < 0) {
      throw new BadRequestException('Your months add up to more than EPFO shows. Check them first.');
    }
    const amounts = normaliseAmounts('opening', next);
    // A new starting balance is dated when the account was added, so the months after stay as they are
    await this.insertEntry(userId, 'opening', null, opening?.postedAt ?? view.account.createdAt, amounts, opening?.id);
    await this.refreshBalance(userId);
    return this.get(userId);
  }

  /**
   * A passbook read on the server (the file is already gone). Preview says what an import would
   * do; import writes it. EPFO's own record wins: its months replace typed and SMS ones, its
   * opening balance replaces the one typed at setup, and its interest and withdrawals are added
   * once per year (re-importing the same passbook changes nothing).
   */
  async importPassbook(
    userId: string,
    read: PassbookRead,
    apply: boolean,
  ): Promise<{
    preview: { company: string | null; years: { label: string; months: string[]; savings: number | null; pension: number | null }[]; replaces: number; readBy: 'rules' | 'ai' };
    account?: PfAccountView['account'];
  }> {
    const years = [...read.years].sort((a, b) => a.startYear - b.startYear);
    const months = years.flatMap((y) => y.months);
    if (years.length === 0 || (months.length === 0 && years.every((y) => !y.closing))) {
      throw new BadRequestException('This does not look like an EPFO passbook.');
    }
    if (read.unread > 0 || !years.every(yearAddsUp)) {
      throw new BadRequestException("Some rows in this passbook couldn't be read, so nothing was added.");
    }
    const view = await this.get(userId);
    const account = view.account;
    if (account?.uanLast4 && read.uanLast4 && account.uanLast4 !== read.uanLast4) {
      throw new BadRequestException('This passbook is for a different UAN.');
    }

    const existing = account?.entries ?? [];
    const byMonth = new Map(existing.filter((e) => e.kind === 'contribution' && e.dueMonth).map((e) => [e.dueMonth as string, e]));
    const replaces = months.filter((m) => byMonth.get(m.dueMonth)?.source === 'manual').length;
    const preview = {
      company: read.company,
      years: years.map((y) => ({
        label: y.label,
        months: y.months.map((m) => m.dueMonth).sort(),
        savings: y.closing ? y.closing.you + y.closing.company : null,
        pension: y.closing ? y.closing.pension : null,
      })),
      replaces,
      readBy: read.readBy === 'ai' ? ('ai' as const) : ('rules' as const),
    };
    if (!apply) return { preview };
    if (!account) throw new NotFoundException('Add your EPFO account first.');

    // Opening balance: the earliest year's, unless an earlier year was imported before
    const first = years[0];
    const fyStart = Date.UTC(first.startYear, 3, 1, 6, 30);
    const opening = existing.find((e) => e.kind === 'opening');
    if (!opening || opening.postedAt >= fyStart) {
      const amounts = normaliseAmounts('opening', first.opening);
      if (isEmptyEntry(amounts)) {
        if (opening) await this.dataSource.query(`DELETE FROM wealth.pf_entries WHERE id = $1 AND user_id = $2`, [opening.id, userId]);
      } else {
        await this.insertEntry(userId, 'opening', null, fyStart, amounts, opening?.id, 'passbook');
      }
    }

    for (const y of years) {
      for (const m of y.months) {
        const amounts = normaliseAmounts('contribution', m);
        if (isEmptyEntry(amounts)) continue;
        await this.insertEntry(userId, 'contribution', m.dueMonth, m.postedAt, amounts, byMonth.get(m.dueMonth)?.id, 'passbook');
      }
      const interest = y.interest.you + y.interest.company;
      if (interest > 0) {
        await this.insertEntry(userId, 'interest', null, Date.UTC(y.startYear + 1, 2, 31, 6, 30), normaliseAmounts('interest', { amount: interest }), `pfe_pbi_${userId}_${y.startYear}`, 'passbook');
      }
      for (const w of y.withdrawals) {
        await this.insertEntry(userId, 'withdrawal', null, w.postedAt, normaliseAmounts('withdrawal', { amount: w.amount }), `pfe_pbw_${userId}_${w.postedAt}_${Math.round(w.amount * 100)}`, 'passbook');
      }
    }

    // Fill the details EPFO gave, without overwriting what the user typed
    if (!account.employer || !account.uanLast4) {
      await this.saveAccount(userId, {
        employer: account.employer ?? read.company ?? undefined,
        uanLast4: account.uanLast4 ?? read.uanLast4 ?? undefined,
      } as SavePfAccountDto);
    }
    await this.refreshBalance(userId);
    return { preview, account: (await this.get(userId)).account };
  }

  async deleteEntry(userId: string, entryId: string): Promise<PfAccountView> {
    const deleted = extractQueryRows(
      await this.dataSource.query(`DELETE FROM wealth.pf_entries WHERE id = $1 AND user_id = $2 RETURNING id`, [entryId, userId]),
    );
    if (deleted.length === 0) throw new NotFoundException('Entry not found.');
    await this.refreshBalance(userId);
    return this.get(userId);
  }

  /** Removes the PF account and erases its entries and details. */
  async deleteAccount(userId: string): Promise<{ success: true }> {
    await this.dataSource.query(`DELETE FROM wealth.pf_entries WHERE user_id = $1`, [userId]);
    await this.dataSource.query(`DELETE FROM wealth.pf_details WHERE user_id = $1`, [userId]);
    if (await this.liveProfile(userId)) await this.sync.deleteBankProfile(userId, pfAccountId(userId));
    return { success: true };
  }
}

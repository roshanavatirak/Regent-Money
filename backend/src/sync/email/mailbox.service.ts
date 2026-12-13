import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { randomBytes } from 'crypto';
import { FieldCipherService } from '../../crypto/field-cipher.service';
import { ConnectMailboxDto, UpdateMailboxDto } from './mailbox.dto';
import { emailAvailability, parsePercent, providersFromEnv, type EmailAvailability } from './email-rollout';

/** Most mailboxes one user may connect. */
export const MAX_MAILBOXES = 10;
const ADDRESS_TABLE = 'core.mailbox_connections';
const ADDRESS_COLUMN = 'enc_address';

export interface MailboxView {
  id: string;
  provider: 'gmail' | 'outlook' | 'forward';
  /** The connected address (Gmail / Outlook), null if unreadable or for `forward`. */
  address: string | null;
  /** For `forward`: the address the user forwards bank mail to. */
  forwardAddress: string | null;
  forwardVerified: boolean;
  historyDays: number;
  connectedAt: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  status: 'active' | 'paused';
  bankProfileIds: string[];
}

/** 16 characters of a–z and 2–7: the local part of a forwarding address. */
export function forwardToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  return Array.from(randomBytes(16), (b) => alphabet[b & 31]).join('');
}

/**
 * Mailboxes connected for reading bank alert emails (docs/plans/email-reading.md). The server
 * keeps only the address (encrypted), the linked accounts and the last read time: never a token,
 * cursor or email text.
 */
@Injectable()
export class MailboxService {
  private readonly logger = new Logger(MailboxService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cipher: FieldCipherService,
    private readonly config: ConfigService,
  ) {}

  private inboundDomain(): string {
    return (this.config.get<string>('MAIL_INBOUND_DOMAIN') || '').trim().toLowerCase();
  }

  private async readAddress(userId: string, id: string, enc: Buffer | null): Promise<string | null> {
    if (!enc) return null;
    try {
      return await this.cipher.decryptText(userId, ADDRESS_TABLE, ADDRESS_COLUMN, id, enc);
    } catch {
      // A retired key can't read it: the mailbox still works, it just shows no address
      this.logger.warn(`Mailbox ${id}: address unreadable`);
      return null;
    }
  }

  private async assertOwnBanks(userId: string, ids: string[]): Promise<string[]> {
    const unique = Array.from(new Set(ids));
    const found: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM core.bank_profiles WHERE user_id = $1 AND is_deleted = false AND id = ANY($2::text[])`,
      [userId, unique],
    );
    if (found.length !== unique.length) throw new BadRequestException('Bank account not found.');
    return unique;
  }

  private async setLinks(userId: string, mailboxId: string, bankIds: string[]) {
    await this.dataSource.query(`DELETE FROM core.mailbox_account_links WHERE mailbox_id = $1 AND user_id = $2`, [mailboxId, userId]);
    for (const bankId of bankIds) {
      await this.dataSource.query(
        `INSERT INTO core.mailbox_account_links (mailbox_id, bank_profile_id, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [mailboxId, bankId, userId],
      );
    }
  }

  async list(userId: string): Promise<MailboxView[]> {
    const rows: any[] = await this.dataSource.query(
      `SELECT * FROM core.mailbox_connections WHERE user_id = $1 AND is_deleted = false ORDER BY connected_at`,
      [userId],
    );
    const links: { mailbox_id: string; bank_profile_id: string }[] = await this.dataSource.query(
      `SELECT l.mailbox_id, l.bank_profile_id
         FROM core.mailbox_account_links l
         JOIN core.bank_profiles b ON b.id = l.bank_profile_id AND b.user_id = l.user_id AND b.is_deleted = false
        WHERE l.user_id = $1`,
      [userId],
    );
    const domain = this.inboundDomain();
    const out: MailboxView[] = [];
    for (const r of rows) {
      out.push({
        id: r.id,
        provider: r.provider,
        address: await this.readAddress(userId, r.id, r.enc_address),
        forwardAddress: r.forward_token && domain ? `${r.forward_token}@${domain}` : null,
        forwardVerified: r.forward_verified_at != null,
        historyDays: Number(r.history_days) || 0,
        connectedAt: Number(r.connected_at),
        lastSyncedAt: r.last_synced_at != null ? Number(r.last_synced_at) : null,
        lastError: r.last_error,
        status: r.status,
        bankProfileIds: links.filter((l) => l.mailbox_id === r.id).map((l) => l.bank_profile_id),
      });
    }
    return out;
  }

  /**
   * Launch numbers for admins (docs/plans/email-reading.md, "What to measure"), over the last
   * `days` days. Counts only: no user, address or amount.
   */
  async stats(days = 30) {
    const since = Date.now() - days * 24 * 60 * 60_000;
    const DAY30 = 30 * 24 * 60 * 60_000;
    const [boxes] = await this.dataSource.query(
      `SELECT
         count(*) FILTER (WHERE NOT is_deleted AND provider = 'gmail')::int AS gmail,
         count(*) FILTER (WHERE NOT is_deleted AND provider = 'outlook')::int AS outlook,
         count(*) FILTER (WHERE NOT is_deleted AND status = 'paused')::int AS paused,
         count(*) FILTER (WHERE NOT is_deleted AND last_error IS NOT NULL AND last_error <> '')::int AS with_error,
         count(*) FILTER (WHERE connected_at >= $1)::int AS connected,
         count(*) FILTER (WHERE is_deleted AND updated_at >= $1)::int AS disconnected,
         count(*) FILTER (WHERE is_deleted AND updated_at >= $1 AND updated_at - connected_at < $2)::int AS disconnected_within_30d
       FROM core.mailbox_connections`,
      [since, DAY30],
    );
    const errors: { code: string; n: number }[] = await this.dataSource.query(
      `SELECT last_error AS code, count(*)::int AS n FROM core.mailbox_connections
        WHERE NOT is_deleted AND last_error IS NOT NULL AND last_error <> '' GROUP BY last_error ORDER BY n DESC`,
    );
    // Email-created rows have no content_id until a bank SMS attaches to them
    const rowSql = (table: string, prefix: string) =>
      `SELECT
         count(*) FILTER (WHERE NOT is_deleted)::int AS rows,
         count(*) FILTER (WHERE NOT is_deleted AND id LIKE '${prefix}%')::int AS first_by_email,
         count(*) FILTER (WHERE NOT is_deleted AND content_id IS NULL)::int AS email_without_sms,
         count(*) FILTER (WHERE NOT is_deleted AND bank_profile_id IS NULL)::int AS no_account,
         count(*) FILTER (WHERE is_deleted)::int AS deleted
       FROM ${table} WHERE email_id IS NOT NULL AND "timestamp" >= $1`;
    const [[tx], [inc]] = await Promise.all([
      this.dataSource.query(rowSql('finance.transactions', 'tx_mail_'), [since]),
      this.dataSource.query(rowSql('finance.income_records', 'income_mail_'), [since]),
    ]);
    const sum = (k: string) => (Number(tx?.[k]) || 0) + (Number(inc?.[k]) || 0);
    return {
      days,
      mailboxes: {
        gmail: boxes.gmail,
        outlook: boxes.outlook,
        paused: boxes.paused,
        withError: boxes.with_error,
        connected: boxes.connected,
        disconnected: boxes.disconnected,
        disconnectedWithin30Days: boxes.disconnected_within_30d,
        errors,
      },
      rows: {
        withEmail: sum('rows'),
        firstSeenByEmail: sum('first_by_email'),
        emailWithoutSms: sum('email_without_sms'),
        noAccount: sum('no_account'),
        deleted: sum('deleted'),
      },
    };
  }

  /** Whether this user sees Bank emails and which mailboxes they may connect (email-rollout.ts). */
  async availability(userId: string, role?: string | null): Promise<EmailAvailability> {
    const [{ n }]: { n: number }[] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM core.mailbox_connections WHERE user_id = $1 AND is_deleted = false`,
      [userId],
    );
    return emailAvailability({
      userId,
      role,
      hasMailbox: n > 0,
      percent: parsePercent(this.config.get<string>('EMAIL_READING_ROLLOUT_PERCENT')),
      providers: providersFromEnv({ EMAIL_READING_PROVIDERS: this.config.get<string>('EMAIL_READING_PROVIDERS') }),
    });
  }

  async connect(userId: string, dto: ConnectMailboxDto, role?: string | null): Promise<MailboxView> {
    // Forwarding would bring email content to this server; it stays off (on hold, see the plan)
    // so bank emails are only ever read on the user's phone.
    if (dto.provider === 'forward') throw new BadRequestException('Forwarding isn’t available.');
    const { providers } = await this.availability(userId, role);
    if (!(providers as string[]).includes(dto.provider)) throw new ForbiddenException('Bank emails aren’t available for your account yet.');
    const existing = await this.list(userId);
    if (existing.length >= MAX_MAILBOXES) throw new BadRequestException(`You can connect up to ${MAX_MAILBOXES} mailboxes.`);
    const address = (dto.address || '').trim().toLowerCase();
    if (!address) throw new BadRequestException('Mailbox address missing.');
    if (existing.some((m) => m.provider === dto.provider && m.address === address)) {
      throw new BadRequestException('This mailbox is already connected.');
    }
    const bankIds = await this.assertOwnBanks(userId, dto.bankProfileIds);

    const id = `mbx_${randomBytes(9).toString('hex')}`;
    const now = Date.now();
    const enc = await this.cipher.encryptText(userId, ADDRESS_TABLE, ADDRESS_COLUMN, id, address);
    await this.dataSource.query(
      `INSERT INTO core.mailbox_connections
         (id, user_id, provider, enc_address, forward_token, history_days, connected_at, status, updated_at, is_deleted)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $7, false)`,
      [id, userId, dto.provider, enc, null, dto.historyDays, now],
    );
    await this.setLinks(userId, id, bankIds);
    return (await this.list(userId)).find((m) => m.id === id)!;
  }

  async update(userId: string, id: string, dto: UpdateMailboxDto): Promise<MailboxView> {
    const current = (await this.list(userId)).find((m) => m.id === id);
    if (!current) throw new NotFoundException('Mailbox not found.');
    if (dto.bankProfileIds) await this.setLinks(userId, id, await this.assertOwnBanks(userId, dto.bankProfileIds));
    if (dto.status || dto.lastError !== undefined) {
      await this.dataSource.query(
        `UPDATE core.mailbox_connections
            SET status = COALESCE($3, status),
                last_error = CASE WHEN $4::text IS NULL THEN last_error ELSE NULLIF($4::text, '') END,
                updated_at = $5
          WHERE id = $1 AND user_id = $2`,
        [id, userId, dto.status ?? null, dto.lastError ?? null, Date.now()],
      );
    }
    return (await this.list(userId)).find((m) => m.id === id)!;
  }

  /** Disconnects: the forwarding address stops working at once. Rows already saved stay. */
  async disconnect(userId: string, id: string): Promise<{ success: true }> {
    const res = await this.dataSource.query(
      `UPDATE core.mailbox_connections
          SET is_deleted = true, forward_token = NULL, enc_address = NULL, updated_at = $3
        WHERE id = $1 AND user_id = $2 AND is_deleted = false
        RETURNING id`,
      [id, userId, Date.now()],
    );
    const rows = Array.isArray(res?.[0]) ? res[0] : res;
    if (!rows || rows.length === 0) throw new NotFoundException('Mailbox not found.');
    await this.dataSource.query(`DELETE FROM core.mailbox_account_links WHERE mailbox_id = $1 AND user_id = $2`, [id, userId]);
    return { success: true };
  }
}

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { ConsentService } from './consent.service';
import { SecurityLogService } from './security-log.service';
import { FieldCipherService } from '../crypto/field-cipher.service';
import { EmailAccountsService } from '../mail/email-accounts.service';
import { NotificationsService } from '../notifications/notifications.service';
import { emailEnv, escapeHtml, paragraph, renderEmail, noteBox } from '../mail/email-layout';
import { RIGHTS_REQUEST_DUE_MS } from './privacy.schema';
import { CURRENT_PRIVACY_VERSION, CURRENT_TERMS_VERSION } from './legal-versions';
import {
  cleanContact,
  cleanKind,
  cleanStatus,
  cleanText,
  maskPhone,
  MAX_OPEN_REQUESTS,
  PROCESSORS,
  RETENTION_LINES,
  RIGHTS_KIND_LABELS,
  RightsKind,
  SUMMARY_TABLES,
} from './privacy-rules';

/** Requests are due within 48 hours, so emails give the time (India time) as well as the day. */
const formatDue = (due: number): string =>
  new Date(due).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';


const rowsOf = (result: any): any[] => (Array.isArray(result) ? (Array.isArray(result[0]) ? result[0] : result) : []);

export interface BreachInput {
  title?: unknown;
  whatHappened?: unknown;
  dataAffected?: unknown;
  occurredAt?: unknown;
  consequences?: unknown;
  measuresTaken?: unknown;
  userActions?: unknown;
  allUsers?: unknown;
  userIds?: unknown;
}

/**
 * The person's rights under the DPDP Act 2023: a summary of their data (s.11), correction and
 * erasure (s.12), grievances (s.13), a nominee (s.14), and breach notices (s.8(6), Rule 7).
 */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly consent: ConsentService,
    private readonly securityLog: SecurityLogService,
    private readonly cipher: FieldCipherService,
    private readonly emails: EmailAccountsService,
    private readonly notifications: NotificationsService,
  ) {}

  /* ------------------------------------------------------------------ */
  /* Summary (s.11)                                                     */
  /* ------------------------------------------------------------------ */

  async summary(userId: string) {
    const users = await this.db.query(
      `SELECT name, email, phone, auth_provider, created_at, dob, gender, occupation, current_income, avatar_url
         FROM core.users WHERE id = $1 AND is_deleted = false`,
      [userId],
    );
    const u = users?.[0];
    if (!u) throw new NotFoundException('Account not found.');

    const records: { key: string; label: string; count: number | null }[] = [];
    for (const t of SUMMARY_TABLES) {
      try {
        const rows = await this.db.query(`SELECT COUNT(*)::int AS n FROM ${t.table} WHERE ${t.column}::text = $1`, [userId]);
        records.push({ key: t.key, label: t.label, count: Number(rows?.[0]?.n) || 0 });
      } catch {
        records.push({ key: t.key, label: t.label, count: null });
      }
    }

    const [fields, history, nominee, security, openRequests] = await Promise.all([
      this.consent.fieldsFor(userId),
      this.consent.history(userId),
      this.getNominee(userId).catch(() => null),
      this.securityLog.recentForUser(userId, 20),
      this.db
        .query(`SELECT COUNT(*)::int AS n FROM core.data_rights_requests WHERE user_id = $1 AND status IN ('open','in_progress')`, [userId])
        .then((r: any) => Number(r?.[0]?.n) || 0)
        .catch(() => 0),
    ]);

    return {
      generatedAt: Date.now(),
      account: {
        name: u.name || null,
        email: u.email || null,
        phone: maskPhone(u.phone),
        signInMethod: u.auth_provider === 'google' ? 'Google' : 'Email and password',
        createdAt: u.created_at ? Number(u.created_at) : null,
        profile: [
          { label: 'Date of birth', held: !!u.dob },
          { label: 'Gender', held: !!u.gender },
          { label: 'Occupation', held: !!u.occupation },
          { label: 'Income', held: u.current_income !== null && u.current_income !== undefined },
          { label: 'Profile photo', held: !!u.avatar_url },
        ],
      },
      records,
      onPhoneOnly: [
        'The text of your bank SMS and payment app notifications',
        'Your Regent chat voice recordings',
        'The list of recently detected payments',
      ],
      consent: {
        ...fields,
        currentTermsVersion: CURRENT_TERMS_VERSION,
        currentPrivacyVersion: CURRENT_PRIVACY_VERSION,
        history,
      },
      nominee: nominee ? { set: true, relation: nominee.relation } : { set: false, relation: null },
      openRequests,
      security,
      processors: PROCESSORS,
      retention: RETENTION_LINES,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Requests (s.11–s.14)                                               */
  /* ------------------------------------------------------------------ */

  async createRequest(userId: string, input: { kind?: unknown; details?: unknown }) {
    const kind = cleanKind(input?.kind);
    if (!kind) throw new BadRequestException('Choose what your request is about.');
    const details = cleanText(input?.details, 2000);
    if (!details && (kind === 'correction' || kind === 'grievance' || kind === 'other')) {
      throw new BadRequestException('Tell us a little about your request.');
    }

    const open = await this.db.query(
      `SELECT COUNT(*)::int AS n FROM core.data_rights_requests WHERE user_id = $1 AND status IN ('open','in_progress')`,
      [userId],
    );
    if ((Number(open?.[0]?.n) || 0) >= MAX_OPEN_REQUESTS) {
      throw new BadRequestException('You already have several open requests. We’ll reply to those first.');
    }

    const id = randomUUID();
    const now = Date.now();
    const due = now + RIGHTS_REQUEST_DUE_MS;
    await this.db.query(
      `INSERT INTO core.data_rights_requests (id, user_id, kind, details, status, created_at, due_at)
       VALUES ($1, $2, $3, $4, 'open', $5, $6)`,
      [id, userId, kind, details, now, due],
    );

    // Emails never block the request: it is saved and visible in the app either way
    this.notifyTeamOfRequest(userId, id, kind, details, due).catch((err) =>
      this.logger.warn(`Rights request ${id}: team email failed: ${err?.message}`),
    );
    this.confirmRequestToUser(userId, kind, due).catch((err) =>
      this.logger.warn(`Rights request ${id}: confirmation email failed: ${err?.message}`),
    );

    return { id, kind, status: 'open', createdAt: now, dueAt: due };
  }

  async listRequests(userId: string) {
    const rows = await this.db.query(
      `SELECT id, kind, details, status, response, created_at, due_at, resolved_at
         FROM core.data_rights_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId],
    );
    return rows.map((r: any) => this.requestOut(r));
  }

  private requestOut(r: any) {
    return {
      id: r.id,
      kind: r.kind,
      kindLabel: RIGHTS_KIND_LABELS[r.kind as RightsKind] || r.kind,
      details: r.details,
      status: r.status,
      response: r.response,
      createdAt: Number(r.created_at),
      dueAt: Number(r.due_at),
      resolvedAt: r.resolved_at ? Number(r.resolved_at) : null,
    };
  }

  /* Admin */

  async adminListRequests(status?: string) {
    const s = cleanStatus(status);
    const rows = await this.db.query(
      `SELECT r.id, r.user_id, r.kind, r.details, r.status, r.response, r.created_at, r.due_at, r.resolved_at, u.email
         FROM core.data_rights_requests r LEFT JOIN core.users u ON u.id = r.user_id
        WHERE ($1::text IS NULL OR r.status = $1)
        ORDER BY r.due_at ASC LIMIT 200`,
      [s],
    );
    return rows.map((r: any) => ({ ...this.requestOut(r), userId: r.user_id, email: r.email, overdue: Number(r.due_at) < Date.now() && !r.resolved_at }));
  }

  async adminUpdateRequest(id: string, input: { status?: unknown; response?: unknown }) {
    const status = cleanStatus(input?.status);
    if (!status) throw new BadRequestException('Choose a status.');
    const response = cleanText(input?.response, 4000);
    if ((status === 'done' || status === 'rejected') && !response) {
      throw new BadRequestException('Write the reply the person will see.');
    }
    const resolvedAt = status === 'done' || status === 'rejected' ? Date.now() : null;
    const rows = rowsOf(
      await this.db.query(
        `UPDATE core.data_rights_requests SET status = $2, response = COALESCE($3, response), resolved_at = $4
          WHERE id = $1 RETURNING id, user_id, kind, details, status, response, created_at, due_at, resolved_at`,
        [id, status, response, resolvedAt],
      ),
    );
    const r = rows[0];
    if (!r) throw new NotFoundException('Request not found.');
    if (resolvedAt) {
      this.notifications
        .sendNotification(r.user_id, {
          title: 'Your privacy request has an answer',
          body: `${RIGHTS_KIND_LABELS[r.kind as RightsKind] || 'Your request'}: open Your data rights to read our reply.`,
          type: 'privacy_request',
          payload: { screen: 'DataRights', requestId: r.id },
        })
        .catch(() => undefined);
    }
    return this.requestOut(r);
  }

  /* ------------------------------------------------------------------ */
  /* Nominee (s.14)                                                     */
  /* ------------------------------------------------------------------ */

  async getNominee(userId: string): Promise<{ name: string; contact: string; relation: string | null; updatedAt: number } | null> {
    const rows = await this.db.query(
      `SELECT name_enc, contact_enc, relation, updated_at FROM core.data_nominees WHERE user_id = $1`,
      [userId],
    );
    const r = rows?.[0];
    if (!r) return null;
    try {
      const name = await this.cipher.decryptText(userId, 'data_nominees', 'name', userId, r.name_enc);
      const contact = await this.cipher.decryptText(userId, 'data_nominees', 'contact', userId, r.contact_enc);
      return { name, contact, relation: r.relation, updatedAt: Number(r.updated_at) };
    } catch (err: any) {
      this.logger.error(`Could not read nominee for ${userId}: ${err?.message}`);
      throw new ServiceUnavailableException('Your nominee can’t be shown right now. Please try again later.');
    }
  }

  async setNominee(userId: string, input: { name?: unknown; contact?: unknown; relation?: unknown }) {
    const name = cleanText(input?.name, 80);
    if (!name) throw new BadRequestException('Enter your nominee’s full name.');
    const contact = cleanContact(input?.contact);
    if (!contact) throw new BadRequestException('Enter your nominee’s email or phone number.');
    const relation = cleanText(input?.relation, 40);

    let nameEnc: Buffer;
    let contactEnc: Buffer;
    try {
      nameEnc = await this.cipher.encryptText(userId, 'data_nominees', 'name', userId, name);
      contactEnc = await this.cipher.encryptText(userId, 'data_nominees', 'contact', userId, contact);
    } catch (err: any) {
      // Never store a nominee unencrypted
      this.logger.error(`Could not encrypt nominee for ${userId}: ${err?.message}`);
      throw new ServiceUnavailableException('Your nominee couldn’t be saved right now. Please try again later.');
    }
    const now = Date.now();
    await this.db.query(
      `INSERT INTO core.data_nominees (user_id, name_enc, contact_enc, relation, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (user_id) DO UPDATE SET name_enc = EXCLUDED.name_enc, contact_enc = EXCLUDED.contact_enc,
         relation = EXCLUDED.relation, updated_at = EXCLUDED.updated_at`,
      [userId, nameEnc, contactEnc, relation, now],
    );
    return { name, contact, relation, updatedAt: now };
  }

  async removeNominee(userId: string) {
    await this.db.query(`DELETE FROM core.data_nominees WHERE user_id = $1`, [userId]);
    return { success: true };
  }

  /* ------------------------------------------------------------------ */
  /* Breach notices (s.8(6), Rule 7)                                    */
  /* ------------------------------------------------------------------ */

  async adminListBreaches() {
    const rows = await this.db.query(
      `SELECT id, title, what_happened, data_affected, occurred_at, scope, status, users_notified, users_failed,
              board_reported_at, board_report_ref, created_by, created_at, finished_at
         FROM core.breach_incidents ORDER BY created_at DESC LIMIT 100`,
    );
    return rows.map((r: any) => ({
      id: r.id,
      title: r.title,
      whatHappened: r.what_happened,
      dataAffected: r.data_affected,
      occurredAt: r.occurred_at,
      scope: r.scope,
      status: r.status,
      usersNotified: Number(r.users_notified) || 0,
      usersFailed: Number(r.users_failed) || 0,
      boardReportedAt: r.board_reported_at ? Number(r.board_reported_at) : null,
      boardReportRef: r.board_report_ref,
      createdAt: Number(r.created_at),
      finishedAt: r.finished_at ? Number(r.finished_at) : null,
      // Rule 7(2): detailed report to the Board within 72 hours of becoming aware
      boardReportDueAt: Number(r.created_at) + 72 * 60 * 60 * 1000,
    }));
  }

  /**
   * Records the incident and tells every affected person by email and in the app, in the words
   * Rule 7(1) asks for. Sending runs in the background; the incident row tracks progress.
   */
  async adminStartBreachNotice(adminId: string, input: BreachInput) {
    const title = cleanText(input?.title, 120);
    const whatHappened = cleanText(input?.whatHappened, 3000);
    const dataAffected = cleanText(input?.dataAffected, 2000);
    const measuresTaken = cleanText(input?.measuresTaken, 3000);
    const userActions = cleanText(input?.userActions, 2000);
    if (!title || !whatHappened || !dataAffected || !measuresTaken || !userActions) {
      throw new BadRequestException('Fill in the title, what happened, the data affected, what we did, and what people can do.');
    }
    const occurredAt = cleanText(input?.occurredAt, 120);
    const consequences = cleanText(input?.consequences, 2000);
    const allUsers = input?.allUsers === true;
    const ids = Array.isArray(input?.userIds)
      ? [...new Set((input.userIds as unknown[]).filter((v): v is string => typeof v === 'string' && v.length <= 64))]
      : [];
    if (!allUsers && ids.length === 0) throw new BadRequestException('Choose everyone, or list the affected user ids.');

    const id = randomUUID();
    const now = Date.now();
    await this.db.query(
      `INSERT INTO core.breach_incidents (id, title, what_happened, data_affected, occurred_at, consequences, measures_taken,
         user_actions, scope, user_ids, status, created_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'notifying',$11,$12)`,
      [id, title, whatHappened, dataAffected, occurredAt, consequences, measuresTaken, userActions,
        allUsers ? 'all' : 'listed', allUsers ? null : JSON.stringify(ids), adminId, now],
    );

    const notice = { title, whatHappened, dataAffected, occurredAt, consequences, measuresTaken, userActions };
    this.sendBreachNotices(id, allUsers, ids, notice).catch((err) => this.logger.error(`Breach ${id}: sending stopped: ${err?.message}`));
    return { id, status: 'notifying' };
  }

  async adminMarkBoardReported(id: string, input: { reference?: unknown }) {
    const ref = cleanText(input?.reference, 200);
    const rows = rowsOf(
      await this.db.query(
        `UPDATE core.breach_incidents SET board_reported_at = $2, board_report_ref = COALESCE($3, board_report_ref)
          WHERE id = $1 RETURNING id`,
        [id, Date.now(), ref],
      ),
    );
    if (!rows[0]) throw new NotFoundException('Incident not found.');
    return { success: true };
  }

  private async sendBreachNotices(
    id: string,
    allUsers: boolean,
    ids: string[],
    n: { title: string; whatHappened: string; dataAffected: string; occurredAt: string | null; consequences: string | null; measuresTaken: string; userActions: string },
  ) {
    let sent = 0;
    let failed = 0;
    const contacts = await this.emails.getContactEmails();
    const env = emailEnv((k) => this.config.get<string>(k));
    const links = await this.emails.getLegalLinks();

    const sendOne = async (u: { id: string; email: string | null; name: string | null }) => {
      let ok = false;
      if (u.email) {
        const first = (u.name || '').trim().split(/\s+/)[0] || 'there';
        const body =
          paragraph(`Hi ${escapeHtml(first)},`) +
          paragraph(`We’re writing to tell you about a security incident that may affect your Regent Money data.`) +
          paragraph(`<strong>What happened.</strong> ${escapeHtml(n.whatHappened)}`) +
          (n.occurredAt ? paragraph(`<strong>When.</strong> ${escapeHtml(n.occurredAt)}`) : '') +
          paragraph(`<strong>Data involved.</strong> ${escapeHtml(n.dataAffected)}`) +
          (n.consequences ? paragraph(`<strong>What this could mean for you.</strong> ${escapeHtml(n.consequences)}`) : '') +
          paragraph(`<strong>What we’ve done.</strong> ${escapeHtml(n.measuresTaken)}`) +
          noteBox(`<strong>What you can do.</strong> ${escapeHtml(n.userActions)}`) +
          paragraph(`Questions: ${escapeHtml(contacts.privacy)}. Grievance Officer: ${escapeHtml(contacts.grievanceOfficer)}.`, { size: 13 });
        const res = await this.emails
          .sendAuthEmail({
            toEmail: u.email,
            toName: u.name || u.email,
            subject: `Important: ${n.title}`,
            htmlContent: renderEmail({
              logoUrl: env.logoUrl,
              preheader: 'A security incident may affect your Regent Money data.',
              label: 'Security notice',
              title: n.title,
              bodyHtml: body,
              footerReason: 'You’re receiving this because the law requires us to tell you about incidents affecting your data.',
              ...links,
            }),
            textContent:
              `Hi ${first},\n\nWe’re writing to tell you about a security incident that may affect your Regent Money data.\n\n` +
              `What happened: ${n.whatHappened}\n` +
              (n.occurredAt ? `When: ${n.occurredAt}\n` : '') +
              `Data involved: ${n.dataAffected}\n` +
              (n.consequences ? `What this could mean for you: ${n.consequences}\n` : '') +
              `What we’ve done: ${n.measuresTaken}\nWhat you can do: ${n.userActions}\n\nQuestions: ${contacts.privacy}`,
          })
          .catch(() => ({ success: false }));
        ok = !!res?.success;
      }
      const inApp = await this.notifications
        .sendNotification(u.id, {
          title: n.title,
          body: `A security incident may affect your data. ${n.userActions}`.slice(0, 240),
          type: 'security_incident',
          payload: { incidentId: id },
        })
        .then(() => true)
        .catch(() => false);
      if (ok || inApp) sent++;
      else failed++;
    };

    const run = async (batch: { id: string; email: string | null; name: string | null }[]) => {
      for (let i = 0; i < batch.length; i += 5) {
        await Promise.all(batch.slice(i, i + 5).map((u) => sendOne(u).catch(() => { failed++; })));
      }
      await this.db
        .query(`UPDATE core.breach_incidents SET users_notified = $2, users_failed = $3 WHERE id = $1`, [id, sent, failed])
        .catch(() => undefined);
    };

    try {
      if (allUsers) {
        let after = '';
        for (;;) {
          const page = await this.db.query(
            `SELECT id, email, name FROM core.users WHERE is_deleted = false AND id > $1 ORDER BY id LIMIT 500`,
            [after],
          );
          if (!page.length) break;
          await run(page);
          after = page[page.length - 1].id;
        }
      } else {
        for (let i = 0; i < ids.length; i += 500) {
          const page = await this.db.query(
            `SELECT id, email, name FROM core.users WHERE is_deleted = false AND id = ANY($1::text[])`,
            [ids.slice(i, i + 500)],
          );
          await run(page);
        }
      }
      await this.db.query(
        `UPDATE core.breach_incidents SET status = 'notified', users_notified = $2, users_failed = $3, finished_at = $4 WHERE id = $1`,
        [id, sent, failed, Date.now()],
      );
    } catch (err: any) {
      await this.db
        .query(`UPDATE core.breach_incidents SET status = 'failed', users_notified = $2, users_failed = $3 WHERE id = $1`, [id, sent, failed])
        .catch(() => undefined);
      throw err;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Emails for requests                                                */
  /* ------------------------------------------------------------------ */

  private async notifyTeamOfRequest(userId: string, id: string, kind: RightsKind, details: string | null, due: number) {
    const contacts = await this.emails.getContactEmails();
    const env = emailEnv((k) => this.config.get<string>(k));
    const label = RIGHTS_KIND_LABELS[kind];
    const dueText = formatDue(due);
    await this.emails.sendAuthEmail({
      toEmail: contacts.privacy,
      toName: 'Regent privacy',
      subject: `Privacy request: ${label} (reply by ${dueText})`,
      htmlContent: renderEmail({
        logoUrl: env.logoUrl,
        title: `New privacy request: ${label}`,
        bodyHtml:
          paragraph(`Request <strong>${escapeHtml(id)}</strong> from user <strong>${escapeHtml(userId)}</strong>.`) +
          (details ? noteBox(escapeHtml(details)) : '') +
          paragraph(`Reply by <strong>${escapeHtml(dueText)}</strong> (48 hours). Answer it from the admin privacy requests list so the person sees it in the app.`),
        footerReason: 'Sent to the privacy inbox for every request made in the app.',
      }),
      textContent: `Privacy request ${id} (${label}) from user ${userId}.\n\n${details || ''}\n\nReply by ${dueText}.`,
    });
  }

  private async confirmRequestToUser(userId: string, kind: RightsKind, due: number) {
    const rows = await this.db.query(`SELECT email, name FROM core.users WHERE id = $1`, [userId]);
    const u = rows?.[0];
    if (!u?.email) return;
    const env = emailEnv((k) => this.config.get<string>(k));
    const links = await this.emails.getLegalLinks();
    const first = (u.name || '').trim().split(/\s+/)[0] || 'there';
    const label = RIGHTS_KIND_LABELS[kind];
    const dueText = formatDue(due);
    await this.emails.sendAuthEmail({
      toEmail: u.email,
      toName: u.name || u.email,
      subject: 'We’ve received your privacy request',
      htmlContent: renderEmail({
        logoUrl: env.logoUrl,
        title: 'We’ve got your request',
        bodyHtml:
          paragraph(`Hi ${escapeHtml(first)},`) +
          paragraph(`We’ve received your request: <strong>${escapeHtml(label)}</strong>. We’ll reply by <strong>${escapeHtml(dueText)}</strong>, and you can follow it in the app under Privacy, then Your data rights.`) +
          paragraph('If you’re not happy with our answer, you can complain to the Data Protection Board of India.', { size: 13 }),
        footerReason: 'You’re receiving this because you made a privacy request in Regent Money.',
        ...links,
      }),
      textContent: `Hi ${first},\n\nWe’ve received your request: ${label}. We’ll reply by ${dueText}. Follow it in the app under Privacy, then Your data rights.`,
    });
  }
}


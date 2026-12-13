/**
 * Reads bank alert emails from mailboxes connected on this phone and sends the parsed
 * transactions to the server (docs/plans/email-reading.md). The email itself never leaves the
 * phone. Runs on app open, from the background task, and right after connecting.
 */
import { mmkvStorage } from '../../db/mmkv';
import { useBankStore } from '../../store';
import { dkimPassDomains, htmlToText, parseEmail } from '../emailParser';
import { cleanIngestItem, sensitiveEmailReason, trustedSenders } from './emailPrivacy';
import { paymentNotificationService } from '../paymentNotificationService';
import { gmailReader } from './gmailReader';
import { outlookReader } from './outlookReader';
import { MailReadError, type MailReader, type PhoneMailProvider } from './mailReaderTypes';
import { mailApi, type EmailAvailability, type EmailIngestItem, type Mailbox } from './mailApi';
import {
  afterCheck,
  checkFrom,
  emailDomainOf,
  isAuthenticatedSender,
  isCheckDue,
  resolveEmailSender,
  sendersForAccounts,
  type CheckReason,
  type CheckState,
} from './mailCore';

/**
 * Whether this build contains email reading at all. On unless the build sets
 * EXPO_PUBLIC_EMAIL_READING=0. Who actually sees it is decided by the server
 * (EMAIL_READING_ROLLOUT_PERCENT / EMAIL_READING_PROVIDERS in Render), so the launch can be
 * widened or stopped without a release: see `isAvailable`.
 */
export const EMAIL_READING_VISIBLE = process.env.EXPO_PUBLIC_EMAIL_READING !== '0';
const AVAILABILITY_KEY = 'mail_availability_v1';

/** Mailboxes whose access lives on this phone (Gmail and Outlook access is per device). */
const DEVICE_KEY = 'mail_device_mailboxes_v1';
const STATE_KEY = 'mail_check_state_v1';
/** Provider message ids already read, per mailbox, so a check never opens the same email twice. */
const SEEN_KEY = 'mail_seen_ids_v1';
const LOCK_KEY = 'mail_check_lock_v1';
const SERVER_LIST_KEY = 'mail_server_list_v1';
const LOCK_MS = 5 * 60_000;
const MAX_SEEN = 2000;
const CHUNK = 100;

export interface DeviceMailbox {
  id: string;
  provider: PhoneMailProvider;
  address: string;
  connectedAt: number;
  historyDays: number;
}

export interface CheckSummary {
  checked: number;
  found: number;
  added: number;
  error?: string;
}

const deviceMailboxes = (): DeviceMailbox[] => mmkvStorage.getObject<DeviceMailbox[]>(DEVICE_KEY) || [];
const saveDevice = (list: DeviceMailbox[]) => mmkvStorage.setObject(DEVICE_KEY, list);
const states = (): Record<string, CheckState> => mmkvStorage.getObject<Record<string, CheckState>>(STATE_KEY) || {};
const seen = (): Record<string, string[]> => mmkvStorage.getObject<Record<string, string[]>>(SEEN_KEY) || {};

function takeLock(now: number): boolean {
  const held = mmkvStorage.getNumber(LOCK_KEY);
  if (held && now - held < LOCK_MS) return false;
  mmkvStorage.setNumber(LOCK_KEY, now);
  return true;
}

async function lastPaymentAt(): Promise<number | null> {
  try {
    const sum = await paymentNotificationService.getShadowSummary(1);
    return sum.recent[0]?.postTime ?? null;
  } catch {
    return null;
  }
}

async function serverMailboxes(): Promise<Mailbox[]> {
  try {
    const list = await mailApi.list();
    mmkvStorage.setObject(SERVER_LIST_KEY, list);
    return list;
  } catch {
    return mmkvStorage.getObject<Mailbox[]>(SERVER_LIST_KEY) || [];
  }
}

async function reportError(box: Mailbox | undefined, code: string) {
  if (!box || box.lastError === code) return;
  await mailApi.update(box.id, { lastError: code }).catch(() => undefined);
}

export const readerFor = (provider: PhoneMailProvider): MailReader => (provider === 'outlook' ? outlookReader : gmailReader);

/** Reads one mailbox once. Returns how many bank emails were found and rows added. */
async function checkMailbox(device: DeviceMailbox, box: Mailbox): Promise<{ found: number; added: number }> {
  const banks = useBankStore.getState().bankProfiles.filter((b) => box.bankProfileIds.includes(b.id));
  // Built-in bank list, narrowed by the server's: the server can never widen what is read
  const senders = sendersForAccounts(trustedSenders(await mailApi.senders()), banks.map((b) => b.bankName));
  if (senders.length === 0) return { found: 0, added: 0 };

  const state = states()[device.id] || { lastCheckAt: null, emptyStreak: 0 };
  const reader = readerFor(device.provider);
  let token = await reader.accessToken(device.address);
  const query = reader.query(senders, checkFrom(state.lastCheckAt, device.historyDays, device.connectedAt));
  let ids: string[];
  try {
    ids = await reader.listIds(token, query);
  } catch (e) {
    // A cached token the provider no longer accepts: drop it and try once with a new one
    if (!(e instanceof MailReadError) || e.code !== 'signed_out') throw e;
    await reader.forgetToken(token);
    token = await reader.accessToken(device.address);
    ids = await reader.listIds(token, query);
  }

  const seenAll = seen();
  const done = new Set(seenAll[device.id] || []);
  const items: EmailIngestItem[] = [];
  const readIds: string[] = [];
  let found = 0;
  for (const id of ids) {
    if (done.has(id)) continue;
    readIds.push(id);
    // 1. Headers only: who sent it and whether the sender's mail server signed it (DKIM)
    const head = await reader.readHeaders(token, id);
    const sender = resolveEmailSender(senders, head.from);
    if (!sender) continue; // Provider search can be looser than the exact domain match
    // A look-alike or forged "bank" email is never opened
    if (!isAuthenticatedSender(sender, dkimPassDomains(head.authenticationResults))) continue;
    found++;
    // 2. Only now the content, and only on this phone
    const body = await reader.readBody(token, id);
    // 3. OTPs, statements, login or identity emails are skipped whole: nothing is parsed
    if (sensitiveEmailReason(body.html ? htmlToText(body.html) : body.text || '')) continue;
    const parsed = parseEmail({
      bankName: sender.bankName,
      smsSender: sender.smsSender,
      senderDomain: emailDomainOf(head.from),
      messageId: head.messageId,
      receivedAt: head.receivedAt,
      html: body.html,
      text: body.text,
    });
    if (!parsed) continue;
    // 4. Only checked, allow-listed fields leave the phone
    const item = cleanIngestItem(
      { ...parsed, accountSuffix: parsed.accountSuffix && parsed.accountSuffix !== 'XXXX' ? parsed.accountSuffix : undefined },
      sender
    );
    if (item) items.push(item);
  }

  let added = 0;
  for (let i = 0; i < items.length; i += CHUNK) {
    const res = await mailApi.ingest(device.id, items.slice(i, i + CHUNK));
    added += (res.added || 0) + (res.needsReview || 0) + (res.merged || 0);
  }
  // Only once the server has them: a failed send re-reads these emails next time
  seenAll[device.id] = [...(seenAll[device.id] || []), ...readIds].slice(-MAX_SEEN);
  mmkvStorage.setObject(SEEN_KEY, seenAll);
  return { found, added };
}

export const emailSyncService = {
  deviceMailboxes,

  /** On app open or return to the app: check if due, then refresh the screens if rows came in. */
  checkOnOpen(): void {
    if (!this.hasMailbox()) return;
    this.check('open')
      .then((r) => {
        if (r.added > 0) {
          const { syncService } = require('../syncService');
          return syncService.syncAfterWrite();
        }
      })
      .catch(() => {});
  },

  hasMailbox(): boolean {
    return deviceMailboxes().length > 0;
  },

  lastCheckAt(id: string): number | null {
    return states()[id]?.lastCheckAt ?? null;
  },

  /** Last answer from the server; false until it has answered once. */
  isAvailable(): boolean {
    if (!EMAIL_READING_VISIBLE) return false;
    return mmkvStorage.getObject<EmailAvailability>(AVAILABILITY_KEY)?.available === true || deviceMailboxes().length > 0;
  },

  /** Asks the server again (Settings focus, Bank emails screen). Keeps the last answer offline. */
  async refreshAvailability(): Promise<boolean> {
    if (!EMAIL_READING_VISIBLE) return false;
    try {
      mmkvStorage.setObject(AVAILABILITY_KEY, await mailApi.availability());
    } catch {}
    return this.isAvailable();
  },

  /** Providers this phone can connect now: built in (Outlook needs the Microsoft app id) and switched on by the server. */
  providers(): PhoneMailProvider[] {
    const allowed = mmkvStorage.getObject<EmailAvailability>(AVAILABILITY_KEY)?.providers || [];
    return (['gmail', 'outlook'] as const).filter((p) => readerFor(p).isSupported() && allowed.includes(p));
  },

  /** Providers this phone can read at all (for mailboxes already connected). */
  supportedProviders(): PhoneMailProvider[] {
    return (['gmail', 'outlook'] as const).filter((p) => readerFor(p).isSupported());
  },

  /** Connects a mailbox on this phone: the provider's screens, then the server. */
  async connect(provider: PhoneMailProvider, bankProfileIds: string[], historyDays: number): Promise<Mailbox> {
    const reader = readerFor(provider);
    const address = await reader.connect();
    let box: Mailbox;
    try {
      box = await mailApi.connect({ provider, address, bankProfileIds, historyDays });
    } catch (e) {
      // The server refused (already connected, too many mailboxes): don't keep the access
      if (!deviceMailboxes().some((d) => d.provider === provider && d.address === address)) await reader.revoke(address);
      throw e;
    }
    saveDevice([
      ...deviceMailboxes().filter((d) => d.id !== box.id && !(d.provider === provider && d.address === address)),
      { id: box.id, provider, address, connectedAt: box.connectedAt, historyDays },
    ]);
    const { emailBackgroundTask } = require('./emailBackgroundTask');
    await emailBackgroundTask.register();
    return box;
  },

  async disconnect(id: string): Promise<void> {
    const device = deviceMailboxes().find((d) => d.id === id);
    await mailApi.disconnect(id);
    if (device) await readerFor(device.provider).revoke(device.address);
    saveDevice(deviceMailboxes().filter((d) => d.id !== id));
    const st = states();
    delete st[id];
    mmkvStorage.setObject(STATE_KEY, st);
    const sn = seen();
    delete sn[id];
    mmkvStorage.setObject(SEEN_KEY, sn);
    if (deviceMailboxes().length === 0) {
      const { emailBackgroundTask } = require('./emailBackgroundTask');
      await emailBackgroundTask.unregister();
    }
  },

  /**
   * Checks every mailbox on this phone that is due (see isCheckDue). Safe to call often: it
   * returns at once when nothing is due or another check is running.
   */
  async check(reason: CheckReason): Promise<CheckSummary> {
    const summary: CheckSummary = { checked: 0, found: 0, added: 0 };
    const devices = deviceMailboxes().filter((d) => readerFor(d.provider).isSupported());
    if (devices.length === 0) return summary;
    const now = Date.now();
    const paidAt = reason === 'background' ? await lastPaymentAt() : null;
    const due = devices.filter((d) => isCheckDue(states()[d.id] || { lastCheckAt: null, emptyStreak: 0 }, now, reason, paidAt));
    if (due.length === 0 || !takeLock(now)) return summary;
    try {
      const boxes = await serverMailboxes();
      for (const device of due) {
        const box = boxes.find((b) => b.id === device.id);
        if (!box) {
          // Disconnected from another phone or the account was erased
          saveDevice(deviceMailboxes().filter((d) => d.id !== device.id));
          await readerFor(device.provider).revoke(device.address);
          continue;
        }
        if (box.status !== 'active') continue;
        try {
          const r = await checkMailbox(device, box);
          const st = states();
          st[device.id] = afterCheck(st[device.id] || { lastCheckAt: null, emptyStreak: 0 }, now, r.found > 0);
          mmkvStorage.setObject(STATE_KEY, st);
          summary.checked++;
          summary.found += r.found;
          summary.added += r.added;
          if (box.lastError) await mailApi.update(box.id, { lastError: '' }).catch(() => undefined);
        } catch (e) {
          const code = e instanceof MailReadError ? e.code : 'failed';
          summary.error = code;
          // Network trouble is retried on the next check; access problems are shown on the screen
          if (code !== 'network') await reportError(box, code);
        }
      }
    } finally {
      mmkvStorage.delete(LOCK_KEY);
    }
    return summary;
  },
};

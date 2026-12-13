/**
 * Pure helpers for reading bank alert emails on the phone (docs/plans/email-reading.md):
 * the sender list, the Gmail search, message decoding and when to check. No React Native
 * imports, so they run under the unit tests.
 */
import { detectBankFromSender } from '../smsParser';

/* -------------------------------------------------------------------------------------------- */
/* Sender list (GET /mail/senders; same rules as backend/src/sync/email/email-senders.ts)        */
/* -------------------------------------------------------------------------------------------- */

export interface EmailSender {
  bankName: string;
  smsSender: string;
  domains: string[];
}

/** Lower-case domain of an address ("Alerts <alerts@hdfcbank.net>" → "hdfcbank.net"), or ''. */
export function emailDomainOf(address: string): string {
  const m = (address || '').match(/@([a-z0-9.-]+\.[a-z]{2,})\s*>?\s*$/i);
  return m ? m[1].toLowerCase().replace(/\.$/, '') : '';
}

/** True when `domain` is `listed` or one of its subdomains. */
export function domainMatches(domain: string, listed: string): boolean {
  const d = (domain || '').toLowerCase().trim().replace(/\.$/, '');
  const l = listed.toLowerCase();
  return !!d && (d === l || d.endsWith('.' + l));
}

export function resolveEmailSender(senders: EmailSender[], fromAddressOrDomain: string): EmailSender | null {
  const raw = (fromAddressOrDomain || '').trim();
  const domain = raw.includes('@') ? emailDomainOf(raw) : raw.toLowerCase();
  if (!domain) return null;
  return senders.find((s) => s.domains.some((l) => domainMatches(domain, l))) || null;
}

/** True when one of the DKIM-verified signing domains belongs to the sender's bank. */
export function isAuthenticatedSender(sender: EmailSender, dkimPassDomains: string[]): boolean {
  return dkimPassDomains.some((d) => sender.domains.some((l) => domainMatches(d, l)));
}

/** True when an account belongs to the bank named by the sender list ("Kotak Mahindra Bank" ~ "Kotak"). */
export function isSameBank(profileBankName: string | null | undefined, senderBankName: string): boolean {
  const name = (profileBankName || '').trim();
  if (!name) return false;
  return detectBankFromSender(name) === senderBankName || name.toLowerCase().includes(senderBankName.toLowerCase());
}

/** The senders for the banks of the given accounts: the only mail the phone ever asks for. */
export function sendersForAccounts(senders: EmailSender[], bankNames: string[]): EmailSender[] {
  return senders.filter((s) => bankNames.some((n) => isSameBank(n, s.bankName)));
}

/* -------------------------------------------------------------------------------------------- */
/* Gmail search                                                                                 */
/* -------------------------------------------------------------------------------------------- */

/** Overlap with the previous check, so a late-indexed email is never skipped. */
export const CHECK_OVERLAP_MS = 60 * 60_000;

/**
 * Gmail search for the given banks' mail received after `afterMs`, e.g.
 * `from:(kotak.com OR kotak.bank.in) after:1765440000`. Gmail matches the sender's address,
 * so only those banks' mail is ever listed.
 */
export function gmailQuery(senders: EmailSender[], afterMs: number): string {
  const domains = Array.from(new Set(senders.flatMap((s) => s.domains)));
  return `from:(${domains.join(' OR ')}) after:${Math.floor(afterMs / 1000)}`;
}

/**
 * Microsoft Graph search (KQL) for bank mail received on or after the day of `afterMs`.
 * Graph's `received` filter works by day, so a whole day is read again; the seen-id list on the
 * phone keeps those emails from being opened twice.
 */
export function outlookSearch(senders: EmailSender[], afterMs: number): string {
  const domains = Array.from(new Set(senders.flatMap((s) => s.domains)));
  // One day earlier: Graph compares the date in UTC and the phone may be ahead of it
  const day = new Date(afterMs - 24 * 60 * 60_000).toISOString().slice(0, 10);
  return `(${domains.map((d) => `from:${d}`).join(' OR ')}) AND received>=${day}`;
}

/** Where a check starts: the last check minus an overlap, or the chosen history on the first one. */
export function checkFrom(lastCheckAt: number | null, historyDays: number, connectedAt: number): number {
  if (lastCheckAt) return lastCheckAt - CHECK_OVERLAP_MS;
  return connectedAt - historyDays * 24 * 60 * 60_000;
}

/* -------------------------------------------------------------------------------------------- */
/* Gmail message decoding                                                                       */
/* -------------------------------------------------------------------------------------------- */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** base64url (Gmail bodies) → bytes. */
export function base64UrlToBytes(data: string): Uint8Array {
  const clean = (data || '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    buffer = (buffer << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/** UTF-8 bytes → string (no TextDecoder needed); bad sequences become U+FFFD. */
export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    let cp = 0xfffd;
    let len = 1;
    if (b < 0x80) cp = b;
    else if (b >= 0xc2 && b < 0xe0 && i + 1 < bytes.length) {
      cp = ((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f);
      len = 2;
    } else if (b >= 0xe0 && b < 0xf0 && i + 2 < bytes.length) {
      cp = ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
      len = 3;
    } else if (b >= 0xf0 && b < 0xf5 && i + 3 < bytes.length) {
      cp = ((b & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
      len = 4;
    }
    out += String.fromCodePoint(cp);
    i += len;
  }
  return out;
}

export interface GmailPart {
  mimeType?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  internalDate?: string;
  payload?: GmailPart;
}

export interface EmailHeaders {
  from: string;
  messageId: string;
  /** Every Authentication-Results header, the receiving server's own first. */
  authenticationResults: string[];
  receivedAt: number;
}

export interface EmailBody {
  html?: string;
  text?: string;
}

export type DecodedEmail = EmailHeaders & EmailBody;

const headersOf = (part: GmailPart | undefined, name: string): string[] =>
  (part?.headers || []).filter((h) => h.name.toLowerCase() === name.toLowerCase()).map((h) => h.value);

function findBody(part: GmailPart | undefined, mime: string): string | undefined {
  if (!part) return undefined;
  if ((part.mimeType || '').toLowerCase() === mime && part.body?.data) return utf8Decode(base64UrlToBytes(part.body.data));
  for (const child of part.parts || []) {
    const found = findBody(child, mime);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** A Gmail API message (format=full) → what the email parser needs. Attachments are never read. */
export function decodeGmailMessage(msg: GmailMessage): DecodedEmail {
  const p = msg.payload;
  const html = findBody(p, 'text/html');
  return {
    from: headersOf(p, 'From')[0] || '',
    messageId: headersOf(p, 'Message-ID')[0] || headersOf(p, 'Message-Id')[0] || msg.id,
    authenticationResults: headersOf(p, 'Authentication-Results'),
    receivedAt: Number(msg.internalDate) || Date.now(),
    html,
    text: html === undefined ? findBody(p, 'text/plain') : undefined,
  };
}

/* -------------------------------------------------------------------------------------------- */
/* When to check (docs/plans/email-reading.md, "When the phone checks the mailbox")             */
/* -------------------------------------------------------------------------------------------- */

export const OPEN_MIN_GAP_MS = 60_000;
export const BASE_INTERVAL_MS = 15 * 60_000;
export const MAX_INTERVAL_MS = 3 * 60 * 60_000;
export const AFTER_PAYMENT_DELAY_MS = 10 * 60_000;
/** WorkManager rarely runs exactly on time: a run this early still counts. */
const SLACK_MS = 60_000;
const NIGHT_START_HOUR = 23;
const NIGHT_END_HOUR = 7;

export interface CheckState {
  lastCheckAt: number | null;
  /** Checks in a row that found no bank email. */
  emptyStreak: number;
}

export type CheckReason = 'open' | 'background' | 'manual' | 'connect';

/** Wait between background checks: 15 min, doubled per empty check, at most 3 h. */
export function backgroundInterval(emptyStreak: number): number {
  return Math.min(BASE_INTERVAL_MS * 2 ** Math.max(0, Math.min(emptyStreak, 8)), MAX_INTERVAL_MS);
}

export function isNight(now: number): boolean {
  const h = new Date(now).getHours();
  return h >= NIGHT_START_HOUR || h < NIGHT_END_HOUR;
}

/**
 * Whether to check now. Open: once, unless checked in the last minute. Background: not at night;
 * 10 min after a payment the phone saw since the last check; otherwise on the backed-off interval.
 */
export function isCheckDue(state: CheckState, now: number, reason: CheckReason, lastPaymentAt: number | null = null): boolean {
  if (reason === 'manual' || reason === 'connect' || !state.lastCheckAt) return true;
  const since = now - state.lastCheckAt;
  if (reason === 'open') return since >= OPEN_MIN_GAP_MS;
  if (isNight(now)) return false;
  if (lastPaymentAt && lastPaymentAt > state.lastCheckAt && now >= lastPaymentAt + AFTER_PAYMENT_DELAY_MS) return true;
  return since >= backgroundInterval(state.emptyStreak) - SLACK_MS;
}

export function afterCheck(state: CheckState, now: number, foundBankEmail: boolean): CheckState {
  return { lastCheckAt: now, emptyStreak: foundBankEmail ? 0 : state.emptyStreak + 1 };
}

/* -------------------------------------------------------------------------------------------- */
/* Outlook (Microsoft Graph) message decoding                                                   */
/* -------------------------------------------------------------------------------------------- */

export interface GraphMessage {
  id: string;
  from?: { emailAddress?: { address?: string } };
  internetMessageId?: string;
  receivedDateTime?: string;
  body?: { contentType?: string; content?: string };
  internetMessageHeaders?: { name: string; value: string }[];
}

export function decodeGraphMessage(msg: GraphMessage): DecodedEmail {
  const headers = msg.internetMessageHeaders || [];
  const body = msg.body?.content || '';
  const html = (msg.body?.contentType || '').toLowerCase() === 'html';
  return {
    from: (msg.from?.emailAddress?.address || '').toLowerCase(),
    messageId: msg.internetMessageId || msg.id,
    authenticationResults: headers.filter((h) => h.name.toLowerCase() === 'authentication-results').map((h) => h.value),
    receivedAt: msg.receivedDateTime ? Date.parse(msg.receivedDateTime) : 0,
    html: html ? body : undefined,
    text: html ? undefined : body,
  };
}

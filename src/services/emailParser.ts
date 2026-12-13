/**
 * Turns a bank's transaction alert email into the same fields the SMS parser gives
 * (docs/plans/email-reading.md). Runs on the phone: the email itself never leaves it.
 *
 * Kept identical to backend/src/sync/email/email-parser.util.ts (used only for forwarded mail);
 * both run the shared cases in __fixtures__/email-cases.json.
 */
import { parseSMS, smsTemplateKey, type ParsedTransaction } from './smsParser';

export interface EmailInput {
  /** From the sender list (GET /mail/senders): the bank, and an SMS sender code for it. */
  bankName: string;
  smsSender: string;
  /** Domain of the From address ("hdfcbank.net"). */
  senderDomain: string;
  /** Message-ID header: the email's identity across re-reads. */
  messageId: string;
  /** When the mailbox received it (ms). */
  receivedAt: number;
  html?: string;
  text?: string;
}

export interface ParsedEmail extends ParsedTransaction {
  /** `mail_<16 hex>` from the Message-ID. */
  emailId: string;
  /** When the payment happened: from the email text when stated, else when it was received. */
  timestamp: number;
  /** True when the email gave no exact time (date only, or nothing). */
  timeApprox: boolean;
  /** Template of the wording (no numbers), so the user's saved answers apply. */
  templateKey: string;
  senderDomain: string;
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  rupee: '₹',
  '#8377': '₹',
};

/** HTML to plain text: blocks and table rows become lines, cells are spaced, tags dropped. */
export function htmlToText(html: string): string {
  return (html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(head|style|script|title)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all, name: string) => {
      const key = name.toLowerCase();
      if (ENTITIES[key] !== undefined) return ENTITIES[key];
      if (key.startsWith('#x')) return String.fromCharCode(parseInt(key.slice(2), 16));
      if (key.startsWith('#')) return String.fromCharCode(parseInt(key.slice(1), 10));
      return all;
    })
    .replace(/[ \t\r\f\v ]+/g, ' ')
    .replace(/ *\n[ \n]*/g, '\n')
    .trim();
}

// Words after which a full stop is an abbreviation, not the end of a sentence
const ABBREVIATION = /(?:^|[\s(])(?:rs|no|ac|a\/c|acct|ref|txn|info|bal|avl|dt|nos|mr|mrs|ms|ltd|pvt|vpa|inr|approx|st)$/i;

/** Splits a line into sentences without cutting "Rs.400", "A/c No. XX12" or "Ref No. 123". */
function sentences(line: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if ((ch === '.' || ch === '!' || ch === '?') && line[i + 1] === ' ' && /[A-Z]/.test(line[i + 2] || '')) {
      if (ch === '.' && ABBREVIATION.test(line.slice(start, i))) continue;
      out.push(line.slice(start, i + 1).trim());
      start = i + 2;
    }
  }
  out.push(line.slice(start).trim());
  return out.filter(Boolean);
}

// Greetings, safety warnings, help lines and footers: never part of the transaction
const BOILERPLATE =
  /\b(?:otp|pin|cvv|password|never share|do not share|don't share|not you|if you (?:have not|did not|didn't|haven't)|not done by you|report|block|dispute|call us|call\b|customer care|toll[- ]free|helpline|disclaimer|system generated|do not reply|don't reply|unsubscribe|privacy|copyright|©|click here|download|terms|conditions|regards|sincerely|thank you for banking|team|visit|website|www\.|https?:)/i;
const GREETING =
  /^(?:dear|hi|hello|greetings)\b(?:\s+(?:valued\s+)?(?:customer|card\s*member|cardholder|sir|madam|user)\b[,:!]?|(?:\s+[A-Za-z]+){0,4}\s*[,:!])\s*/i;
// A sign-off line ("Kotak Mahindra Bank", "Axis Bank Ltd.", "Always open to help you.")
const SIGNATURE = /^(?:[A-Za-z&.' ]{0,40}\b(?:bank|ltd|limited)\.?|always open to help you\.?)$/i;
const MONEY = /(?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?/i;
const MAX_PASSAGE = 700;

/**
 * The part of the email that describes the transaction: sentences with no greeting, warning or
 * footer wording, from the first one that names an amount. Keeps OTP and fraud warnings
 * (common in alert footers) away from the SMS rules, which would treat the email as an OTP.
 */
export function transactionPassage(text: string): string {
  const kept: string[] = [];
  let started = false;
  for (const line of (text || '').split('\n')) {
    for (const raw of sentences(line.trim())) {
      // "Dear Customer, Rs.400 is debited…": the greeting goes, the sentence stays
      const s = raw.replace(GREETING, '').trim();
      if (!s || BOILERPLATE.test(s)) continue;
      if (!started && !MONEY.test(s)) continue;
      if (SIGNATURE.test(s)) continue;
      started = true;
      kept.push(s);
    }
  }
  return kept.join(' ').replace(/\s+/g, ' ').trim().slice(0, MAX_PASSAGE);
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};
const DATE_NUMERIC = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/;
const DATE_ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/;
const DATE_MONTH = /\b(\d{1,2})[-\s]?(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[-\s,]?\s?(\d{4}|\d{2})\b/i;
const TIME = /^[^\d]{0,12}?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?/i;

/** Latest a stated time may be after receipt, and earliest before it, to be believed. */
const AHEAD_MS = 5 * 60_000;
const BEHIND_MS = 7 * 24 * 60 * 60_000;

/**
 * When the payment happened. An exact date and time from the text when it is believable
 * (not after the email arrived, at most 7 days before); otherwise when the email arrived, marked
 * approximate. Dates are read day-first, as Indian banks write them, in the phone's time zone.
 */
export function emailTimestamp(passage: string, receivedAt: number): { timestamp: number; timeApprox: boolean } {
  const fallback = { timestamp: receivedAt, timeApprox: true };
  let y: number, mo: number, d: number, end: number;
  const iso = passage.match(DATE_ISO);
  const mon = passage.match(DATE_MONTH);
  const num = passage.match(DATE_NUMERIC);
  if (iso) {
    [y, mo, d] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])];
    end = (iso.index || 0) + iso[0].length;
  } else if (mon) {
    [d, mo, y] = [Number(mon[1]), MONTHS[mon[2].toLowerCase()], Number(mon[3])];
    end = (mon.index || 0) + mon[0].length;
  } else if (num) {
    [d, mo, y] = [Number(num[1]), Number(num[2]) - 1, Number(num[3])];
    end = (num.index || 0) + num[0].length;
  } else {
    return fallback;
  }
  if (y < 100) y += 2000;
  if (mo < 0 || mo > 11 || d < 1 || d > 31) return fallback;

  const t = passage.slice(end, end + 30).match(TIME);
  let h = 12, mi = 0, s = 0;
  if (t) {
    h = Number(t[1]);
    mi = Number(t[2]);
    s = t[3] ? Number(t[3]) : 0;
    const ampm = (t[4] || '').toLowerCase().replace(/\./g, '');
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    if (h > 23 || mi > 59 || s > 59) return fallback;
  }
  const at = new Date(y, mo, d, h, mi, s).getTime();
  if (isNaN(at) || new Date(at).getDate() !== d) return fallback;

  if (!t) {
    // Date only: the email's arrival time if it arrived that day, else midday of that date
    const r = new Date(receivedAt);
    const sameDay = r.getFullYear() === y && r.getMonth() === mo && r.getDate() === d;
    if (sameDay) return fallback;
    if (at > receivedAt + AHEAD_MS || at < receivedAt - BEHIND_MS) return fallback;
    return { timestamp: at, timeApprox: true };
  }
  if (at > receivedAt + AHEAD_MS || at < receivedAt - BEHIND_MS) return fallback;
  return { timestamp: at, timeApprox: false };
}

function fnv1a(text: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** `mail_<16 hex>`: the same email read twice (or from Gmail and its forward) gets the same id. */
export function emailIdOf(messageId: string): string {
  const id = (messageId || '').trim().replace(/^<|>$/g, '').toLowerCase();
  return `mail_${fnv1a(id, 0x811c9dc5)}${fnv1a(id, 0x01000193)}`;
}

/** Signing domains with `dkim=pass` in the receiving server's Authentication-Results header. */
export function dkimPassDomains(authenticationResults: string[]): string[] {
  const first = (authenticationResults || [])[0] || '';
  const out: string[] = [];
  const rx = /\bdkim\s*=\s*pass\b([^;]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(first)) !== null) {
    const props = m[1];
    const d = props.match(/header\.d\s*=\s*([a-z0-9.-]+)/i) || props.match(/header\.i\s*=\s*[^@\s;]*@([a-z0-9.-]+)/i);
    if (d) out.push(d[1].toLowerCase().replace(/\.$/, ''));
  }
  return Array.from(new Set(out));
}

/**
 * Email wordings the SMS rules don't know, rewritten into the SMS wording for the same alert.
 * Add a line per bank template found in Phase 0 samples, with a case in email-cases.json.
 */
const EMAIL_REWRITES: [RegExp, string][] = [
  // "Thank you for using your HDFC Bank Credit Card ending 5678 for Rs 1,299.00 at AMAZON on …"
  [
    /\bthank you for using your (.{0,40}?\b(?:credit|debit)) card (?:ending|no\.?|number)?\s*(?:with\s*)?[x*]*(\d{4}) for ((?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?) (?:at|towards) /i,
    'Spent $3 on $1 Card ending $2 at ',
  ],
  // "Your UPI transaction reference number is 634512345679"
  [/\b(?:transaction )?reference number (?:is|:)\s*/i, 'Ref No '],
];

// "UPI/P2M/634512345680/ZOMATO": the 12-digit UPI reference between slashes
const UPI_SLASH_REF = /\bUPI\/[A-Z0-9]{2,6}\/(\d{12})\//i;

/** Email wording rewritten into SMS wording (see EMAIL_REWRITES). */
export function smsWording(passage: string): string {
  return EMAIL_REWRITES.reduce((text, [rx, to]) => text.replace(rx, to), passage);
}

/** One bank alert email → transaction fields, or null when it isn't a completed transaction. */
export function parseEmail(input: EmailInput): ParsedEmail | null {
  const text = input.html ? htmlToText(input.html) : (input.text || '').replace(/\r/g, '');
  const passage = transactionPassage(text);
  if (!passage) return null;
  const wording = smsWording(passage);
  const parsed = parseSMS(input.smsSender, wording);
  if (!parsed) return null;
  if (!parsed.referenceId) {
    const ref = wording.match(UPI_SLASH_REF);
    if (ref) parsed.referenceId = ref[1];
  }
  const when = emailTimestamp(passage, input.receivedAt);
  return {
    ...parsed,
    emailId: emailIdOf(input.messageId),
    timestamp: when.timestamp,
    timeApprox: when.timeApprox,
    templateKey: smsTemplateKey(`MAIL${input.senderDomain}`, passage),
    senderDomain: input.senderDomain.toLowerCase(),
  };
}

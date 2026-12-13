/**
 * Privacy rules for bank email reading (docs/plans/email-reading.md, "Privacy guarantees").
 * Pure functions with no React Native imports, so the unit tests lock every rule in.
 *
 * 1. Only trusted bank senders: the server's sender list can only narrow the list built into the
 *    app, never widen it, and personal mail domains (gmail.com, outlook.com…) are never trusted.
 * 2. Nothing but a transaction alert is parsed: OTPs, statements, bills, login and password
 *    emails and anything with identity numbers are skipped whole.
 * 3. Only an allow-listed set of clean fields leaves the phone, each checked for shape, so no
 *    email address, phone number, OTP or long number can ride along in a field.
 */
import { domainMatches, type EmailSender } from './mailCore';

/* -------------------------------------------------------------------------------------------- */
/* 1. Trusted senders                                                                           */
/* -------------------------------------------------------------------------------------------- */

/**
 * The banks whose alert emails this app may read. Kept identical to
 * backend/src/sync/email/email-senders.ts (a unit test checks). Changing it needs an app update
 * (an OTA update is enough), so the server alone can never point the phone at other mail.
 */
export const BUILT_IN_SENDERS: EmailSender[] = [
  { bankName: 'HDFC', smsSender: 'HDFCBK', domains: ['hdfcbank.net', 'hdfcbank.com', 'hdfcbank.bank.in'] },
  { bankName: 'ICICI', smsSender: 'ICICIB', domains: ['icicibank.com', 'icicibank.bank.in'] },
  { bankName: 'SBI', smsSender: 'SBIINB', domains: ['sbi.co.in', 'sbicard.com', 'sbi.bank.in'] },
  { bankName: 'Axis', smsSender: 'AXISBK', domains: ['axisbank.com', 'axis.bank.in'] },
  { bankName: 'Kotak', smsSender: 'KOTAKB', domains: ['kotak.com', 'kotak.bank.in'] },
  { bankName: 'IDFC First', smsSender: 'IDFCFB', domains: ['idfcfirstbank.com', 'idfcfirst.bank.in'] },
  { bankName: 'IndusInd', smsSender: 'INDUSB', domains: ['indusind.com', 'indusind.bank.in'] },
  { bankName: 'Yes Bank', smsSender: 'YESBNK', domains: ['yesbank.in', 'yes.bank.in'] },
  { bankName: 'Federal Bank', smsSender: 'FEDBNK', domains: ['federalbank.co.in', 'federal.bank.in'] },
  { bankName: 'AU Small Finance', smsSender: 'AUBANK', domains: ['aubank.in', 'au.bank.in'] },
  { bankName: 'Bank of Baroda', smsSender: 'BOBTXN', domains: ['bankofbaroda.com', 'bankofbaroda.co.in', 'bankofbaroda.bank.in'] },
  { bankName: 'PNB', smsSender: 'PNBSMS', domains: ['pnb.co.in', 'pnb.bank.in'] },
  { bankName: 'Canara Bank', smsSender: 'CANBNK', domains: ['canarabank.com', 'canarabank.in', 'canarabank.bank.in'] },
  { bankName: 'Union Bank', smsSender: 'UBISMS', domains: ['unionbankofindia.co.in', 'unionbankofindia.bank.in'] },
  { bankName: 'RBL Bank', smsSender: 'RBLBNK', domains: ['rblbank.com', 'rbl.bank.in'] },
];

/** Mail services anyone can sign up to: never a bank sender, whatever a list says. */
const PERSONAL_MAIL = [
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'yahoo.co.in',
  'ymail.com', 'rediffmail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com',
  'zoho.com', 'zohomail.in', 'gmx.com', 'mail.com', 'yandex.com', 'tutanota.com',
];

export function isPersonalMailDomain(domain: string): boolean {
  return PERSONAL_MAIL.some((p) => domainMatches(domain, p));
}

/**
 * The senders the phone will actually search: the server's list cut down to banks and domains
 * built into the app. A server list can remove a bank or domain, never add one. With no server
 * list (offline, first run), the built-in list is used.
 */
export function trustedSenders(serverList: EmailSender[] | null | undefined): EmailSender[] {
  const source = Array.isArray(serverList) && serverList.length > 0 ? serverList : BUILT_IN_SENDERS;
  const out: EmailSender[] = [];
  for (const s of source) {
    const built = BUILT_IN_SENDERS.find((b) => b.bankName === s?.bankName);
    if (!built || !Array.isArray(s.domains)) continue;
    const domains = s.domains
      .map((d) => String(d || '').toLowerCase().trim())
      .filter((d) => built.domains.includes(d) && !isPersonalMailDomain(d));
    if (domains.length > 0) out.push({ bankName: built.bankName, smsSender: built.smsSender, domains });
  }
  return out;
}

/* -------------------------------------------------------------------------------------------- */
/* 2. Emails that are never parsed                                                              */
/* -------------------------------------------------------------------------------------------- */

/** "Never share your OTP…", "Bank will never ask for your PIN…": warnings, not content. */
const WARNING = /\b(?:never|do\s*not|don'?t|not\s+to|will\s+never|won'?t|shall\s+not)\s+(?:share|disclose|tell|ask|asks|call|reveal|give|enter|send)\b[^.\n]*/gi;

const OTP_CODE_AFTER =
  /\b(?:otp|one[\s-]*time[\s-]*(?:password|passcode|pin)|verification\s*code|security\s*code|authenti[cz]ation\s*code|passcode|secret\s*code|login\s*code)\b[^.\n]{0,40}?\b\d{4,8}\b/i;
const OTP_CODE_BEFORE = /\b\d{4,8}\b[^.\n]{0,25}?\b(?:otp|one[\s-]*time[\s-]*password|verification\s*code|passcode)\b/i;
const OTP_PHRASE = /\b(?:is\s+your\s+otp|your\s+otp\s+(?:is|for)|enter\s+(?:the\s+)?otp|use\s+(?:the\s+)?otp|otp\s+to\s+(?:verify|complete|proceed|approve))\b/i;

const STATEMENT =
  /\b(?:e-?statement|(?:account|card|credit\s*card|monthly|bank|consolidated|mutual\s*fund|demat)\s+statement|statement\s+(?:for|of|period|date|summary|is\s+(?:now\s+)?(?:ready|attached|generated|available))|total\s+(?:amount\s+)?due|minimum\s+(?:amount\s+)?due|payment\s+due\s+date|bill\s+(?:is\s+)?(?:generated|due)|outstanding\s+(?:amount|balance)\s+(?:of|is))\b/i;

const ACCOUNT_SECURITY =
  /\b(?:password\s+(?:(?:was|has\s+been|is)\s+)?(?:reset|change|changed|updated|expired|expiry)|reset\s+(?:your\s+)?password|new\s+(?:device|login)|log(?:ged)?[\s-]*in\s+(?:from|to|on|alert|attempt|detected)|sign(?:ed)?[\s-]*in\s+(?:from|attempt|alert|detected)|m-?pin|upi\s*pin|atm\s*pin|cvv|card\s+number\s+(?:is|:)|kyc|aadhaa?r|pan\s+(?:card|number|no\.?)|date\s+of\s+birth|beneficiary\s+(?:added|registered|activated)|mandate\s+(?:created|registered|request)|collect\s+request|money\s+request)\b/i;

/** Long emails (newsletters, statements) are not alerts: never read past this. */
const MAX_TEXT = 20_000;

export type SkipReason = 'otp' | 'statement' | 'account_security' | 'too_long';

/**
 * Why an email must not be parsed at all, or null when it may be. Checks the whole email (minus
 * safety warnings), so an OTP, a statement or an identity number anywhere means the email is
 * skipped whole: none of it is parsed and nothing from it leaves the phone.
 */
export function sensitiveEmailReason(text: string): SkipReason | null {
  const raw = text || '';
  if (raw.length > MAX_TEXT) return 'too_long';
  const body = raw.replace(/\s+/g, ' ').replace(WARNING, ' ');
  if (OTP_PHRASE.test(body) || OTP_CODE_AFTER.test(body) || OTP_CODE_BEFORE.test(body)) return 'otp';
  if (STATEMENT.test(body)) return 'statement';
  if (ACCOUNT_SECURITY.test(body)) return 'account_security';
  return null;
}

/* -------------------------------------------------------------------------------------------- */
/* 3. The only fields that leave the phone                                                      */
/* -------------------------------------------------------------------------------------------- */

export interface CleanEmailItem {
  emailId: string;
  senderDomain: string;
  dkimPass: true;
  type: 'debit' | 'credit';
  amount: number;
  merchant: string;
  timestamp: number;
  timeApprox: boolean;
  accountSuffix?: string;
  referenceId?: string;
  counterpartyKey?: string;
  kind?: string;
  confidence?: number;
  templateKey?: string;
  availableBalance?: number;
}

const MAX_MERCHANT = 60;

/**
 * Who the payment was with, with anything personal or secret taken out: email addresses, web
 * links, phone numbers and any run of 5+ digits (OTPs, card and account numbers, references).
 */
export function cleanMerchant(raw: string | null | undefined): string {
  return String(raw || '')
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, ' ')
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, ' ')
    .replace(/[x*]*\d[\d\s-]{4,}\d/gi, (m) => (m.replace(/\D/g, '').length >= 5 ? ' ' : m))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_MERCHANT)
    .trim();
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * The fields sent to the server for one parsed alert, each checked for shape; null when a field
 * the server needs is unusable. Anything that doesn't fit its shape is dropped, never sent.
 */
export function cleanIngestItem(
  parsed: {
    emailId: string;
    senderDomain: string;
    type: string;
    amount: number;
    merchant?: string;
    timestamp: number;
    timeApprox: boolean;
    accountSuffix?: string;
    referenceId?: string;
    counterpartyKey?: string;
    kind?: string;
    confidence?: number;
    templateKey?: string;
    availableBalance?: number;
  },
  sender: EmailSender
): CleanEmailItem | null {
  if (!/^mail_[0-9a-f]{16}$/.test(parsed.emailId || '')) return null;
  if (parsed.type !== 'debit' && parsed.type !== 'credit') return null;
  if (!finite(parsed.amount) || parsed.amount <= 0 || parsed.amount > 1e9) return null;
  if (!finite(parsed.timestamp) || parsed.timestamp <= 0) return null;
  const domain = String(parsed.senderDomain || '').toLowerCase();
  if (!sender.domains.some((d) => domainMatches(domain, d))) return null;

  const item: CleanEmailItem = {
    emailId: parsed.emailId,
    senderDomain: domain,
    dkimPass: true,
    type: parsed.type,
    amount: Math.round(parsed.amount * 100) / 100,
    merchant: cleanMerchant(parsed.merchant),
    timestamp: Math.round(parsed.timestamp),
    timeApprox: parsed.timeApprox === true,
  };
  if (/^\d{3,4}$/.test(parsed.accountSuffix || '')) item.accountSuffix = parsed.accountSuffix;
  if (/^[A-Za-z0-9]{6,32}$/.test(parsed.referenceId || '')) item.referenceId = parsed.referenceId;
  // Same shape as COUNTERPARTY_KEY_PATTERN in backend/src/sync/counterparty.util.ts
  const cp = String(parsed.counterpartyKey || '').trim().toLowerCase();
  if (cp.length <= 120 && /^(?:vpa:[a-z0-9][a-z0-9._-]{1,40}@[a-z0-9-]{2,}(?:\.[a-z0-9-]+)*|acct:\d{3,4})$/.test(cp)) item.counterpartyKey = cp;
  if (typeof parsed.kind === 'string' && /^[a-z_]{1,32}$/.test(parsed.kind)) item.kind = parsed.kind;
  if (finite(parsed.confidence) && parsed.confidence >= 0 && parsed.confidence <= 1) item.confidence = parsed.confidence;
  if (/^tpl_[0-9a-f]{8}$/.test(parsed.templateKey || '')) item.templateKey = parsed.templateKey;
  if (finite(parsed.availableBalance) && parsed.availableBalance >= 0 && parsed.availableBalance <= 1e12) {
    item.availableBalance = Math.round(parsed.availableBalance * 100) / 100;
  }
  return item;
}

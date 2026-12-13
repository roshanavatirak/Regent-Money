/**
 * Banks whose transaction alert emails may be read (docs/plans/email-reading.md).
 *
 * The phone downloads this list (GET /mail/senders) and searches a connected mailbox only for
 * mail from these domains, so no other email is ever listed or opened. Adding a bank here and
 * deploying the server makes it available without an app release.
 *
 * An email counts only when DKIM passes for one of the bank's domains (see isAuthenticatedSender;
 * the signing domains come from dkimPassDomains in email-parser.util.ts).
 *
 * The domains below are a first list and must be checked against real alert emails (Phase 0):
 * banks are moving to `.bank.in` addresses, so both are listed.
 */
export interface EmailSender {
  /** Same names as detectBankFromSender (sms-parser.util.ts), used to match bank_profiles.bank_name. */
  bankName: string;
  /** A bank SMS sender code for that bank: the SMS parser reads the email text as this sender. */
  smsSender: string;
  /** Mail domains the alerts come from; subdomains included (alerts.sbi.co.in matches sbi.co.in). */
  domains: string[];
}

export const EMAIL_SENDERS: EmailSender[] = [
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

/** Raised when the list changes, so phones know to replace their copy. */
export const EMAIL_SENDERS_VERSION = 1;

/** What the phone downloads. */
export function emailSendersManifest() {
  return { version: EMAIL_SENDERS_VERSION, senders: EMAIL_SENDERS };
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

/** The bank an email comes from, by its sender address or domain; null for anyone else. */
export function resolveEmailSender(fromAddressOrDomain: string): EmailSender | null {
  const raw = (fromAddressOrDomain || '').trim();
  const domain = raw.includes('@') ? emailDomainOf(raw) : raw.toLowerCase();
  if (!domain) return null;
  return EMAIL_SENDERS.find((s) => s.domains.some((l) => domainMatches(domain, l))) || null;
}

/** True when one of the DKIM-verified signing domains belongs to the sender's bank. */
export function isAuthenticatedSender(sender: EmailSender, dkimPassDomains: string[]): boolean {
  return dkimPassDomains.some((d) => sender.domains.some((l) => domainMatches(d, l)));
}


/**
 * Plain rules for the privacy endpoints, kept apart from the services so they can be tested.
 */

export const RIGHTS_KINDS = ['summary', 'correction', 'erasure', 'nominee', 'grievance', 'withdraw_consent', 'other'] as const;
export type RightsKind = (typeof RIGHTS_KINDS)[number];

export const RIGHTS_KIND_LABELS: Record<RightsKind, string> = {
  summary: 'A summary of my data',
  correction: 'Correct my data',
  erasure: 'Erase my data',
  nominee: 'About my nominee',
  grievance: 'A complaint',
  withdraw_consent: 'Withdraw my consent',
  other: 'Something else',
};

export const REQUEST_STATUSES = ['open', 'in_progress', 'done', 'rejected'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** Requests a person may have open at once, so the inbox can't be flooded. */
export const MAX_OPEN_REQUESTS = 10;

export function cleanKind(value: unknown): RightsKind | null {
  return typeof value === 'string' && (RIGHTS_KINDS as readonly string[]).includes(value) ? (value as RightsKind) : null;
}

export function cleanStatus(value: unknown): RequestStatus | null {
  return typeof value === 'string' && (REQUEST_STATUSES as readonly string[]).includes(value) ? (value as RequestStatus) : null;
}

/** Trimmed text with control characters removed, bounded; null when empty. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const v = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
  return v || null;
}

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i;
const PHONE_RE = /^\+?[0-9][0-9\s-]{6,18}[0-9]$/;

/** A nominee's contact: an email or a phone number. */
export function cleanContact(value: unknown): string | null {
  const v = cleanText(value, 254);
  if (!v) return null;
  return EMAIL_RE.test(v) || PHONE_RE.test(v) ? v : null;
}

/** "98765 43210" → "•••••• 3210", for showing a phone number back without printing it whole. */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `•••••• ${digits.slice(-4)}`;
}

/** Service providers that process personal data for us (DPDP Act s.8(2)); shown in the data summary. */
export const PROCESSORS: { name: string; purpose: string }[] = [
  { name: 'Render', purpose: 'Our servers' },
  { name: 'Supabase', purpose: 'Our database, in India (Mumbai)' },
  { name: 'Upstash', purpose: 'Short-lived data for sign-in security, usage limits and sending emails' },
  { name: 'GitHub', purpose: 'Nightly encrypted database backups, deleted after 14 days' },
  { name: 'Google Gemini, Groq, Mistral', purpose: 'AI for Regent chat, voice entries and imported statements' },
  { name: 'Sarvam AI, Groq, Google Gemini', purpose: 'Turning a voice entry into text when your phone can’t' },
  { name: 'Cloudinary', purpose: 'Profile photos and screenshots in bug reports' },
  { name: 'Brevo, Gmail', purpose: 'Emails: verification, password reset, notices and updates' },
  { name: 'Expo, Firebase Cloud Messaging', purpose: 'Push notifications' },
  { name: 'Google Sign-In, Google Play', purpose: 'Sign-in, install source and app integrity' },
  { name: 'Cloudflare Turnstile', purpose: 'Bot protection at sign-in' },
];

/** Records counted in the data summary: table, label, and the user id column. */
export const SUMMARY_TABLES: { key: string; label: string; table: string; column: string }[] = [
  { key: 'transactions', label: 'Transactions', table: 'finance.transactions', column: 'user_id' },
  { key: 'income', label: 'Income records', table: 'finance.income_records', column: 'user_id' },
  { key: 'accounts', label: 'Bank accounts', table: 'core.bank_profiles', column: 'user_id' },
  { key: 'budgets', label: 'Budgets', table: 'finance.budget_declarations', column: 'user_id' },
  { key: 'goals', label: 'Savings goals', table: 'wealth.savings_goals', column: 'user_id' },
  { key: 'pf', label: 'PF account entries', table: 'wealth.pf_entries', column: 'user_id' },
  { key: 'assets', label: 'Assets', table: 'wealth.assets', column: 'user_id' },
  { key: 'liabilities', label: 'Loans and liabilities', table: 'wealth.liabilities', column: 'user_id' },
  { key: 'chats', label: 'Regent chat conversations', table: 'core.chat_threads', column: 'user_id' },
  { key: 'ledgers', label: 'People you split with', table: 'core.peer_ledgers', column: 'user_id' },
  { key: 'notifications', label: 'Notifications', table: 'core.notifications', column: 'user_id' },
  { key: 'feedback', label: 'Feedback and bug reports', table: 'core.feedback', column: 'user_id' },
];

export const RETENTION_LINES: string[] = [
  'Your data is kept while your account is open.',
  'Transactions you delete are erased from our servers after 30 days, or within 60 days if they came from a bank SMS or payment app notification.',
  'When you delete your account, it and its data are erased after 7 days.',
  'Security logs (sign-ins and account changes) are kept for one year, without your email or IP address.',
];

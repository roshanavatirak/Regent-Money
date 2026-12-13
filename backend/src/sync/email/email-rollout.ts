import { createHash } from 'crypto';

/**
 * Gradual launch of email reading (docs/plans/email-reading.md, Phase 5), set in Render's
 * environment with no app release:
 *
 *  - EMAIL_READING_ROLLOUT_PERCENT: 0–100, share of users who may connect a mailbox (default 0).
 *    Each user falls in a fixed bucket, so raising the number only ever adds people.
 *  - EMAIL_READING_PROVIDERS: which mailboxes may be connected, "gmail,outlook" by default.
 *    Drop gmail while Google's verification is pending, or either one if it misbehaves.
 *
 * Admins can always connect, to test. Someone who already has a mailbox keeps it whatever the
 * percentage: lowering it stops new connections, never reading. Pausing reading for everyone
 * is EMAIL_READING_PROVIDERS="" (existing mailboxes then stop being read: see `canRead`).
 */
export type PhoneProvider = 'gmail' | 'outlook';
const ALL_PROVIDERS: PhoneProvider[] = ['gmail', 'outlook'];
const STAFF = new Set(['admin', 'superadmin']);

/** 0–99, fixed for a user. */
export function rolloutBucket(userId: string): number {
  return createHash('sha256').update(`email-reading:${userId}`).digest().readUInt32BE(0) % 100;
}

export function parsePercent(value: string | undefined): number {
  const n = Number((value ?? '').trim());
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.floor(n))) : 0;
}

export function parseProviders(value: string | undefined): PhoneProvider[] {
  if (value === undefined) return [...ALL_PROVIDERS];
  const want = value.split(',').map((p) => p.trim().toLowerCase());
  return ALL_PROVIDERS.filter((p) => want.includes(p));
}

export interface EmailAvailability {
  /** Whether the app shows Settings → Bank emails. */
  available: boolean;
  /** Mailboxes this user may connect now. */
  providers: PhoneProvider[];
}

export function emailAvailability(input: {
  userId: string;
  role?: string | null;
  hasMailbox: boolean;
  percent: number;
  providers: PhoneProvider[];
}): EmailAvailability {
  const inRollout = STAFF.has(String(input.role || '')) || rolloutBucket(input.userId) < input.percent;
  if (inRollout) return { available: input.providers.length > 0 || input.hasMailbox, providers: input.providers };
  // Outside the rollout: an existing mailbox stays visible so it can be paused or disconnected
  return { available: input.hasMailbox, providers: [] };
}

/** The providers switched on in Render's environment. */
export function providersFromEnv(env: NodeJS.ProcessEnv = process.env): PhoneProvider[] {
  return parseProviders(env.EMAIL_READING_PROVIDERS);
}

/** Whether rows from this provider are still accepted (reading switched off for everyone otherwise). */
export function canRead(provider: string, providers: PhoneProvider[]): boolean {
  return (providers as string[]).includes(provider);
}

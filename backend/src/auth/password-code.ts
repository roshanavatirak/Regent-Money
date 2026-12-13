// Email codes for setting or changing a password from Settings (signed in).
//
// Flow: send a 6-digit code to the account email -> the app sends it back -> a one-time
// "ticket" (10 minutes) -> the app sends the ticket with the new password.
//
// Limits, per account (they also protect the free plan's daily email quota):
//   - at least CODE_GAP_SECONDS between two codes
//   - at most CODES_PER_DAY codes in a day (counted from the day's first code)
//   - CODE_MAX_TRIES wrong tries burn the code
// Codes are stored hashed and only the newest one works.
//
// Kept free of Nest so it can be tested with a fake Redis (password-code.spec.ts).
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';

export const CODE_TTL_SECONDS = 10 * 60;
export const CODE_GAP_SECONDS = 60;
export const CODES_PER_DAY = 5;
export const CODE_MAX_TRIES = 5;
export const TICKET_TTL_SECONDS = 10 * 60;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
const DAY_SECONDS = 24 * 60 * 60;

const codeKey = (userId: string) => `pwd_code:${userId}`;
const triesKey = (userId: string) => `pwd_code_tries:${userId}`;
const gapKey = (userId: string) => `pwd_code_gap:${userId}`;
const dayKey = (userId: string) => `pwd_code_day:${userId}`;
const ticketKey = (ticket: string) => `pwd_ticket:${ticket}`;

export interface RedisCommander {
  executeCommand(command: (string | number)[]): Promise<any>;
}

export type CodeSlot =
  | { allowed: true }
  | { allowed: false; reason: 'too_soon' | 'daily_cap' | 'unavailable'; retryAfterSeconds: number };

/**
 * Claims one code email for this account, or says why not. Unlike the reset-link limit this one
 * fails closed when Redis can't be reached: the code itself lives in Redis, so it couldn't be
 * checked anyway.
 */
export async function claimCodeSlot(redis: RedisCommander, userId: string): Promise<CodeSlot> {
  const dayTtl = await redis.executeCommand(['TTL', dayKey(userId)]);
  if (dayTtl === null || dayTtl === undefined) return { allowed: false, reason: 'unavailable', retryAfterSeconds: 30 };

  const dayLeft = (fallback: number) => (Number(dayTtl) > 0 ? Number(dayTtl) : fallback);
  const sent = Number(await redis.executeCommand(['GET', dayKey(userId)])) || 0;
  if (sent >= CODES_PER_DAY) return { allowed: false, reason: 'daily_cap', retryAfterSeconds: dayLeft(DAY_SECONDS) };

  // SET NX is atomic: of two requests at the same moment only one gets through
  const gap = await redis.executeCommand(['SET', gapKey(userId), '1', 'EX', CODE_GAP_SECONDS, 'NX']);
  if (gap !== 'OK') {
    const left = Number(await redis.executeCommand(['TTL', gapKey(userId)]));
    return { allowed: false, reason: 'too_soon', retryAfterSeconds: left > 0 ? left : CODE_GAP_SECONDS };
  }

  const count = Number(await redis.executeCommand(['INCR', dayKey(userId)]));
  if (count === 1) await redis.executeCommand(['EXPIRE', dayKey(userId), DAY_SECONDS]);
  if (count > CODES_PER_DAY) {
    const left = Number(await redis.executeCommand(['TTL', dayKey(userId)]));
    return { allowed: false, reason: 'daily_cap', retryAfterSeconds: left > 0 ? left : DAY_SECONDS };
  }
  return { allowed: true };
}

/** A random 6-digit code, leading zeros kept. */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Keyed hash of a code, tied to the account, so a stored hash is useless on its own. */
export function hashCode(code: string, userId: string, secret: string): string {
  return createHmac('sha256', secret).update(`pwd-code:${userId}:${code}`).digest('hex');
}

/** Saves a new code (the previous one stops working) and resets the wrong-try count. */
export async function storeCode(redis: RedisCommander, userId: string, codeHash: string): Promise<boolean> {
  const ok = await redis.executeCommand(['SET', codeKey(userId), codeHash, 'EX', CODE_TTL_SECONDS]);
  await redis.executeCommand(['DEL', triesKey(userId)]);
  return ok === 'OK';
}

export type CodeCheck =
  | { ok: true }
  | { ok: false; reason: 'wrong'; triesLeft: number }
  | { ok: false; reason: 'expired' | 'unavailable' };

/** Checks a code. Right: the code is used up. Wrong CODE_MAX_TRIES times: the code is burnt. */
export async function checkCode(redis: RedisCommander, userId: string, givenHash: string): Promise<CodeCheck> {
  const stored = await redis.executeCommand(['GET', codeKey(userId)]);
  if (stored === undefined) return { ok: false, reason: 'unavailable' };
  if (typeof stored !== 'string' || !stored) {
    // GET answers null both for "no code" and "Redis unreachable": TTL tells them apart
    const ttl = await redis.executeCommand(['TTL', codeKey(userId)]);
    return { ok: false, reason: ttl === null || ttl === undefined ? 'unavailable' : 'expired' };
  }

  const tries = Number(await redis.executeCommand(['INCR', triesKey(userId)]));
  if (tries === 1) await redis.executeCommand(['EXPIRE', triesKey(userId), CODE_TTL_SECONDS]);
  if (!Number.isFinite(tries) || tries > CODE_MAX_TRIES) {
    await redis.executeCommand(['DEL', codeKey(userId)]);
    return { ok: false, reason: 'wrong', triesLeft: 0 };
  }

  const a = Buffer.from(stored, 'hex');
  const b = Buffer.from(givenHash, 'hex');
  if (a.length === b.length && a.length > 0 && timingSafeEqual(a, b)) {
    await redis.executeCommand(['DEL', codeKey(userId)]);
    await redis.executeCommand(['DEL', triesKey(userId)]);
    return { ok: true };
  }

  const triesLeft = CODE_MAX_TRIES - tries;
  if (triesLeft <= 0) await redis.executeCommand(['DEL', codeKey(userId)]);
  return { ok: false, reason: 'wrong', triesLeft: Math.max(0, triesLeft) };
}

/** One-time pass from a right code to saving the password. Null when Redis can't store it. */
export async function issueTicket(redis: RedisCommander, userId: string): Promise<string | null> {
  const ticket = randomBytes(24).toString('hex');
  const ok = await redis.executeCommand(['SET', ticketKey(ticket), userId, 'EX', TICKET_TTL_SECONDS]);
  return ok === 'OK' ? ticket : null;
}

/** Uses up a ticket. True only when it exists and belongs to this account. */
export async function useTicket(redis: RedisCommander, userId: string, ticket: unknown): Promise<boolean> {
  if (typeof ticket !== 'string' || !/^[a-f0-9]{48}$/.test(ticket)) return false;
  // GETDEL: read and delete in one step, so a ticket can't be used twice
  const owner = await redis.executeCommand(['GETDEL', ticketKey(ticket)]);
  return owner === userId;
}

/** Why a new password is refused, or null when it's fine. */
export function passwordProblem(password: unknown, email?: string | null): string | null {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) {
    return `Use at least ${PASSWORD_MIN} characters.`;
  }
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (!password.trim()) return 'Your password can’t be only spaces.';
  if (email && password.trim().toLowerCase() === email.trim().toLowerCase()) {
    return 'Your password can’t be your email address.';
  }
  return null;
}

/** "rohan.k@gmail.com" -> "r•••••k@gmail.com". */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••••';
  const local = email.slice(0, at);
  const domain = email.slice(at);
  if (local.length <= 2) return `${local[0]}•••••${domain}`;
  return `${local[0]}•••••${local[local.length - 1]}${domain}`;
}

// @nestjs/schedule ships ESM that this Jest setup can't load; the decorator isn't under test
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: { EVERY_DAY_AT_3AM: '0 3 * * *' },
}));

import { JwtService } from '@nestjs/jwt';
import {
  claimCodeSlot,
  checkCode,
  hashCode,
  issueTicket,
  maskEmail,
  newCode,
  passwordProblem,
  storeCode,
  useTicket,
  CODE_GAP_SECONDS,
  CODE_MAX_TRIES,
  CODE_TTL_SECONDS,
  CODES_PER_DAY,
  RedisCommander,
} from './password-code';
import { TokenService } from './token.service';
import { eventFor } from '../privacy/security-log';

/** Minimal Upstash-like store with a clock: SET NX, GET, GETDEL, DEL, TTL, INCR, EXPIRE. */
function fakeRedis() {
  const store = new Map<string, { value: string; expiresAt: number }>();
  let now = 0;
  let down = false;
  const live = (k: string) => {
    const e = store.get(k);
    if (e && e.expiresAt <= now) store.delete(k);
    return store.get(k);
  };
  const redis: RedisCommander = {
    async executeCommand(cmd) {
      if (down) return null;
      const [op, key, ...rest] = cmd as any[];
      switch (op) {
        case 'SET': {
          if (rest.includes('NX') && live(key)) return null;
          const ex = Number(rest[rest.indexOf('EX') + 1]);
          store.set(key, { value: String(rest[0]), expiresAt: now + ex * 1000 });
          return 'OK';
        }
        case 'GET':
          return live(key)?.value ?? null;
        case 'GETDEL': {
          const v = live(key)?.value ?? null;
          store.delete(key);
          return v;
        }
        case 'DEL':
          return store.delete(key) ? 1 : 0;
        case 'TTL': {
          const e = live(key);
          if (!e) return -2;
          return e.expiresAt === Infinity ? -1 : Math.ceil((e.expiresAt - now) / 1000);
        }
        case 'INCR': {
          const e = live(key);
          const n = (e ? Number(e.value) : 0) + 1;
          store.set(key, { value: String(n), expiresAt: e?.expiresAt ?? Infinity });
          return n;
        }
        case 'EXPIRE': {
          const e = live(key);
          if (e) e.expiresAt = now + Number(rest[0]) * 1000;
          return e ? 1 : 0;
        }
      }
      throw new Error(`unexpected ${op}`);
    },
  };
  return { redis, advance: (ms: number) => (now += ms), setDown: (v: boolean) => (down = v) };
}

const SECRET = 'test-secret';
const SEC = 1000;

describe('password code limits', () => {
  it('needs 60 s between codes', async () => {
    const { redis, advance } = fakeRedis();
    expect(await claimCodeSlot(redis, 'u1')).toEqual({ allowed: true });
    expect(await claimCodeSlot(redis, 'u1')).toEqual({ allowed: false, reason: 'too_soon', retryAfterSeconds: CODE_GAP_SECONDS });
    advance(45 * SEC);
    expect(await claimCodeSlot(redis, 'u1')).toEqual({ allowed: false, reason: 'too_soon', retryAfterSeconds: 15 });
    advance(15 * SEC);
    expect(await claimCodeSlot(redis, 'u1')).toEqual({ allowed: true });
  });

  it('allows 5 codes a day, then waits for the day to end', async () => {
    const { redis, advance } = fakeRedis();
    for (let i = 0; i < CODES_PER_DAY; i++) {
      expect(await claimCodeSlot(redis, 'u1')).toEqual({ allowed: true });
      advance(CODE_GAP_SECONDS * SEC);
    }
    expect(await claimCodeSlot(redis, 'u1')).toMatchObject({ allowed: false, reason: 'daily_cap' });
    advance(24 * 60 * 60 * SEC);
    expect(await claimCodeSlot(redis, 'u1')).toEqual({ allowed: true });
  });

  it('counts each account on its own', async () => {
    const { redis } = fakeRedis();
    expect(await claimCodeSlot(redis, 'u1')).toEqual({ allowed: true });
    expect(await claimCodeSlot(redis, 'u2')).toEqual({ allowed: true });
  });

  it('refuses when Redis is unreachable (the code could not be checked anyway)', async () => {
    const { redis, setDown } = fakeRedis();
    setDown(true);
    expect(await claimCodeSlot(redis, 'u1')).toMatchObject({ allowed: false, reason: 'unavailable' });
  });
});

describe('password code check', () => {
  const store = async (redis: RedisCommander, code: string, user = 'u1') =>
    storeCode(redis, user, hashCode(code, user, SECRET));
  const check = (redis: RedisCommander, code: string, user = 'u1') => checkCode(redis, user, hashCode(code, user, SECRET));

  it('makes 6-digit codes, leading zeros kept', () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it('accepts the right code once', async () => {
    const { redis } = fakeRedis();
    await store(redis, '012345');
    expect(await check(redis, '012345')).toEqual({ ok: true });
    expect(await check(redis, '012345')).toEqual({ ok: false, reason: 'expired' });
  });

  it('counts wrong tries and burns the code after the last one', async () => {
    const { redis } = fakeRedis();
    await store(redis, '111111');
    for (let i = 1; i < CODE_MAX_TRIES; i++) {
      expect(await check(redis, '222222')).toEqual({ ok: false, reason: 'wrong', triesLeft: CODE_MAX_TRIES - i });
    }
    expect(await check(redis, '222222')).toEqual({ ok: false, reason: 'wrong', triesLeft: 0 });
    // Burnt: even the right code no longer works
    expect(await check(redis, '111111')).toEqual({ ok: false, reason: 'expired' });
  });

  it('a right code after some wrong tries still works', async () => {
    const { redis } = fakeRedis();
    await store(redis, '111111');
    await check(redis, '999999');
    await check(redis, '999999');
    expect(await check(redis, '111111')).toEqual({ ok: true });
  });

  it('expires after 10 minutes', async () => {
    const { redis, advance } = fakeRedis();
    await store(redis, '111111');
    advance(CODE_TTL_SECONDS * SEC);
    expect(await check(redis, '111111')).toEqual({ ok: false, reason: 'expired' });
  });

  it('only the newest code works, and it gets fresh tries', async () => {
    const { redis } = fakeRedis();
    await store(redis, '111111');
    for (let i = 0; i < CODE_MAX_TRIES - 1; i++) await check(redis, '000000');
    await store(redis, '222222');
    expect(await check(redis, '111111')).toEqual({ ok: false, reason: 'wrong', triesLeft: CODE_MAX_TRIES - 1 });
    expect(await check(redis, '222222')).toEqual({ ok: true });
  });

  it("one account's code doesn't work for another", async () => {
    const { redis } = fakeRedis();
    await store(redis, '111111', 'u1');
    expect(await check(redis, '111111', 'u2')).toEqual({ ok: false, reason: 'expired' });
  });

  it('says unavailable when Redis is unreachable', async () => {
    const { redis, setDown } = fakeRedis();
    await store(redis, '111111');
    setDown(true);
    expect(await check(redis, '111111')).toEqual({ ok: false, reason: 'unavailable' });
  });
});

describe('password tickets', () => {
  it('work once, for their own account only', async () => {
    const { redis } = fakeRedis();
    const t = (await issueTicket(redis, 'u1'))!;
    expect(t).toMatch(/^[a-f0-9]{48}$/);
    expect(await useTicket(redis, 'u2', t)).toBe(false);
    const t2 = (await issueTicket(redis, 'u1'))!;
    expect(await useTicket(redis, 'u1', t2)).toBe(true);
    expect(await useTicket(redis, 'u1', t2)).toBe(false);
  });

  it('refuse junk', async () => {
    const { redis } = fakeRedis();
    expect(await useTicket(redis, 'u1', undefined)).toBe(false);
    expect(await useTicket(redis, 'u1', 'x'.repeat(48))).toBe(false);
  });
});

describe('password rules and masking', () => {
  it('needs 8 to 128 characters, not only spaces, not the email', () => {
    expect(passwordProblem('short')).toMatch(/at least 8/);
    expect(passwordProblem('x'.repeat(129))).toMatch(/at most 128/);
    expect(passwordProblem('        ')).toMatch(/only spaces/);
    expect(passwordProblem('Rohan@Gmail.com', 'rohan@gmail.com')).toMatch(/email/);
    expect(passwordProblem(12345678 as any)).toMatch(/at least 8/);
    expect(passwordProblem('Regent@2026', 'rohan@gmail.com')).toBeNull();
  });

  it('masks emails', () => {
    expect(maskEmail('rohank@gmail.com')).toBe('r•••••k@gmail.com');
    expect(maskEmail('ab@x.in')).toBe('a•••••@x.in');
    expect(maskEmail('nope')).toBe('•••••');
  });
});

describe('after a password change', () => {
  it('signing out other devices one second back still lets a session from this second through', async () => {
    const jwt = new JwtService({ secret: 'test-secret' });
    const repo: any = { update: jest.fn(async () => undefined) };
    const redis: any = { executeCommand: jest.fn(async () => null) };
    const service = new TokenService(repo, jwt, redis);
    const nowSeconds = Math.floor(Date.now() / 1000);

    await service.revokeAllForUser('u1', nowSeconds - 1);
    expect(service.isAccessDenied({ sub: 'u1', iat: nowSeconds - 1 })).toBe(true); // older devices
    expect(service.isAccessDenied({ sub: 'u1', iat: nowSeconds })).toBe(false); // this phone's new session
  });

  it('logs the three steps in the security log', () => {
    expect(eventFor('POST', '/auth/password/code')).toBe('password_code_request');
    expect(eventFor('POST', '/auth/password/code/verify')).toBe('password_code_check');
    expect(eventFor('POST', '/auth/password')).toBe('password_set');
    expect(eventFor('POST', '/auth/reset-password')).toBe('password_reset');
  });
});

describe('AuthService: set a password from Settings', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AuthService } = require('./auth.service');

  function makeService(user: Record<string, any>) {
    const { redis } = fakeRedis();
    const redisService = {
      executeCommand: redis.executeCommand,
      set: async (k: string, v: string, ttl: number) => (await redis.executeCommand(['SET', k, v, 'EX', ttl])) === 'OK',
      del: async (k: string) => (await redis.executeCommand(['DEL', k])) !== null,
    };
    const sentCodes: string[] = [];
    const mailService = {
      sendPasswordCodeEmail: jest.fn(async (_e: string, _n: string, code: string) => {
        sentCodes.push(code);
        return true;
      }),
      sendPasswordChangedEmail: jest.fn(async () => true),
    };
    const tokenService = { revokeAllForUser: jest.fn(async () => undefined) };
    const userRepository = {
      findOne: jest.fn(async () => ({ ...user })),
      save: jest.fn(async (u: any) => Object.assign(user, u)),
      query: jest.fn(async () => []),
    };
    const service = Object.create(AuthService.prototype);
    Object.assign(service, {
      userRepository,
      redisService,
      mailService,
      tokenService,
      configService: { get: () => 'test-jwt-secret' },
      logger: { warn: () => undefined, log: () => undefined },
    });
    return { service, sentCodes, mailService, tokenService, userRepository, user };
  }

  it('code -> ticket -> password: saves it, signs out other devices, sends a notice', async () => {
    const t = makeService({ id: 'u1', email: 'rohank@gmail.com', name: 'Rohan K', passwordHash: null, termsAccepted: true });

    const sent = await t.service.sendPasswordCode('u1');
    expect(sent).toEqual({ sentTo: 'r•••••k@gmail.com', expiresInSeconds: CODE_TTL_SECONDS, retryAfterSeconds: CODE_GAP_SECONDS });
    expect(t.mailService.sendPasswordCodeEmail).toHaveBeenCalledWith('rohank@gmail.com', 'Rohan K', t.sentCodes[0], 'set');

    // A second code right away is refused with a wait time
    await expect(t.service.sendPasswordCode('u1')).rejects.toMatchObject({ status: 429 });

    await expect(t.service.verifyPasswordCode('u1', '12345')).rejects.toMatchObject({ status: 400 });
    const wrong = t.sentCodes[0] === '000000' ? '000001' : '000000';
    await expect(t.service.verifyPasswordCode('u1', wrong)).rejects.toMatchObject({
      response: { code: 'CODE_WRONG', triesLeft: CODE_MAX_TRIES - 1 },
    });

    const { ticket } = await t.service.verifyPasswordCode('u1', t.sentCodes[0]);

    // A weak password doesn't use up the ticket
    await expect(t.service.savePassword('u1', ticket, 'short')).rejects.toMatchObject({ response: { code: 'PASSWORD_WEAK' } });

    const saved = await t.service.savePassword('u1', ticket, 'Regent@2026');
    expect(saved.changed).toBe(false);
    expect(t.user.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(t.tokenService.revokeAllForUser).toHaveBeenCalledWith('u1', expect.any(Number));
    expect(t.mailService.sendPasswordChangedEmail).toHaveBeenCalledWith('rohank@gmail.com', 'Rohan K', 'set');

    // The ticket is single use
    await expect(t.service.savePassword('u1', ticket, 'Another@2026')).rejects.toMatchObject({ response: { code: 'TICKET_INVALID' } });
  });

  it('a change (account already has a password) is reported as a change', async () => {
    const t = makeService({ id: 'u1', email: 'a@b.co', name: '', passwordHash: '$2b$10$existing', termsAccepted: true });
    await t.service.sendPasswordCode('u1');
    expect(t.mailService.sendPasswordCodeEmail).toHaveBeenCalledWith('a@b.co', '', t.sentCodes[0], 'change');
    const { ticket } = await t.service.verifyPasswordCode('u1', t.sentCodes[0]);
    const saved = await t.service.savePassword('u1', ticket, 'Regent@2026');
    expect(saved.changed).toBe(true);
    expect(t.mailService.sendPasswordChangedEmail).toHaveBeenCalledWith('a@b.co', '', 'changed');
  });

  it('a failed email is reported, not hidden', async () => {
    const t = makeService({ id: 'u1', email: 'a@b.co', passwordHash: null });
    t.mailService.sendPasswordCodeEmail.mockResolvedValueOnce(false);
    await expect(t.service.sendPasswordCode('u1')).rejects.toMatchObject({ status: 503, response: { code: 'EMAIL_FAILED' } });
  });
});

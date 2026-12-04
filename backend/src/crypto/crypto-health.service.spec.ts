import { randomBytes } from 'node:crypto';
import { KmsService } from './kms.service';
import { CryptoHealthService, CryptoCanaryError } from './crypto-health.service';
import { envProblems } from '../config/env.validation';

const KEY_A = 'a-master-key-that-is-longer-than-thirty-two-chars';
const KEY_B = 'another-master-key-also-longer-than-thirty-two-chars';
const USER = '11111111-2222-4333-8444-555555555555';

const withKey = (value: string | undefined) => {
  if (value === undefined) delete process.env.FIELD_MASTER_KEY;
  else process.env.FIELD_MASTER_KEY = value;
  return new KmsService();
};

const dbWith = (rows: any[] | Error) => ({
  query: jest.fn(async () => {
    if (rows instanceof Error) throw rows;
    return rows;
  }),
});

describe('Crypto canary at boot', () => {
  const before = process.env.FIELD_MASTER_KEY;
  afterAll(() => {
    if (before === undefined) delete process.env.FIELD_MASTER_KEY;
    else process.env.FIELD_MASTER_KEY = before;
  });

  it('passes when the stored user key unlocks with this master key', async () => {
    const kms = withKey(KEY_A);
    const edek = kms.rewrapDek(USER, randomBytes(32));
    const svc = new CryptoHealthService(kms, dbWith([{ user_id: USER, edek, kms_key_arn: 'x' }]) as any);
    await expect(svc.check()).resolves.toMatchObject({ ready: true, problem: null });
  });

  it('refuses to boot with the wrong master key (the stored key will not unlock)', async () => {
    const edek = withKey(KEY_A).rewrapDek(USER, randomBytes(32));
    const svc = new CryptoHealthService(withKey(KEY_B), dbWith([{ user_id: USER, edek, kms_key_arn: 'x' }]) as any);
    await expect(svc.onApplicationBootstrap()).rejects.toBeInstanceOf(CryptoCanaryError);
    expect(svc.health().ready).toBe(false);
  });

  it('refuses to boot with no master key when stored keys need one', async () => {
    const edek = withKey(KEY_A).rewrapDek(USER, randomBytes(32));
    const svc = new CryptoHealthService(withKey(undefined), dbWith([{ user_id: USER, edek, kms_key_arn: 'x' }]) as any);
    await expect(svc.check()).rejects.toBeInstanceOf(CryptoCanaryError);
  });

  it('a database outage does not stop the boot, but the server is not ready', async () => {
    const svc = new CryptoHealthService(withKey(KEY_A), dbWith(new Error('connection refused')) as any);
    const out = await svc.check();
    expect(out.ready).toBe(false);
    expect(out.problem).toMatch(/database/);
    svc.onModuleDestroy();
  });
});

describe('Required settings at boot', () => {
  const ok = { DATABASE_URL: 'postgres://u:p@h/db', JWT_SECRET: 'x'.repeat(32), FIELD_MASTER_KEY: 'y'.repeat(32) };

  it('all present: no problems', () => {
    expect(envProblems(ok)).toEqual([]);
  });

  it('a missing or short FIELD_MASTER_KEY is reported', () => {
    expect(envProblems({ ...ok, FIELD_MASTER_KEY: undefined })[0]).toMatch(/FIELD_MASTER_KEY is not set/);
    expect(envProblems({ ...ok, FIELD_MASTER_KEY: 'short' })[0]).toMatch(/FIELD_MASTER_KEY is shorter/);
  });

  it('a missing JWT_SECRET is reported (no guessable fallback)', () => {
    expect(envProblems({ ...ok, JWT_SECRET: '' })[0]).toMatch(/JWT_SECRET is not set/);
  });
});

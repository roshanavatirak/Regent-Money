import { canRead, emailAvailability, parsePercent, parseProviders, rolloutBucket } from './email-rollout';

describe('email reading rollout', () => {
  const users = Array.from({ length: 2000 }, (_, i) => `user-${i}`);

  it('puts each user in a fixed bucket, spread over 0–99', () => {
    expect(rolloutBucket('abc')).toBe(rolloutBucket('abc'));
    const buckets = users.map(rolloutBucket);
    expect(Math.min(...buckets)).toBe(0);
    expect(Math.max(...buckets)).toBe(99);
    const inTen = buckets.filter((b) => b < 10).length / users.length;
    expect(inTen).toBeGreaterThan(0.07);
    expect(inTen).toBeLessThan(0.13);
  });

  it('only adds people as the percentage rises', () => {
    const at = (percent: number) =>
      new Set(users.filter((userId) => emailAvailability({ userId, hasMailbox: false, percent, providers: ['gmail'] }).available));
    const ten = at(10);
    const fifty = at(50);
    for (const u of ten) expect(fifty.has(u)).toBe(true);
    expect(at(0).size).toBe(0);
    expect(at(100).size).toBe(users.length);
  });

  it('always lets admins in, and keeps an existing mailbox visible outside the rollout', () => {
    expect(emailAvailability({ userId: 'x', role: 'admin', hasMailbox: false, percent: 0, providers: ['outlook'] })).toEqual({
      available: true,
      providers: ['outlook'],
    });
    expect(emailAvailability({ userId: 'x', role: 'user', hasMailbox: true, percent: 0, providers: ['gmail', 'outlook'] })).toEqual({
      available: true,
      providers: [],
    });
    expect(emailAvailability({ userId: 'x', hasMailbox: false, percent: 100, providers: [] }).available).toBe(false);
  });

  it('reads the environment safely', () => {
    expect(parsePercent(undefined)).toBe(0);
    expect(parsePercent('25')).toBe(25);
    expect(parsePercent('250')).toBe(100);
    expect(parsePercent('-3')).toBe(0);
    expect(parsePercent('abc')).toBe(0);
    expect(parseProviders(undefined)).toEqual(['gmail', 'outlook']);
    expect(parseProviders('Outlook')).toEqual(['outlook']);
    expect(parseProviders('')).toEqual([]);
    expect(parseProviders('gmail, forward')).toEqual(['gmail']);
    expect(canRead('gmail', ['gmail'])).toBe(true);
    expect(canRead('outlook', ['gmail'])).toBe(false);
  });
});

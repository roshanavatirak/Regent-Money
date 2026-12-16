// The scheduler package ships ES modules Jest can't load; the decorators aren't needed here
jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, Interval: () => () => undefined, CronExpression: {} }));

import { AuthService } from '../auth/auth.service';
import { ConsentService } from './consent.service';

const agreed = { ageConfirmed: true, termsVersion: '2.5', privacyVersion: '2.10' };

function setup(query: jest.Mock) {
  const consent = new ConsentService({ query } as any);
  (consent as any).logger = { error: jest.fn() };
  const svc: any = Object.create(AuthService.prototype);
  svc.consent = consent;
  svc.userRepository = { findOne: jest.fn(async () => ({ id: 'u1' })), save: jest.fn(async (u: any) => u) };
  svc.redisService = { del: jest.fn(async () => true) };
  return { svc, consent };
}

describe('saving and reading the agreed versions', () => {
  it('a failed read leaves the fields out, so the app does not ask again', async () => {
    const { consent } = setup(jest.fn().mockRejectedValue(new Error('timeout')));
    expect(await consent.fieldsFor('u1')).toEqual({});
  });

  it('someone who really never agreed still reads as null', async () => {
    const { consent } = setup(jest.fn().mockResolvedValue([{ terms_version: null, privacy_version: null, age_confirmed_at: null }]));
    expect(await consent.fieldsFor('u1')).toEqual({ termsVersion: null, privacyVersion: null, ageConfirmedAt: null });
  });

  it('accept-terms fails when the versions could not be saved', async () => {
    const { svc } = setup(jest.fn(async (sql: string) => {
      if (sql.includes('UPDATE core.users')) throw new Error('timeout');
      return [];
    }));
    await expect(svc.acceptTerms('u1', agreed)).rejects.toMatchObject({ status: 503 });
  });

  it('accept-terms returns the saved versions', async () => {
    const { svc } = setup(jest.fn(async (sql: string) =>
      sql.includes('SELECT terms_version') ? [{ terms_version: '2.5', privacy_version: '2.10', age_confirmed_at: '5' }] : []));
    await expect(svc.acceptTerms('u1', agreed)).resolves.toMatchObject({ success: true, termsVersion: '2.5', privacyVersion: '2.10', ageConfirmedAt: 5 });
  });
});

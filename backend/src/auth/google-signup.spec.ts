// The scheduler package ships ES modules Jest can't load; the decorators aren't needed here
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  Interval: () => () => undefined,
  CronExpression: new Proxy({}, { get: () => '0 0 * * *' }),
}));

import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { ConsentService } from '../privacy/consent.service';

/** Google sign-up: no account until mobile, date of birth (18+) and consent are given. */
describe('AuthService Google sign-up', () => {
  const jwt = new JwtService({ secret: 'test-secret' });
  const dobYearsAgo = (years: number, extraDays = 0) => {
    const d = new Date();
    d.setUTCFullYear(d.getUTCFullYear() - years);
    d.setUTCDate(d.getUTCDate() + extraDays);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  };

  const make = (existing: any[] = []) => {
    const saved: any[] = [];
    const svc: any = Object.create(AuthService.prototype);
    svc.jwtService = jwt;
    svc.configService = { get: () => 'test-secret' };
    svc.consent = Object.assign(Object.create(ConsentService.prototype), {
      recordAccept: jest.fn(async () => undefined),
      fieldsFor: jest.fn(async () => ({ termsVersion: '2.4', privacyVersion: '2.8', ageConfirmedAt: 1 })),
    });
    svc.welcomeEmails = { schedule: jest.fn(async () => undefined) };
    svc.userRepository = {
      findOne: jest.fn(async ({ where }: any) => {
        const ors = Array.isArray(where) ? where : [where];
        return existing.find((u) => ors.some((w: any) => (w.email && u.email === w.email) || (w.phone && u.phone === w.phone))) || null;
      }),
      create: (u: any) => u,
      save: jest.fn(async (u: any) => {
        saved.push(u);
        return u;
      }),
    };
    return { svc: svc as AuthService, saved };
  };

  const tokenFor = (email: string) =>
    jwt.sign({ purpose: 'google_signup', email, name: 'Asha Rao', avatarUrl: '' }, { secret: 'test-secret:google-signup', expiresIn: '30m' });

  const consent = { termsVersion: '2.4', privacyVersion: '2.8', appVersion: '1.0.70', language: 'en' };

  it('creates the account with Terms accepted, the date of birth and the consent record', async () => {
    const { svc, saved } = make();
    const res: any = await svc.completeGoogleSignup({ signupToken: tokenFor('asha@example.com'), phone: '+919876543210', dob: dobYearsAgo(25), ...consent });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ email: 'asha@example.com', phone: '+919876543210', authProvider: 'google', termsAccepted: true, isVerified: true });
    expect(saved[0].dob).toBe(dobYearsAgo(25));
    expect((svc as any).consent.recordAccept).toHaveBeenCalledWith(saved[0].id, expect.objectContaining({ ageConfirmed: true, termsVersion: '2.4' }), 'google_signup', expect.any(Number));
    expect(res.accessToken).toBeTruthy();
    expect(res.profile.termsAccepted).toBe(true);
  });

  it('refuses anyone under 18, even by one day', async () => {
    const { svc, saved } = make();
    await expect(
      svc.completeGoogleSignup({ signupToken: tokenFor('teen@example.com'), phone: '+919876543210', dob: dobYearsAgo(18, 1), ...consent }),
    ).rejects.toThrow('aged 18 and over');
    expect(saved).toHaveLength(0);
  });

  it('accepts someone who turns 18 today', async () => {
    const { svc, saved } = make();
    await svc.completeGoogleSignup({ signupToken: tokenFor('new18@example.com'), phone: '+919876543211', dob: dobYearsAgo(18), ...consent });
    expect(saved).toHaveLength(1);
  });

  it('needs a date of birth and a valid sign-up token', async () => {
    const { svc } = make();
    await expect(svc.completeGoogleSignup({ signupToken: tokenFor('a@example.com'), phone: '+919876543210', ...consent })).rejects.toThrow('date of birth');
    // A token signed with the session secret (or anything else) is refused
    const forged = jwt.sign({ purpose: 'google_signup', email: 'a@example.com' }, { secret: 'test-secret' });
    await expect(svc.completeGoogleSignup({ signupToken: forged, phone: '+919876543210', dob: dobYearsAgo(30), ...consent })).rejects.toThrow('Continue with Google again');
  });

  it('refuses a phone number or email that is already registered', async () => {
    const { svc } = make([{ email: 'taken@example.com', phone: '+911111111111' }]);
    await expect(
      svc.completeGoogleSignup({ signupToken: tokenFor('new@example.com'), phone: '+911111111111', dob: dobYearsAgo(30), ...consent }),
    ).rejects.toThrow('phone number is already registered');
    await expect(
      svc.completeGoogleSignup({ signupToken: tokenFor('taken@example.com'), phone: '+912222222222', dob: dobYearsAgo(30), ...consent }),
    ).rejects.toThrow('already has an account');
  });
});

// The scheduler package ships ES modules Jest can't load; the decorators aren't needed here
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  Interval: () => () => undefined,
  CronExpression: new Proxy({}, { get: () => '0 0 * * *' }),
}));

import { AuthService } from './auth.service';

/** Sign-up step check: "already registered" on the step where the email or number was typed. */
describe('AuthService.checkSignupField', () => {
  const make = (existing: Array<{ email?: string; phone?: string }>) => {
    const svc: any = Object.create(AuthService.prototype);
    svc.userRepository = {
      findOne: jest.fn(async ({ where }: any) =>
        existing.find((u) => (where.email ? u.email === where.email : u.phone === where.phone)) ? { id: 'u1' } : null,
      ),
    };
    return svc as AuthService;
  };

  it('says a registered phone number is taken, with the same words as sign-up', async () => {
    const svc = make([{ phone: '+919876543210' }]);
    expect(await svc.checkSignupField({ phone: '+919876543210' })).toEqual({
      field: 'phone',
      message: 'This phone number is already registered.',
    });
    expect(await svc.checkSignupField({ phone: '+919999999999' })).toBeNull();
  });

  it('checks emails case-insensitively and rejects a malformed one', async () => {
    const svc = make([{ email: 'asha@example.com' }]);
    expect(await svc.checkSignupField({ email: ' Asha@Example.com ' })).toEqual({
      field: 'email',
      message: 'This email is already registered. Please log in.',
    });
    expect(await svc.checkSignupField({ email: 'not-an-email' })).toEqual({ field: 'email', message: 'Enter a valid email address.' });
    expect(await svc.checkSignupField({ email: 'new@example.com' })).toBeNull();
  });

  it('needs a value to check', async () => {
    await expect(make([]).checkSignupField({})).rejects.toThrow('Phone number is required.');
  });
});

jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));

import { AuthService } from './auth.service';

// Only clearPushTokenOnLogout is exercised, so the other dependencies are left empty.
function makeService(update: jest.Mock) {
  const service = Object.create(AuthService.prototype) as AuthService;
  (service as any).userRepository = { update };
  return service;
}

describe('AuthService.clearPushTokenOnLogout', () => {
  it("clears the account's token only when it is still this phone's token", async () => {
    const update = jest.fn().mockResolvedValue({ affected: 1 });
    await makeService(update).clearPushTokenOnLogout('user_a', 'ExponentPushToken[phone1]');
    expect(update).toHaveBeenCalledWith({ id: 'user_a', pushToken: 'ExponentPushToken[phone1]' }, { pushToken: null });
  });

  it('does nothing when the app did not send a token (older versions)', async () => {
    const update = jest.fn();
    await makeService(update).clearPushTokenOnLogout('user_a', undefined);
    await makeService(update).clearPushTokenOnLogout('user_a', '');
    await makeService(update).clearPushTokenOnLogout('user_a', 42 as any);
    expect(update).not.toHaveBeenCalled();
  });
});

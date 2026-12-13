import assert from 'node:assert';
import { test } from 'node:test';
import {
  canSavePassword,
  cleanCode,
  formatCountdown,
  formatWait,
  maskEmail,
  passwordProblem,
  passwordRowCopy,
  shortDate,
} from './passwordForm.ts';

test('password needs 8 characters and can not be the email', () => {
  assert.strictEqual(passwordProblem('short'), 'Use at least 8 characters.');
  assert.strictEqual(passwordProblem('        '), 'Your password can’t be only spaces.');
  assert.strictEqual(passwordProblem('Rohan@Gmail.com', 'rohan@gmail.com'), 'Your password can’t be your email address.');
  assert.strictEqual(passwordProblem('x'.repeat(129)), 'Use at most 128 characters.');
  assert.strictEqual(passwordProblem('good pass 1', 'rohan@gmail.com'), null);
});

test('save needs a good password and a matching confirm', () => {
  assert.strictEqual(canSavePassword('goodpass1', 'goodpass1'), true);
  assert.strictEqual(canSavePassword('goodpass1', 'goodpass2'), false);
  assert.strictEqual(canSavePassword('short', 'short'), false);
});

test('code keeps digits only, at most 6', () => {
  assert.strictEqual(cleanCode('849 084'), '849084');
  assert.strictEqual(cleanCode('Code: 049084 (10 min)'), '049084');
  assert.strictEqual(cleanCode('12a'), '12');
});

test('countdown and long waits', () => {
  assert.strictEqual(formatCountdown(42), '0:42');
  assert.strictEqual(formatCountdown(75), '1:15');
  assert.strictEqual(formatCountdown(-3), '0:00');
  assert.strictEqual(formatWait(59), '0:59');
  assert.strictEqual(formatWait(3600), '1 hour');
  assert.strictEqual(formatWait(5 * 3600 + 1), '6 hours');
});

test('Settings row: set vs change', () => {
  const now = new Date(2026, 11, 8).getTime();
  assert.deepStrictEqual(passwordRowCopy({ hasPassword: false }, now), {
    title: 'Set a password',
    subtitle: 'Also log in with email and password',
    isNew: true,
  });
  assert.deepStrictEqual(
    passwordRowCopy({ hasPassword: true, passwordChangedAt: new Date(2026, 10, 12).getTime(), authProvider: 'google' }, now),
    { title: 'Change password', subtitle: 'Last changed 12 Nov · Google sign-in still works', isNew: false },
  );
  assert.strictEqual(passwordRowCopy({ hasPassword: true, authProvider: 'local' }, now).subtitle, 'Email and password');
  assert.strictEqual(passwordRowCopy(null, now).title, 'Set a password');
});

test('short date adds the year only for other years', () => {
  const now = new Date(2026, 11, 8).getTime();
  assert.strictEqual(shortDate(new Date(2026, 0, 3).getTime(), now), '3 Jan');
  assert.strictEqual(shortDate(new Date(2025, 4, 20).getTime(), now), '20 May 2025');
});

test('masked email matches the server', () => {
  assert.strictEqual(maskEmail('rohan.k@gmail.com'), 'r•••••k@gmail.com');
  assert.strictEqual(maskEmail('ab@x.in'), 'a•••••@x.in');
  assert.strictEqual(maskEmail(null), '');
});

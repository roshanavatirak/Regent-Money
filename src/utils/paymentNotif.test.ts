import assert from 'node:assert';
import { test } from 'node:test';
import { parseRate, sortSources } from './paymentNotif.ts';

test('sortSources puts installed apps first, then by name', () => {
  const out = sortSources([
    { appName: 'Paytm', installed: false },
    { appName: 'PhonePe', installed: true },
    { appName: 'BHIM', installed: false },
    { appName: 'Google Pay', installed: true },
  ]);
  assert.deepStrictEqual(out.map((s) => s.appName), ['Google Pay', 'PhonePe', 'BHIM', 'Paytm']);
});

test('sortSources does not mutate its input', () => {
  const input = [{ appName: 'B', installed: false }, { appName: 'A', installed: true }];
  sortSources(input);
  assert.strictEqual(input[0].appName, 'B');
});

test('parseRate counts parsed and unreadable, ignoring promos and duplicates', () => {
  const r = parseRate({
    'com.phonepe.app': { parsed: 5, promo: 9, duplicate: 2, no_amount: 1 },
    'net.one97.paytm': { parsed: 2, no_direction: 3, request: 1 },
    'com.msf.kbank.mobile': { no_transaction: 1, otp: 4 },
  });
  assert.deepStrictEqual(r, { parsed: 7, missed: 5 });
});

test('parseRate on empty stats', () => {
  assert.deepStrictEqual(parseRate({}), { parsed: 0, missed: 0 });
});

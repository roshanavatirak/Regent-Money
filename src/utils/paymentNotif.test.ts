import assert from 'node:assert';
import { test } from 'node:test';
import { joinTwoApps, parseRate, sortSources } from './paymentNotif.ts';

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

const T0 = 1_797_000_000_000;
const paytm = { id: 'p', pkg: 'net.one97.paytm', app: 'Paytm', postTime: T0, amount: 2000, type: 'credit', merchant: 'Kartik Gopal Avatirak', accountSuffix: 'XXXX', referenceId: null };
const kotak = { ...paytm, id: 'k', pkg: 'com.kotak811', app: 'Kotak 811', postTime: T0 + 20_000, merchant: 'KARTIK GOPAL AVATIRAK', accountSuffix: '1234' };

test('joinTwoApps shows one payment announced by two apps once', () => {
  const out = joinTwoApps([kotak, paytm]);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].app, 'Paytm, Kotak 811');
  assert.strictEqual(joinTwoApps([{ ...kotak, merchant: 'Credits' }, paytm])[0].merchant, 'Kartik Gopal Avatirak');
});

test('joinTwoApps keeps different payments apart, newest first', () => {
  const apart = (over: object) => joinTwoApps([{ ...kotak, ...over }, paytm]).map((t) => t.id);
  assert.deepStrictEqual(apart({ pkg: paytm.pkg }), ['k', 'p']);
  assert.deepStrictEqual(apart({ amount: 2001 }), ['k', 'p']);
  assert.deepStrictEqual(apart({ type: 'debit' }), ['k', 'p']);
  assert.deepStrictEqual(apart({ merchant: 'Neha Sharma' }), ['k', 'p']);
  assert.deepStrictEqual(apart({ postTime: T0 + 121_000 }), ['k', 'p']);
  const later = (t: typeof paytm, s: string) => ({ ...t, id: t.id + s, postTime: t.postTime + 60_000 });
  assert.strictEqual(joinTwoApps([later(kotak, '2'), later(paytm, '2'), kotak, paytm]).length, 2);
});

test('parseRate on empty stats', () => {
  assert.deepStrictEqual(parseRate({}), { parsed: 0, missed: 0 });
});

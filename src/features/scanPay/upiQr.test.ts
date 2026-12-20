import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayUri, cleanAmount, initials, parseUpiQr, payeeFromVpa } from './upiQr.ts';

test('reads a shop QR', () => {
  const p = parseUpiQr('upi://pay?pa=SharmaStore@okaxis&pn=Sharma%20General%20Store&mc=5411&tr=ORD123&cu=INR');
  assert.ok(p);
  assert.equal(p.vpa, 'sharmastore@okaxis');
  assert.equal(p.name, 'Sharma General Store');
  assert.equal(p.merchant, true);
  assert.equal(p.fixedAmount, null);
});

test('a person QR without a name uses the UPI ID', () => {
  const p = parseUpiQr('UPI://PAY?pa=rohit.c@okhdfcbank');
  assert.ok(p);
  assert.equal(p.name, 'rohit.c');
  assert.equal(p.merchant, false);
});

test('a bill QR fixes the amount', () => {
  assert.equal(parseUpiQr('upi://pay?pa=a1@ybl&am=450.00')?.fixedAmount, 450);
});

test('refuses what is not a UPI payment', () => {
  for (const t of ['https://example.com', 'upi://pay?pn=x', 'upi://pay?pa=not-an-id', 'upi://pay?pa=a1@ybl&cu=USD', '', null]) {
    assert.equal(parseUpiQr(t as any), null, String(t));
  }
});

test('the pay link keeps the merchant fields and adds amount and INR', () => {
  const p = parseUpiQr('upi://pay?pa=shop@okaxis&pn=Shop&mc=5411&tr=ORD1&am=1')!;
  const free = { ...p, fixedAmount: null, params: p.params.filter(([k]) => k !== 'am') };
  assert.equal(buildPayUri(free, 450, 'milk'), 'upi://pay?pa=shop%40okaxis&pn=Shop&mc=5411&tr=ORD1&am=450.00&cu=INR&tn=milk');
  // A fixed amount stays as the QR set it
  assert.equal(buildPayUri(p, 999), 'upi://pay?pa=shop%40okaxis&pn=Shop&mc=5411&tr=ORD1&am=1&cu=INR');
});

test('a typed UPI ID', () => {
  assert.equal(payeeFromVpa(' Rohit@ybl ')?.vpa, 'rohit@ybl');
  assert.equal(payeeFromVpa('rohit'), null);
  assert.equal(buildPayUri(payeeFromVpa('rohit@ybl')!, 50), 'upi://pay?pa=rohit%40ybl&pn=rohit&am=50.00&cu=INR');
});

test('amounts and initials', () => {
  assert.equal(cleanAmount('1,250.505'), 1250.51);
  assert.equal(cleanAmount('0'), null);
  assert.equal(cleanAmount('abc'), null);
  assert.equal(initials('Sharma General Store'), 'SG');
  assert.equal(initials('rohit.c'), 'RC');
});

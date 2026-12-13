import assert from 'node:assert';
import fs from 'node:fs';
import { test } from 'node:test';
import { EMAIL_SENDERS } from '../../../backend/src/sync/email/email-senders.ts';
import { htmlToText } from '../emailParser';
import { BUILT_IN_SENDERS, cleanIngestItem, cleanMerchant, isPersonalMailDomain, sensitiveEmailReason, trustedSenders } from './emailPrivacy';
import { cleanEmailMerchant } from '../../../backend/src/sync/email/email-privacy.util.ts';

const { cases } = JSON.parse(fs.readFileSync(new URL('../__fixtures__/email-cases.json', import.meta.url), 'utf8'));

/* 1. Trusted senders ------------------------------------------------------------------------ */

test('built-in bank list matches the server list', () => {
  assert.deepStrictEqual(BUILT_IN_SENDERS, EMAIL_SENDERS);
});

test('the server list can narrow the senders but never widen them', () => {
  const hdfc = BUILT_IN_SENDERS.find((s) => s.bankName === 'HDFC')!;
  const widened = trustedSenders([
    { ...hdfc, domains: [...hdfc.domains, 'gmail.com', 'evil.example'] },
    { bankName: 'Not A Bank', smsSender: 'XXXXXX', domains: ['gmail.com'] },
  ]);
  assert.deepStrictEqual(widened, [hdfc]);

  const narrowed = trustedSenders([{ ...hdfc, domains: ['hdfcbank.net'] }]);
  assert.deepStrictEqual(narrowed, [{ ...hdfc, domains: ['hdfcbank.net'] }]);

  // The bank code and SMS sender always come from the app, not the server
  const renamed = trustedSenders([{ bankName: 'HDFC', smsSender: 'OTHER', domains: ['hdfcbank.net'] }]);
  assert.strictEqual(renamed[0].smsSender, 'HDFCBK');
});

test('no server list: the built-in list is used', () => {
  assert.deepStrictEqual(trustedSenders([]), BUILT_IN_SENDERS);
  assert.deepStrictEqual(trustedSenders(null), BUILT_IN_SENDERS);
});

test('personal mail domains are never bank senders', () => {
  for (const d of ['gmail.com', 'outlook.com', 'hotmail.com', 'yahoo.co.in', 'mail.yahoo.com', 'icloud.com']) {
    assert.ok(isPersonalMailDomain(d), d);
  }
  assert.ok(!isPersonalMailDomain('hdfcbank.net'));
  for (const s of BUILT_IN_SENDERS) for (const d of s.domains) assert.ok(!isPersonalMailDomain(d), d);
});

/* 2. Emails that are never parsed ----------------------------------------------------------- */

test('every real-style alert in the shared cases is allowed through', () => {
  for (const c of cases) {
    if (!c.expected) continue;
    const text = c.html ? htmlToText(c.html) : c.text;
    assert.strictEqual(sensitiveEmailReason(text), null, c.name);
  }
});

test('OTP emails are skipped whole', () => {
  for (const t of [
    '482913 is your OTP for a transaction of Rs 400 at AMAZON on your HDFC Bank Card ending 1234.',
    'Your OTP is 482913. Valid for 10 minutes.',
    'Use OTP 4829 to approve the payment of Rs.5,000 to Swiggy.',
    'One Time Password for your Kotak net banking login: 48291302',
    'Rs.400 debited from A/c XX1234. Verification code 482913 for your next request.',
    'Enter the OTP sent to your phone to complete the transaction of INR 1,200.',
  ]) {
    assert.strictEqual(sensitiveEmailReason(t), 'otp', t);
  }
});

test('safety warnings about OTPs do not skip a real alert', () => {
  const t =
    'Rs.400.00 is debited from your Kotak Bank Ac X1234 to VPA swiggy@icici on 11-12-26. Never share your OTP, PIN or password with anyone. Bank will never ask for your OTP or CVV.';
  assert.strictEqual(sensitiveEmailReason(t), null);
});

test('statements, bills and account security emails are skipped whole', () => {
  assert.strictEqual(sensitiveEmailReason('Your HDFC Bank Credit Card e-Statement for November is attached.'), 'statement');
  assert.strictEqual(sensitiveEmailReason('Total Amount Due Rs 12,400. Minimum Amount Due Rs 620. Payment Due Date 05-01-27.'), 'statement');
  assert.strictEqual(sensitiveEmailReason('Your account statement for the period 01-11-26 to 30-11-26.'), 'statement');
  assert.strictEqual(sensitiveEmailReason('Your net banking password was changed on 11-12-26.'), 'account_security');
  assert.strictEqual(sensitiveEmailReason('New login from a Chrome browser on Windows.'), 'account_security');
  assert.strictEqual(sensitiveEmailReason('Please update your KYC. Your Aadhaar number ending 1234 is linked.'), 'account_security');
  assert.strictEqual(sensitiveEmailReason('Beneficiary added: Rohit, A/c XX9876.'), 'account_security');
  assert.strictEqual(sensitiveEmailReason('Collect request of Rs 500 from rohit@okaxis.'), 'account_security');
});

test('very long emails (newsletters) are never read', () => {
  assert.strictEqual(sensitiveEmailReason('Rs 400 debited. '.repeat(2000)), 'too_long');
});

/* 3. Only clean fields leave the phone ------------------------------------------------------ */

test('merchant names lose emails, links, phone numbers and long numbers', () => {
  assert.strictEqual(cleanMerchant('SWIGGY'), 'SWIGGY');
  assert.strictEqual(cleanMerchant('Rohit Sharma rohit.s@gmail.com'), 'Rohit Sharma');
  assert.strictEqual(cleanMerchant('Call 9876543210 Store'), 'Call Store');
  assert.strictEqual(cleanMerchant('+91 98765 43210 Shop'), 'Shop');
  assert.strictEqual(cleanMerchant('AMAZON 482913'), 'AMAZON');
  assert.strictEqual(cleanMerchant('Card 4111 1111 1111 1111'), 'Card');
  assert.strictEqual(cleanMerchant('visit www.example.com now'), 'visit now');
  assert.strictEqual(cleanMerchant('7 ELEVEN'), '7 ELEVEN');
  assert.strictEqual(cleanMerchant('x'.repeat(100)).length, 60);
});

test('phone and server clean merchant names the same way', () => {
  for (const t of ['Rohit rohit.s@gmail.com', 'Call 9876543210 Store', 'AMAZON 482913', 'SWIGGY', '7 ELEVEN', 'Card 4111 1111 1111 1111']) {
    assert.strictEqual(cleanEmailMerchant(t), cleanMerchant(t), t);
  }
});

const kotak = BUILT_IN_SENDERS.find((s) => s.bankName === 'Kotak')!;
const base = {
  emailId: 'mail_0123456789abcdef',
  senderDomain: 'kotak.com',
  type: 'debit',
  amount: 400,
  merchant: 'SWIGGY',
  timestamp: 1_765_440_000_000,
  timeApprox: false,
};

test('a clean alert keeps exactly the allowed fields', () => {
  const item = cleanIngestItem(
    { ...base, accountSuffix: '1234', referenceId: '634512345678', counterpartyKey: 'VPA:swiggy@icici', kind: 'account_debit', confidence: 0.9, templateKey: 'tpl_0a1b2c3d', availableBalance: 1200.5 },
    kotak
  );
  assert.deepStrictEqual(Object.keys(item!).sort(), [
    'accountSuffix', 'amount', 'availableBalance', 'confidence', 'counterpartyKey', 'dkimPass', 'emailId', 'kind', 'merchant',
    'referenceId', 'senderDomain', 'templateKey', 'timeApprox', 'timestamp', 'type',
  ]);
  assert.strictEqual(item!.counterpartyKey, 'vpa:swiggy@icici');
  assert.strictEqual(item!.dkimPass, true);
});

test('fields with the wrong shape are dropped, never sent', () => {
  const item = cleanIngestItem(
    {
      ...base,
      accountSuffix: '123456789012',
      referenceId: 'ref with spaces',
      counterpartyKey: 'name:Rohit Sharma',
      templateKey: 'Rs 400 debited from your account',
      availableBalance: -5,
      kind: 'Dear Customer',
    } as any,
    kotak
  )!;
  for (const k of ['accountSuffix', 'referenceId', 'counterpartyKey', 'templateKey', 'availableBalance', 'kind']) {
    assert.ok(!(k in item), k);
  }
});

test('extra fields never ride along', () => {
  const item = cleanIngestItem({ ...base, subject: 'Your OTP', body: 'secret', from: 'alerts@kotak.com', html: '<p>x</p>' } as any, kotak)!;
  for (const k of ['subject', 'body', 'from', 'html', 'text']) assert.ok(!(k in item), k);
});

test('unusable alerts are not sent at all', () => {
  assert.strictEqual(cleanIngestItem({ ...base, amount: 0 }, kotak), null);
  assert.strictEqual(cleanIngestItem({ ...base, amount: NaN }, kotak), null);
  assert.strictEqual(cleanIngestItem({ ...base, type: 'otp' }, kotak), null);
  assert.strictEqual(cleanIngestItem({ ...base, emailId: 'abc' }, kotak), null);
  // An email from another bank's domain can't be filed under this bank
  assert.strictEqual(cleanIngestItem({ ...base, senderDomain: 'hdfcbank.net' }, kotak), null);
});

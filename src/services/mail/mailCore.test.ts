import assert from 'node:assert';
import { test } from 'node:test';
import {
  decodeGraphMessage,
  outlookSearch,
  afterCheck,
  backgroundInterval,
  base64UrlToBytes,
  checkFrom,
  decodeGmailMessage,
  gmailQuery,
  isCheckDue,
  isSameBank,
  resolveEmailSender,
  sendersForAccounts,
  utf8Decode,
  type EmailSender,
} from './mailCore.ts';

const SENDERS: EmailSender[] = [
  { bankName: 'Kotak', smsSender: 'KOTAKB', domains: ['kotak.com', 'kotak.bank.in'] },
  { bankName: 'SBI', smsSender: 'SBIINB', domains: ['sbi.co.in'] },
  { bankName: 'HDFC', smsSender: 'HDFCBK', domains: ['hdfcbank.net'] },
];

const b64url = (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const at = (local: string) => new Date(local).getTime();
const MIN = 60_000;

test('only the linked banks are searched', () => {
  const s = sendersForAccounts(SENDERS, ['Kotak Mahindra Bank']);
  assert.deepStrictEqual(s.map((x) => x.bankName), ['Kotak']);
  assert.strictEqual(gmailQuery(s, 1765440000999), 'from:(kotak.com OR kotak.bank.in) after:1765440000');
});

test('sender matching ignores look-alike domains', () => {
  assert.strictEqual(resolveEmailSender(SENDERS, 'Alerts <alerts@alerts.sbi.co.in>')?.bankName, 'SBI');
  assert.strictEqual(resolveEmailSender(SENDERS, 'x@kotak.com.evil.in'), null);
  assert.strictEqual(resolveEmailSender(SENDERS, 'x@notkotak.com'), null);
  assert.strictEqual(isSameBank('AU Bank', 'AU Small Finance'), true);
  assert.strictEqual(isSameBank('HDFC Bank', 'Kotak'), false);
});

test('the first check reads the chosen history, later ones overlap by an hour', () => {
  const connected = at('2026-12-11T10:00:00');
  assert.strictEqual(checkFrom(null, 30, connected), connected - 30 * 24 * 60 * MIN);
  assert.strictEqual(checkFrom(null, 0, connected), connected);
  assert.strictEqual(checkFrom(connected, 30, 0), connected - 60 * MIN);
});

test('base64url and UTF-8 decoding keep ₹ and Hindi text', () => {
  const s = 'Rs ₹400 debited — भुगतान';
  assert.strictEqual(utf8Decode(base64UrlToBytes(b64url(s))), s);
});

test('a Gmail message gives the HTML body and headers, never attachments', () => {
  const decoded = decodeGmailMessage({
    id: 'g1',
    internalDate: '1765442000000',
    payload: {
      mimeType: 'multipart/mixed',
      headers: [
        { name: 'From', value: 'Kotak <BankAlerts@kotak.com>' },
        { name: 'Message-ID', value: '<k1@kotak.com>' },
        { name: 'Authentication-Results', value: 'mx.google.com; dkim=pass header.i=@kotak.com' },
      ],
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [
            { mimeType: 'text/plain', body: { data: b64url('plain') } },
            { mimeType: 'text/html', body: { data: b64url('<p>Rs.400 debited</p>') } },
          ],
        },
        { mimeType: 'application/pdf', body: { size: 1000 } },
      ],
    },
  });
  assert.strictEqual(decoded.from, 'Kotak <BankAlerts@kotak.com>');
  assert.strictEqual(decoded.messageId, '<k1@kotak.com>');
  assert.strictEqual(decoded.html, '<p>Rs.400 debited</p>');
  assert.strictEqual(decoded.text, undefined);
  assert.strictEqual(decoded.receivedAt, 1765442000000);
  assert.deepStrictEqual(decoded.authenticationResults, ['mx.google.com; dkim=pass header.i=@kotak.com']);
});

test('background checks back off from 15 minutes to 3 hours', () => {
  assert.strictEqual(backgroundInterval(0), 15 * MIN);
  assert.strictEqual(backgroundInterval(1), 30 * MIN);
  assert.strictEqual(backgroundInterval(2), 60 * MIN);
  assert.strictEqual(backgroundInterval(4), 180 * MIN);
  assert.strictEqual(backgroundInterval(20), 180 * MIN);
});

test('when a check is due', () => {
  const noon = at('2026-12-11T12:00:00');
  const s = { lastCheckAt: noon - 20 * MIN, emptyStreak: 0 };
  assert.strictEqual(isCheckDue({ lastCheckAt: null, emptyStreak: 0 }, noon, 'background'), true);
  assert.strictEqual(isCheckDue(s, noon, 'background'), true); // 20 min > 15 min
  assert.strictEqual(isCheckDue({ ...s, emptyStreak: 1 }, noon, 'background'), false); // needs 30 min
  assert.strictEqual(isCheckDue({ lastCheckAt: noon - 30 * 1000, emptyStreak: 0 }, noon, 'open'), false);
  assert.strictEqual(isCheckDue({ lastCheckAt: noon - 2 * MIN, emptyStreak: 0 }, noon, 'open'), true);
  // At night the background waits, opening the app still checks
  const night = at('2026-12-11T23:30:00');
  assert.strictEqual(isCheckDue({ lastCheckAt: night - 5 * 60 * MIN, emptyStreak: 0 }, night, 'background'), false);
  assert.strictEqual(isCheckDue({ lastCheckAt: night - 5 * MIN, emptyStreak: 0 }, night, 'open'), true);
});

test('a payment since the last check makes a check due 10 minutes later', () => {
  const noon = at('2026-12-11T12:00:00');
  const s = { lastCheckAt: noon - 20 * MIN, emptyStreak: 4 }; // backed off to 3 h
  assert.strictEqual(isCheckDue(s, noon, 'background', noon - 5 * MIN), false); // too soon after it
  assert.strictEqual(isCheckDue(s, noon, 'background', noon - 12 * MIN), true);
  assert.strictEqual(isCheckDue(s, noon, 'background', noon - 30 * MIN), false); // before the last check
});

test('finding a bank email resets the back-off', () => {
  assert.deepStrictEqual(afterCheck({ lastCheckAt: 1, emptyStreak: 3 }, 100, true), { lastCheckAt: 100, emptyStreak: 0 });
  assert.deepStrictEqual(afterCheck({ lastCheckAt: 1, emptyStreak: 3 }, 100, false), { lastCheckAt: 100, emptyStreak: 4 });
});

test('outlookSearch asks Graph only for bank domains, from the day before', () => {
  const q = outlookSearch(
    [{ bankName: 'Kotak Mahindra Bank', smsSender: 'KOTAKB', domains: ['kotak.com', 'kotak.bank.in'] }],
    Date.UTC(2026, 11, 10, 3, 0)
  );
  assert.equal(q, '(from:kotak.com OR from:kotak.bank.in) AND received>=2026-12-09');
});

test('decodeGraphMessage keeps the body, Authentication-Results and the message id', () => {
  const d = decodeGraphMessage({
    id: 'AAMk1',
    from: { emailAddress: { address: 'Alerts@Kotak.com' } },
    internetMessageId: '<abc@kotak.com>',
    receivedDateTime: '2026-12-10T08:30:00Z',
    body: { contentType: 'html', content: '<p>Rs.400 debited</p>' },
    internetMessageHeaders: [
      { name: 'Authentication-Results', value: 'spf=pass; dkim=pass header.d=kotak.com' },
      { name: 'Subject', value: 'Alert' },
    ],
  });
  assert.equal(d.from, 'alerts@kotak.com');
  assert.equal(d.messageId, '<abc@kotak.com>');
  assert.deepEqual(d.authenticationResults, ['spf=pass; dkim=pass header.d=kotak.com']);
  assert.equal(d.receivedAt, Date.UTC(2026, 11, 10, 8, 30));
  assert.equal(d.html, '<p>Rs.400 debited</p>');
  assert.equal(d.text, undefined);
  const plain = decodeGraphMessage({ id: 'x', body: { contentType: 'text', content: 'Rs 5 credited' } });
  assert.equal(plain.text, 'Rs 5 credited');
  assert.equal(plain.messageId, 'x');
});

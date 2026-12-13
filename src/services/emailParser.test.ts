import assert from 'node:assert';
import fs from 'node:fs';
import { test } from 'node:test';
import {
  dkimPassDomains,
  emailIdOf,
  emailTimestamp,
  htmlToText,
  parseEmail,
  transactionPassage,
} from './emailParser.ts';

// Shared with backend/src/sync/email/email-parser.util.spec.ts
const { cases } = JSON.parse(
  fs.readFileSync(new URL('./__fixtures__/email-cases.json', import.meta.url), 'utf8'),
);

const ms = (local: string) => new Date(local).getTime();

test('parseEmail matches the shared email cases', () => {
  for (const c of cases) {
    const parsed = parseEmail({
      bankName: c.bankName,
      smsSender: c.smsSender,
      senderDomain: c.senderDomain,
      messageId: c.messageId,
      receivedAt: ms(c.receivedAt),
      html: c.html,
      text: c.text,
    });
    if (c.expected === null) {
      assert.strictEqual(parsed, null, c.name);
      continue;
    }
    assert.ok(parsed, c.name);
    for (const [key, want] of Object.entries(c.expected)) {
      const got = key === 'timestamp' ? parsed.timestamp : (parsed as any)[key];
      assert.deepStrictEqual(got, key === 'timestamp' ? ms(want as string) : want, `${c.name}: ${key}`);
    }
    assert.match(parsed.emailId, /^mail_[0-9a-f]{16}$/);
    assert.match(parsed.templateKey, /^tpl_[0-9a-f]{8}$/);
  }
});

test('htmlToText keeps rows on their own lines and decodes entities', () => {
  const text = htmlToText('<style>x{}</style><table><tr><td>Amount:</td><td>&#8377;&nbsp;400</td></tr><tr><td>A&amp;B</td></tr></table>');
  assert.strictEqual(text, 'Amount: ₹ 400\nA&B');
});

test('transactionPassage drops greetings, warnings and footers', () => {
  const passage = transactionPassage(
    'Dear Customer,\nRs.400.00 is debited from A/c No. XX1234. Never share your OTP.\nRegards, Bank',
  );
  assert.strictEqual(passage, 'Rs.400.00 is debited from A/c No. XX1234.');
});

test('emailTimestamp distrusts times after receipt or long before it', () => {
  const received = ms('2026-12-11T10:00:00');
  assert.deepStrictEqual(emailTimestamp('on 11-12-26 at 10:30:00', received), { timestamp: received, timeApprox: true });
  assert.deepStrictEqual(emailTimestamp('on 01-11-26 at 10:30:00', received), { timestamp: received, timeApprox: true });
  assert.deepStrictEqual(emailTimestamp('on 10-12-26 at 09:15 PM', received), {
    timestamp: ms('2026-12-10T21:15:00'),
    timeApprox: false,
  });
  assert.deepStrictEqual(emailTimestamp('on 09-Dec-2026', received), {
    timestamp: ms('2026-12-09T12:00:00'),
    timeApprox: true,
  });
});

test('emailIdOf ignores angle brackets and case', () => {
  assert.strictEqual(emailIdOf('<ABC@bank.com>'), emailIdOf('abc@bank.com'));
  assert.notStrictEqual(emailIdOf('a@bank.com'), emailIdOf('b@bank.com'));
});

test('dkimPassDomains reads only the receiving server header', () => {
  assert.deepStrictEqual(
    dkimPassDomains([
      'mx.google.com; dkim=pass header.i=@hdfcbank.net header.s=s1 header.b=abc; spf=pass; dkim=fail header.d=evil.com',
      'dkim=pass header.d=spoofed.com',
    ]),
    ['hdfcbank.net'],
  );
  assert.deepStrictEqual(dkimPassDomains(['dkim=pass (2048-bit key) header.d=kotak.com']), ['kotak.com']);
  assert.deepStrictEqual(dkimPassDomains(['spf=pass']), []);
});

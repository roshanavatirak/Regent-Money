import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { smsTemplateKey } from './smsParser.ts';

const SLICE = 'Repayment of Rs.270.4 received for the slice credit card. The amount has been credited to your card account - slice';

test('same template, other amount, date, account or reference: same key', () => {
  assert.equal(
    smsTemplateKey('AX-SLICEIT-S', SLICE),
    smsTemplateKey('JD-SLICEIT-T', SLICE.replace('270.4', '1,500.00')),
  );
  assert.equal(
    smsTemplateKey('VM-KOTAKB', 'Rs 500.00 credited to a/c XX1234 on 03-Dec-25 from rohit@okaxis. UPI Ref 123456789012'),
    smsTemplateKey('VM-KOTAKB', 'Rs 12,000 credited to a/c XX9876 on 15-Jan-26 from amit.k@ybl. UPI Ref 998877665544'),
  );
});

test('another sender or other wording: another key', () => {
  assert.notEqual(smsTemplateKey('AX-SLICEIT-S', SLICE), smsTemplateKey('AX-HDFCBK-S', SLICE));
  assert.notEqual(
    smsTemplateKey('VM-KOTAKB', 'Rs 500.00 credited to a/c XX1234'),
    smsTemplateKey('VM-KOTAKB', 'Rs 500.00 debited from a/c XX1234'),
  );
});

test('dates in any form match; words that merely contain a month name are kept', () => {
  assert.equal(smsTemplateKey('JM-SBIINB', 'debited on 01Dec25'), smsTemplateKey('JM-SBIINB', 'debited on 15Jan26'));
  assert.equal(smsTemplateKey('JM-SBIINB', 'on 3 December 2025'), smsTemplateKey('JM-SBIINB', 'on 12 March 2026'));
  assert.notEqual(smsTemplateKey('VM-KOTAKB', 'Your payment was declined'), smsTemplateKey('VM-KOTAKB', 'Your payment was approved'));
  assert.notEqual(smsTemplateKey('VM-KOTAKB', 'Your payment was declined'), smsTemplateKey('VM-KOTAKB', 'Your payment was dec'));
});

// The Kotlin and backend copies check the same keys
test('parity cases', () => {
  const cases = JSON.parse(readFileSync(new URL('./__fixtures__/sms-template-cases.json', import.meta.url), 'utf8'));
  assert.ok(cases.length >= 5);
  for (const c of cases) assert.equal(smsTemplateKey(c.sender, c.body), c.key, c.body);
});

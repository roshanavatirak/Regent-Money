import assert from 'node:assert';
import { test } from 'node:test';
import { amountClearlySaid } from './voiceLocalRead.ts';

test('an amount said with ₹ or rupees, or the only number, needs no check', () => {
  assert.equal(amountClearlySaid('स्विग्गी पर ₹400 एचडीएफसी से', 400), true);
  assert.equal(amountClearlySaid('swiggy pe 450 rupaye kharch kiye', 450), true);
  assert.equal(amountClearlySaid('chai 20', 20), true);
});

test('several numbers and none marked as money: still checked', () => {
  assert.equal(amountClearlySaid('2 chai 20', 20), false);
  assert.equal(amountClearlySaid('chai 20', 25), false);
  assert.equal(amountClearlySaid('chai', null), false);
});

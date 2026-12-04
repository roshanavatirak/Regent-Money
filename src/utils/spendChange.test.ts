import assert from 'node:assert';
import { test } from 'node:test';
import { chipCompare, spendChange } from './spendChange.ts';

test('nothing to say: no baseline, or both sides tiny', () => {
  assert.strictEqual(spendChange(5000, undefined, 'Oct'), null);
  assert.strictEqual(spendChange(120, 250, 'Oct'), null);
});

test('spending in a category that had none: New this cycle, never "vs your usual"', () => {
  assert.deepStrictEqual(spendChange(3000, 0, 'your usual'), { tone: 'neutral', full: 'New this cycle', short: 'New this cycle' });
});

test('a small baseline gives "Much more"; a tiny one next to a big amount is new', () => {
  const c = spendChange(1200, 410, 'your usual')!;
  assert.strictEqual(c.full, 'Much more than usual');
  assert.strictEqual(c.short, 'Much more');
  assert.strictEqual(spendChange(1500, 470, 'Oct')!.full, 'Much more than Oct');
  assert.strictEqual(spendChange(2775, 11, 'your usual')!.full, 'New this cycle');
  assert.strictEqual(spendChange(3536, 470, 'Oct')!.full, 'New this cycle');
});

test('close amounts read as about the same', () => {
  assert.strictEqual(spendChange(3100, 3000, 'Oct')!.full, 'About the same');
  assert.strictEqual(spendChange(10400, 10000, 'Oct')!.full, 'About the same');
});

test('real changes: percent, or × for 3 times and more', () => {
  assert.deepStrictEqual(spendChange(1500, 1000, 'Oct'), { tone: 'up', full: '▲ 50% vs Oct', short: '▲ 50% vs Oct' });
  assert.deepStrictEqual(spendChange(600, 1000, 'Sep'), { tone: 'down', full: '▼ 40% vs Sep', short: '▼ 40% vs Sep' });
  const big = spendChange(6237, 820, 'your usual')!;
  assert.strictEqual(big.full, '▲ 7.6× vs your usual');
  assert.strictEqual(big.short, '▲ 7.6×'); // fits the chip
});

test('a drop against a small baseline is still a plain percentage', () => {
  assert.strictEqual(spendChange(0, 450, 'Oct')!.full, '▼ 100% vs Oct');
});


test('chips: a short percentage tag, with the usual shown only when it adds something', () => {
  assert.deepStrictEqual(chipCompare(3548, 2260, 'your usual'), { tone: 'up', tag: '57% more', note: 'usually ₹2,260' });
  assert.deepStrictEqual(chipCompare(1500, 2000, 'Sep'), { tone: 'down', tag: '25% less', note: 'Sep ₹2,000' });
  assert.deepStrictEqual(chipCompare(6237, 1900, 'your usual'), { tone: 'up', tag: '3.3× more', note: 'usually ₹1,900' });
  assert.deepStrictEqual(chipCompare(3000, 3000, 'your usual'), { tone: 'neutral', tag: 'Same as usual', note: null });
  assert.deepStrictEqual(chipCompare(3000, 3000, 'Sep'), { tone: 'neutral', tag: 'Same as Sep', note: null });
  // A small usual: the real amount and "Much more", never a "< ₹500" threshold
  assert.deepStrictEqual(chipCompare(1200, 410, 'your usual'), { tone: 'up', tag: 'Much more', note: 'usually ₹410' });
  assert.deepStrictEqual(chipCompare(1200, 410, 'Sep'), { tone: 'up', tag: 'Much more', note: 'Sep ₹410' });
  // ...and a tiny one next to a much bigger amount now is simply new
  assert.deepStrictEqual(chipCompare(2775, 150, 'your usual'), { tone: 'neutral', tag: 'New this cycle', note: null });
  assert.deepStrictEqual(chipCompare(2775, 410, 'your usual'), { tone: 'neutral', tag: 'New this cycle', note: null });
  assert.deepStrictEqual(chipCompare(5987, 0, 'Sep'), { tone: 'neutral', tag: 'New this cycle', note: null });
  assert.strictEqual(chipCompare(200, 100, 'your usual'), null);
  assert.strictEqual(chipCompare(500, undefined, 'your usual'), null);
});

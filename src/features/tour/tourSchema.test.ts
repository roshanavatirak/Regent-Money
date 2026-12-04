import assert from 'node:assert';
import { test } from 'node:test';
import { DEFAULT_TOUR, fillText, parseTourConfig, pickSteps, type TourContext } from './tourSchema.ts';

const sms: TourContext = { bankCount: 3, smsOn: true, planOn: false, hasSpending: true, android: true };
const noSms: TourContext = { bankCount: 1, smsOn: false, planOn: false, hasSpending: false, android: true };

test('an SMS user gets all 4 default stops', () => {
  assert.deepStrictEqual(pickSteps(DEFAULT_TOUR.steps, sms).map((s) => s.id), ['networth', 'quick', 'petals', 'regent']);
});

test('without spending yet, the petals stop is left out', () => {
  assert.deepStrictEqual(pickSteps(DEFAULT_TOUR.steps, noSms).map((s) => s.id), ['networth', 'quick', 'regent']);
});

test('a new version shows only steps not seen before; replay shows them all', () => {
  const seen = new Set(['networth', 'quick', 'petals']);
  assert.deepStrictEqual(pickSteps(DEFAULT_TOUR.steps, sms, seen).map((s) => s.id), ['regent']);
  assert.strictEqual(pickSteps(DEFAULT_TOUR.steps, sms, seen, true).length, 4);
});

test('switched-off steps never show', () => {
  const steps = DEFAULT_TOUR.steps.map((s) => (s.id === 'quick' ? { ...s, enabled: false } : s));
  assert.ok(!pickSteps(steps, sms).some((s) => s.id === 'quick'));
});

test('text fills in the user’s own values and leaves unknown words alone', () => {
  assert.strictEqual(fillText('All {bankCount} banks: {netWorth} {oops}', { bankCount: '3', netWorth: '₹1,24,560' }), 'All 3 banks: ₹1,24,560 {oops}');
});

test('a server config with bad steps keeps only the good ones', () => {
  const c = parseTourConfig({
    version: 4,
    steps: [{ id: 'a', target: 'home.quick', title: 'T', body: 'B', rules: ['smsOn', 'x'] }, { id: 'b', target: 'nowhere', title: 'T', body: 'B' }],
  });
  assert.strictEqual(c?.version, 4);
  assert.deepStrictEqual(c?.steps.map((s) => [s.id, s.rules]), [['a', ['smsOn']]]);
  assert.strictEqual(parseTourConfig({ version: -1, steps: [] }), null);
});

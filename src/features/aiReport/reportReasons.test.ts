import assert from 'node:assert';
import { test } from 'node:test';
import { buildReport, canSend, FLAG_REASONS, MAX_DESCRIPTION, THUMBS_REASONS } from './reportReasons.ts';

test('both lists end with Other; thumbs leaves out harmful and offensive', () => {
  assert.strictEqual(FLAG_REASONS[FLAG_REASONS.length - 1].id, 'other');
  assert.strictEqual(THUMBS_REASONS[THUMBS_REASONS.length - 1].id, 'other');
  assert.ok(FLAG_REASONS.some((r) => r.id === 'harmful'));
  assert.ok(!THUMBS_REASONS.some((r) => r.id === 'harmful' || r.id === 'offensive'));
});

test('Other needs words; other reasons do not', () => {
  assert.strictEqual(canSend(null, 'anything'), false);
  assert.strictEqual(canSend('other', '   '), false);
  assert.strictEqual(canSend('other', 'It counted cash twice'), true);
  assert.strictEqual(canSend('wrong_numbers', ''), true);
});

test('harmful and offensive go in as high priority; flag and thumbs are told apart', () => {
  const base = { note: '', answer: 'Your balance is ₹10', question: 'Balance?' };
  assert.strictEqual(buildReport({ ...base, source: 'flag', reason: 'harmful' }).priority, 'high');
  assert.strictEqual(buildReport({ ...base, source: 'flag', reason: 'wrong_numbers' }).priority, 'medium');
  const thumbs = buildReport({ ...base, source: 'thumbs', reason: 'out_of_date' });
  assert.strictEqual(thumbs.impact, 'Thumbs down: Out of date');
  assert.strictEqual(thumbs.area, 'ai_report');
  assert.strictEqual(thumbs.title, 'Regent answer: Out of date');
  assert.match(thumbs.description, /^Reason: Out of date\nFrom: Thumbs down/);
});

test('a long answer is cut to fit, never the person’s note', () => {
  const note = 'n'.repeat(1500);
  const r = buildReport({ source: 'flag', reason: 'other', note, answer: 'a'.repeat(5000), question: 'q' });
  assert.ok(r.description.length <= MAX_DESCRIPTION);
  assert.ok(r.description.includes(note));
  assert.ok(r.description.endsWith('…'));
});

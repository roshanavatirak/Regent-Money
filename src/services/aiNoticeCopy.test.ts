import assert from 'node:assert';
import { test } from 'node:test';
import { effectiveStatus, formatBackTime, noticeCopy, parseOne } from './aiNoticeCopy.ts';

const now = new Date(2026, 11, 1, 23, 50).getTime();

test('busy chat: title, minutes left, Retry', () => {
  assert.deepStrictEqual(noticeCopy('chat', { state: 'busy', until: now + 150_000, reason: null }, { now }), {
    title: 'Regent is busy',
    line: 'Back in about 3 min',
    canRetry: true,
  });
});

test('busy scan with no end time puts the alternative first', () => {
  assert.strictEqual(
    noticeCopy('scan', { state: 'busy', until: null, reason: null }, { now, alt: 'Type it instead' }).line,
    'Type it instead · back in a few min',
  );
});

test('paused: reason and return time, no Retry', () => {
  const until = new Date(2026, 11, 1, 23, 59).getTime();
  assert.deepStrictEqual(noticeCopy('statement', { state: 'paused', until, reason: 'Upgrading models' }, { now }), {
    title: 'Imports are paused',
    line: 'Upgrading models · back by 11:59 PM',
    canRetry: false,
  });
});

test('paused with nothing else reads "Back soon"', () => {
  assert.strictEqual(noticeCopy('chat', { state: 'paused', until: null, reason: null }, { now }).line, 'Back soon');
});

test('formatBackTime drops :00 and names the day when it is not today', () => {
  const base = new Date(2026, 11, 1, 23, 0).getTime();
  assert.strictEqual(formatBackTime(new Date(2026, 11, 1, 23, 30).getTime(), base), '11:30 PM');
  const tomorrow = formatBackTime(new Date(2026, 11, 2, 6, 0).getTime(), base);
  assert.match(tomorrow, /6 AM$/);
  assert.notStrictEqual(tomorrow, '6 AM');
});

test('parseOne reads the server shape and treats anything unknown as live', () => {
  assert.deepStrictEqual(parseOne({ state: 'paused', until: null, reason: ' Maintenance ' }), {
    state: 'paused',
    until: null,
    reason: 'Maintenance',
  });
  assert.strictEqual(parseOne({ state: 'weird' }).state, 'live');
  assert.strictEqual(parseOne(undefined).state, 'live');
  assert.strictEqual(parseOne({ state: 'busy', until: '2026-12-01T18:00:00.000Z' }).until, Date.parse('2026-12-01T18:00:00.000Z'));
});

test('a busy window that has ended counts as live; paused does not', () => {
  assert.strictEqual(effectiveStatus({ state: 'busy', until: Date.now() - 1, reason: null }).state, 'live');
  assert.strictEqual(effectiveStatus({ state: 'busy', until: null, reason: null }).state, 'busy');
  assert.strictEqual(effectiveStatus({ state: 'paused', until: Date.now() - 1, reason: null }).state, 'paused');
});

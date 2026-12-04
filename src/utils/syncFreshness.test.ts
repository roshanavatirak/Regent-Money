import assert from 'node:assert';
import { test } from 'node:test';
import { agoText, freshnessNote } from './syncFreshness.ts';

const NOW = Date.UTC(2026, 10, 30, 15, 0, 0);
const MIN = 60_000;

test('a failed refresh with saved data says so, with when the data is from', () => {
  const note = freshnessNote({ status: 'error', lastSyncedAt: NOW - 42 * MIN, hasData: true, now: NOW });
  assert.deepStrictEqual(note, {
    tone: 'warning',
    text: "Couldn't refresh. Showing your data from 42 min ago. Pull down to retry.",
  });
});

test('fresh data and a good sync show nothing', () => {
  assert.strictEqual(freshnessNote({ status: 'success', lastSyncedAt: NOW - 5 * MIN, hasData: true, now: NOW }), null);
});

test('old data alone shows no "Last synced" line', () => {
  assert.strictEqual(freshnessNote({ status: 'idle', lastSyncedAt: NOW - 3 * 60 * MIN, hasData: true, now: NOW }), null);
  assert.strictEqual(freshnessNote({ status: 'success', lastSyncedAt: NOW - 45 * MIN, hasData: true, now: NOW }), null);
});

test('while a sync is running, nothing is shown; an error with no data is left to the empty state', () => {
  assert.strictEqual(freshnessNote({ status: 'loading', lastSyncedAt: NOW - 3 * 60 * MIN, hasData: true, now: NOW }), null);
  assert.strictEqual(freshnessNote({ status: 'error', lastSyncedAt: null, hasData: false, now: NOW }), null);
});

test('ago wording', () => {
  assert.strictEqual(agoText(NOW - 10_000, NOW), 'just now');
  assert.strictEqual(agoText(NOW - 26 * 60 * MIN, NOW), '1 day ago');
  assert.strictEqual(agoText(NOW - 72 * 60 * MIN, NOW), '3 days ago');
});

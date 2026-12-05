import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMaintenance, formatBackBy, DEFAULT_MAINTENANCE_MESSAGE } from './maintenance.ts';

test('reads the 503 body', () => {
  assert.deepEqual(readMaintenance({ code: 'MAINTENANCE', message: 'Fixing sync', until: '2026-12-05T11:00:00.000Z' }), {
    on: true,
    message: 'Fixing sync',
    until: '2026-12-05T11:00:00.000Z',
  });
});

test('reads /app/status, on and off', () => {
  assert.equal(readMaintenance({ maintenance: { on: false, message: '', until: null } })?.on, false);
  assert.equal(readMaintenance({ maintenance: { on: true, message: '', until: 'soon' } })?.message, DEFAULT_MAINTENANCE_MESSAGE);
  assert.equal(readMaintenance({ maintenance: { on: true, until: 'soon' } })?.until, null);
});

test('other errors are not maintenance', () => {
  assert.equal(readMaintenance({ code: 'AI_BUSY', message: 'busy' }), null);
  assert.equal(readMaintenance(null), null);
  assert.equal(readMaintenance({}), null);
});

test('formats the back-by time and day', () => {
  const now = new Date(2026, 11, 5, 14, 0);
  assert.deepEqual(formatBackBy(new Date(2026, 11, 5, 16, 30).toISOString(), now), { time: '4:30', ampm: 'PM', day: 'Today' });
  assert.deepEqual(formatBackBy(new Date(2026, 11, 6, 0, 5).toISOString(), now), { time: '12:05', ampm: 'AM', day: 'Tomorrow' });
  assert.equal(formatBackBy(new Date(2026, 11, 8, 9, 0).toISOString(), now)?.day, 'Tue, 8 Dec');
  assert.equal(formatBackBy(null, now), null);
});

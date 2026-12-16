import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compareNames, indexSaved, matchDuplicates, rowMoment, type MatchRow, type SavedEntry } from './duplicateMatch.ts';

const DAY = '2026-11-24';
const at = (time: string, date = DAY) => rowMoment(date, time)!;
const saved = (p: Partial<SavedEntry> = {}): SavedEntry => ({ id: 'tx_sms_1', kind: 'debit', bankProfileId: 'hdfc', amount: 214, timestamp: at('09:13'), referenceId: null, name: 'Swiggy', ...p });
const row = (p: Partial<MatchRow> = {}): MatchRow => ({ key: 'r', type: 'debit', amount: 214, date: DAY, time: '09:13', name: 'Swiggy', accountId: 'hdfc', ...p });
const level = (r: Partial<MatchRow>, e: Partial<SavedEntry> = {}) => matchDuplicates([row(r)], indexSaved([saved(e)])).get('r')?.level ?? null;

test('the app and the server use the same rules', () => {
  const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(read('src/utils/duplicateMatch.ts'), read('backend/src/sync/duplicate-match.ts'));
});

test('already added', () => {
  assert.equal(level({}), 'certain');
  assert.equal(level({ name: 'SWIGGY LIMITED' }), 'certain');
  assert.equal(level({ time: '09:18' }), 'certain');
  assert.equal(level({ time: null }), 'certain');
  assert.equal(level({ time: '09:13 PM' }, { timestamp: at('21:13') }), 'certain');
  // The same reference is enough, whatever the account or name
  assert.equal(level({ accountId: null, referenceId: '629349830131', name: 'X', time: '20:00' }, { referenceId: '629349830131' }), 'certain');
  assert.equal(level({ accountId: 'sbi', referenceId: '629349830131' }, { referenceId: '629349830131' }), 'certain');
  // Saved from a statement without a time, now a screenshot with one
  assert.equal(level({}, { id: 'tx_ocr_a', timestamp: at('12:00') + 3000 }), 'certain');
});

test('a scan saved with the old wrong time (5.5 hours late) is recognised', () => {
  assert.equal(level({ time: '14:32' }, { id: 'tx_ocr_a', timestamp: at('14:32') + 5.5 * 3600_000 + 4000 }), 'certain');
  // Past 18:30 it was saved on the next day
  assert.equal(level({ time: '23:10' }, { id: 'tx_ocr_a', timestamp: at('23:10') + 5.5 * 3600_000 }), 'certain');
  assert.equal(level({ time: null }, { id: 'tx_ocr_a', timestamp: at('12:00') + 5.5 * 3600_000 }), 'certain');
});

test('possible duplicate: the user decides', () => {
  assert.equal(level({ accountId: null }), 'possible');
  assert.equal(level({ accountId: 'sbi' }), 'possible');
  assert.equal(level({}, { bankProfileId: null }), 'possible');
  assert.equal(level({}, { name: 'Lunch' }), 'possible');
  assert.equal(level({ time: '13:00' }), 'possible');
  assert.equal(level({ time: null, date: '2026-11-25' }), 'possible');
  assert.equal(level({ referenceId: 'S9912' }, { referenceId: '629349830131' }), 'possible');
});

test('different payments are left alone', () => {
  assert.equal(level({ amount: 215 }), null);
  assert.equal(level({ type: 'credit' }), null);
  assert.equal(level({ referenceId: '629349830131' }, { referenceId: '629349830132' }), null);
  assert.equal(level({ date: '2026-11-25' }), null);
  assert.equal(level({ time: '18:00', name: 'Uber' }), null);
  assert.equal(level({ accountId: 'sbi', name: 'Uber' }), null);
});

test('one saved entry marks one row of a file, the closest', () => {
  const rows = [row({ key: 'a', time: '09:20' }), row({ key: 'b' })];
  assert.deepEqual([...matchDuplicates(rows, indexSaved([saved()])).keys()], ['b']);
  // Overlapping screenshots show the same payment twice: both are marked
  const two = [row({ key: 'a', group: 0 }), row({ key: 'b', group: 1 })];
  assert.equal(matchDuplicates(two, indexSaved([saved()])).size, 2);
});

test('names', () => {
  assert.equal(compareNames('SHARMATEA', 'Sharma Tea Stall'), 'same');
  assert.equal(compareNames('Rohit Sharma', 'ROHIT S'), 'same');
  assert.equal(compareNames('स्विगी', 'स्विगी'), 'same');
  assert.equal(compareNames('Zomato Ltd', 'Uber India Ltd'), 'different');
  assert.equal(compareNames('Payment', 'Uber'), 'unknown');
});

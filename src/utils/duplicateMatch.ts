// Is a scanned (or imported) row already saved?
//
// One set of rules for three places: the scan result, the review pages and the save. The app and
// the server are separate packages, so this file exists in both and must stay identical:
//   backend/src/sync/duplicate-match.ts  and  src/utils/duplicateMatch.ts
// (src/utils/duplicateMatch.test.ts fails when they differ).
//
//   certain   same reference and amount; or same account, amount, name and time
//   possible  same amount around the same day, but the account, name or time differs: the user decides

export type DuplicateLevel = 'certain' | 'possible';

export interface MatchRow {
  key: string;
  /** Which file the row came from. Two rows of one file are two payments; the same payment can be in two files. */
  group?: number | string;
  type: 'debit' | 'credit';
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  time?: string | null;
  name?: string | null;
  referenceId?: string | null;
  accountId: string | null;
  /** One side of a move between the user's own accounts (its saved name is "To SBI", not the printed one). */
  transfer?: boolean;
}

export interface SavedEntry {
  id: string;
  kind: 'debit' | 'credit';
  bankProfileId: string | null;
  amount: number;
  timestamp: number;
  referenceId: string | null;
  name: string | null;
  transfer?: boolean;
}

export interface DuplicateMatch {
  entry: SavedEntry;
  level: DuplicateLevel;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const IST_OFFSET_MS = 330 * MINUTE;
/** Up to this far apart, two times are the same payment (the app and the bank differ by a little). */
const NEAR_MS = 10 * MINUTE;
const EXACT_MS = 2 * MINUTE;

/** Hours, minutes and seconds of "14:32", "14:32:10" or "2:32 PM"; null when there is no time. */
export function readClock(time?: string | null): { h: number; m: number; s: number | null } | null {
  const t = String(time || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!t) return null;
  let h = Number(t[1]);
  const half = t[4]?.toLowerCase();
  if (half === 'pm' && h < 12) h += 12;
  if (half === 'am' && h === 12) h = 0;
  return h > 23 || Number(t[2]) > 59 ? null : { h, m: Number(t[2]), s: t[3] ? Number(t[3]) : null };
}

/** The row's moment, read as Indian time (what is printed). No time = midday. */
export function rowMoment(date: string, time?: string | null): number | null {
  const d = String(date || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!d) return null;
  const c = readClock(time);
  return Date.UTC(+d[1], +d[2] - 1, +d[3], c ? c.h : 12, c ? c.m : 0, c?.s ?? 0) - IST_OFFSET_MS;
}

const istDay = (ms: number) => Math.floor((ms + IST_OFFSET_MS) / DAY);
const cents = (n: number) => Math.round(Number(n) * 100);

/** Scans saved before 17 Dec 2026 hold their printed time as UTC: 5 h 30 min late. */
const fromScan = (id: string) => /^(tx|income)_ocr_/.test(id);

/** A statement line without a time is saved at 12:00 plus its line number in seconds. */
function hasNoTime(e: SavedEntry): boolean {
  if (!fromScan(e.id)) return false;
  const minute = Math.floor((e.timestamp + IST_OFFSET_MS) / MINUTE) % (24 * 60);
  return (minute >= 720 && minute < 730) || (minute >= 1050 && minute < 1060);
}

/** Words that don't say who it was. */
const NO_NAME = new Set(['', 'spends', 'credits', 'merchant', 'directcredit', 'payment', 'moneyreceived', 'upi', 'transfer', 'selftransfer']);
const WEAK_WORDS = new Set(['the', 'and', 'ltd', 'limited', 'pvt', 'private', 'india', 'pay', 'payment', 'payments', 'upi', 'bank', 'from', 'paid', 'store', 'stores', 'shop', 'services', 'mr', 'mrs', 'shri', 'smt', 'kumar']);

const squeeze = (s?: string | null) => String(s || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/** 'same' for two spellings ("Swiggy" / "SWIGGY LIMITED"), 'unknown' when a side has no real name. */
export function compareNames(a?: string | null, b?: string | null): 'same' | 'different' | 'unknown' {
  const [x, y] = [squeeze(a), squeeze(b)];
  const blank = (v: string) => NO_NAME.has(v) || /^\d+$/.test(v);
  if (blank(x) || blank(y)) return 'unknown';
  if (x === y) return 'same';
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 4 && long.includes(short)) return 'same';
  const words = (s?: string | null) =>
    String(s || '').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 4 && !WEAK_WORDS.has(w) && !/^\d+$/.test(w));
  const other = new Set(words(b));
  return words(a).some((w) => other.has(w)) ? 'same' : 'different';
}

const cleanRef = (r?: string | null) => String(r || '').trim().replace(/^ref_/, '');
const isUpiRef = (r: string) => /^\d{12}$/.test(r);

function compare(row: MatchRow, e: SavedEntry): { level: DuplicateLevel; score: number } | null {
  if (e.kind !== row.type || cents(e.amount) !== cents(row.amount)) return null;
  const [ref, savedRef] = [cleanRef(row.referenceId), cleanRef(e.referenceId)];
  if (ref && ref === savedRef) return { level: 'certain', score: 0 };
  // Two UPI references are two payments. Other references can be two numbers for one payment.
  if (isUpiRef(ref) && isUpiRef(savedRef)) return null;

  const at = rowMoment(row.date, row.time);
  if (at == null || !e.timestamp) return null;
  const account = e.bankProfileId === row.accountId ? 'same' : !e.bankProfileId || !row.accountId ? 'unknown' : 'other';
  const names = row.transfer && e.transfer ? 'same' : compareNames(row.name, e.name);
  const timed = !!readClock(row.time);
  const late = timed && fromScan(e.id) && Math.abs(e.timestamp - at - IST_OFFSET_MS) <= EXACT_MS;
  const gap = late ? 0 : Math.abs(e.timestamp - at);
  const bothTimed = late || (timed && !hasNoTime(e));
  const near = bothTimed && gap <= NEAR_MS;
  const days = late ? 0 : Math.abs(istDay(e.timestamp) - istDay(at));
  const untimedSameDay = !bothTimed && days === 0;

  const certain =
    account === 'same' &&
    !(ref && savedRef) &&
    ((names === 'same' && (near || untimedSameDay)) || (names === 'unknown' && bothTimed && gap <= EXACT_MS));
  const possible =
    (near && (account !== 'other' || names !== 'different')) ||
    (days === 0 && names === 'same') ||
    (days === 0 && names === 'unknown' && account !== 'other') ||
    (untimedSameDay && account !== 'other') ||
    // A statement can show the next working day
    (days === 1 && !bothTimed && names === 'same' && account !== 'other');
  if (!certain && !possible) return null;

  const score = (certain ? 1 : 10) + (names === 'same' ? 0 : 3) + (account === 'same' ? 0 : 2) + days + Math.min(gap / DAY, 0.99);
  return { level: certain ? 'certain' : 'possible', score };
}

/** Saved entries by amount, so a long statement is compared only with entries of the same amount. */
export type SavedIndex = Map<number, SavedEntry[]>;

export function indexSaved(saved: SavedEntry[]): SavedIndex {
  const index: SavedIndex = new Map();
  for (const e of saved) {
    const k = cents(e.amount);
    const list = index.get(k);
    if (list) list.push(e);
    else index.set(k, [e]);
  }
  return index;
}

/**
 * The saved entry each row repeats, by row key. One saved entry answers for one row per file, best
 * match first: with one ₹20 tea saved and two on the statement, only one is marked.
 */
export function matchDuplicates(rows: MatchRow[], saved: SavedIndex): Map<string, DuplicateMatch> {
  const pairs: Array<{ row: MatchRow; entry: SavedEntry; level: DuplicateLevel; score: number }> = [];
  for (const row of rows) {
    if (!(Number(row.amount) > 0)) continue;
    for (const entry of saved.get(cents(row.amount)) || []) {
      const c = compare(row, entry);
      if (c) pairs.push({ row, entry, ...c });
    }
  }
  pairs.sort((a, b) => a.score - b.score);
  const out = new Map<string, DuplicateMatch>();
  const taken = new Set<string>();
  for (const { row, entry, level } of pairs) {
    const claim = `${row.group ?? ''}|${entry.id}`;
    if (out.has(row.key) || taken.has(claim)) continue;
    taken.add(claim);
    out.set(row.key, { entry, level });
  }
  return out;
}

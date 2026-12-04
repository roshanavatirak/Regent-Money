// How a spend compares with before, worded for people: "▲ 52% vs Oct", "▲ 3.2× vs your
// usual", "New this cycle", "Much more than usual", "About the same".
//
// A percentage is only shown against a real baseline (₹500 or more). Against a tiny one
// (₹11 last cycle, ₹3,000 now) a percentage is meaningless ("▲ 25127%"), so it says
// "Much more" instead; against nothing at all it says "New this cycle".

export type ChangeTone = 'up' | 'down' | 'neutral';

export interface SpendChange {
  tone: ChangeTone;
  /** The full line, for the headline pill and screen readers. */
  full: string;
  /** Fits a small category chip. */
  short: string;
}

/** Below this on both sides there's nothing worth saying. */
const NOISE = 300;
/** A baseline smaller than this is too small for a percentage. */
const MIN_BASE = 500;
/** Closer than this is "about the same". */
const SAME_RUPEES = 150;
/**
 * A small usual (under MIN_BASE) that's also under this share of now counts as nothing: one
 * ₹150 purchase last cycle doesn't make ₹2,775 of shopping "usual", it's new.
 */
const TINY_SHARE = 0.2;

/** A small earlier amount next to a much bigger one now: treat the category as new. */
const isTinyUsual = (v: number, p: number) => p > 0 && p < MIN_BASE && p < v * TINY_SHARE;

/**
 * @param vs what it's compared with: "Oct", "Sep", "your usual", "last cycle".
 * Returns null when there's nothing to compare or nothing worth saying.
 */
export function spendChange(value: number, previous: number | null | undefined, vs: string): SpendChange | null {
  if (previous === undefined || previous === null || !Number.isFinite(previous)) return null;
  const v = Math.max(0, value);
  const p = Math.max(0, previous);
  if (p < NOISE && v < NOISE) return null;

  const shortVs = vs.length <= 4 ? ` vs ${vs}` : '';
  const same: SpendChange = { tone: 'neutral', full: 'About the same', short: 'About the same' };
  if (Math.abs(v - p) < SAME_RUPEES) return same;

  if (p <= 0 || isTinyUsual(v, p)) return { tone: 'neutral', full: 'New this cycle', short: 'New this cycle' };
  if (p < MIN_BASE && v > p) {
    const than = vs === 'your usual' ? 'usual' : vs;
    return { tone: 'up', full: `Much more than ${than}`, short: 'Much more' };
  }

  const pct = Math.round(((v - p) / p) * 100);
  if (Math.abs(pct) <= 5) return same;
  if (v >= p * 3) {
    const x = (v / p).toFixed(1).replace(/\.0$/, '');
    return { tone: 'up', full: `▲ ${x}× vs ${vs}`, short: `▲ ${x}×${shortVs}` };
  }
  return pct > 0
    ? { tone: 'up', full: `▲ ${pct}% vs ${vs}`, short: `▲ ${pct}%${shortVs}` }
    : { tone: 'down', full: `▼ ${Math.abs(pct)}% vs ${vs}`, short: `▼ ${Math.abs(pct)}%${shortVs}` };
}

/** A category chip's comparison, in rupees: a tag, and the baseline when it adds something. */
export interface ChipCompare {
  tone: ChangeTone;
  /** "57% more", "25% less", "3.2× more", "Much more", "Same as usual", "New this cycle". */
  tag: string;
  /** "usually ₹2,260" (or "Sep ₹2,260"); null when the tag already says it all. */
  note: string | null;
}

const rupees = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;

/**
 * Same rules as spendChange (what's too small to mention, what's "new"), worded in rupees for
 * the category chips. `vs`: "your usual" for this cycle, the earlier cycle's name ("Sep") for a
 * past one.
 */
export function chipCompare(value: number, previous: number | null | undefined, vs: string): ChipCompare | null {
  if (previous === undefined || previous === null || !Number.isFinite(previous)) return null;
  const v = Math.max(0, value);
  const p = Math.max(0, previous);
  if (p < NOISE && v < NOISE) return null;
  const usual = vs === 'your usual';
  const d = v - p;
  if (Math.abs(d) < SAME_RUPEES || (p > 0 && Math.abs(d / p) <= 0.05)) {
    return { tone: 'neutral', tag: usual ? 'Same as usual' : `Same as ${vs}`, note: null };
  }
  if (p <= 0 || isTinyUsual(v, p)) return { tone: 'neutral', tag: 'New this cycle', note: null };
  // A small usual: no percentage (it would be huge), but show the real amount, not a threshold
  if (p < MIN_BASE && v > p) {
    return { tone: 'up', tag: 'Much more', note: usual ? `usually ${rupees(p)}` : `${vs} ${rupees(p)}` };
  }
  // A percentage is short enough for a chip; the note above it says what it's compared with
  const pct = Math.round((Math.abs(d) / p) * 100);
  const tag = v >= p * 3 ? `${(v / p).toFixed(1).replace(/\.0$/, '')}× more` : `${pct}% ${d > 0 ? 'more' : 'less'}`;
  return {
    tone: d > 0 ? 'up' : 'down',
    tag,
    note: usual ? `usually ${rupees(p)}` : `${vs} ${rupees(p)}`,
  };
}

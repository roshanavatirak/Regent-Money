// Pure helpers for the AI busy/paused notice: status parsing and the one copy pattern
// (title "[Feature] is busy|paused", one short line). No React Native imports, so it's unit tested.

export type AiServiceKey = 'chat' | 'scan' | 'statement' | 'voice';
export type AiServiceState = 'live' | 'busy' | 'paused';

export interface AiServiceStatus {
  state: AiServiceState;
  /** When it should be back, ms. Busy: end of the providers' rest. Paused: admin's auto turn-on time. */
  until: number | null;
  /** Admin's short reason (paused only). */
  reason: string | null;
}

export const KEYS: AiServiceKey[] = ['chat', 'scan', 'statement', 'voice'];
export const LIVE: AiServiceStatus = { state: 'live', until: null, reason: null };

export const isKey = (k: unknown): k is AiServiceKey => typeof k === 'string' && (KEYS as string[]).includes(k);

export const parseOne = (raw: any): AiServiceStatus => {
  const state: AiServiceState = raw?.state === 'busy' || raw?.state === 'paused' ? raw.state : 'live';
  if (state === 'live') return LIVE;
  const until = raw?.until ? Date.parse(raw.until) : NaN;
  return {
    state,
    until: Number.isFinite(until) ? until : null,
    reason: typeof raw?.reason === 'string' && raw.reason.trim() ? raw.reason.trim() : null,
  };
};

/** A busy window that has already ended counts as live, even if we couldn't check again. */
export const effectiveStatus = (s: AiServiceStatus, now = Date.now()): AiServiceStatus =>
  s.state === 'busy' && s.until !== null && s.until <= now ? LIVE : s;

/* ---------------- Notice copy (one pattern everywhere) ---------------- */

const TITLES: Record<AiServiceKey, string> = {
  chat: 'Regent is',
  scan: 'Scanning is',
  statement: 'Imports are',
  voice: 'Voice is',
};

/** "6 AM", "6:30 PM", or "Tue 6 AM" when it isn't today. */
export function formatBackTime(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  const time = `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
  const sameDay = new Date(now).toDateString() === d.toDateString();
  return sameDay ? time : `${d.toLocaleDateString('en-IN', { weekday: 'short' })} ${time}`;
}

/**
 * Title "[Feature] is busy|paused" and one short line: what to do or when it's back.
 * `alt` is an alternative that still works ("Type it instead"), put first.
 */
export function noticeCopy(
  key: AiServiceKey,
  s: AiServiceStatus,
  opts: { alt?: string; now?: number } = {},
): { title: string; line: string; canRetry: boolean } {
  const now = opts.now ?? Date.now();
  const paused = s.state === 'paused';
  const title = `${TITLES[key]} ${paused ? 'paused' : 'busy'}`;
  let when: string;
  if (paused) {
    when = s.until ? `back by ${formatBackTime(s.until, now)}` : 'back soon';
  } else {
    const min = s.until ? Math.max(1, Math.ceil((s.until - now) / 60_000)) : 0;
    when = min ? `back in about ${min} min` : 'back in a few min';
  }
  const parts = [opts.alt, paused ? s.reason : null, when].filter(Boolean) as string[];
  const line = parts.join(' · ');
  return { title, line: line.charAt(0).toUpperCase() + line.slice(1), canRetry: !paused };
}

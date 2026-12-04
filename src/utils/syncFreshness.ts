// src/utils/syncFreshness.ts
//
// What the Home screen says about how fresh the numbers are. A failed refresh says so and
// keeps the saved data on screen ("Couldn't refresh"). Otherwise nothing is shown (old data alone
// gets no "Last synced" line). Pure, so it can be tested.

export interface FreshnessNote {
  tone: 'warning';
  text: string;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function agoText(at: number, now: number): string {
  const min = Math.max(0, Math.floor((now - at) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 day ago' : `${d} days ago`;
}

export function freshnessNote(args: {
  status: 'idle' | 'loading' | 'success' | 'error';
  lastSyncedAt: number | null;
  hasData: boolean;
  now: number;
}): FreshnessNote | null {
  const { status, lastSyncedAt, hasData, now } = args;
  if (status === 'error' && hasData) {
    return {
      tone: 'warning',
      text: lastSyncedAt
        ? `Couldn't refresh. Showing your data from ${agoText(lastSyncedAt, now)}. Pull down to retry.`
        : "Couldn't refresh. Showing your saved data. Pull down to retry.",
    };
  }
  return null;
}

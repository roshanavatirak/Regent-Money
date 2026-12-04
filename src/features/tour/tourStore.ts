// The welcome tour's state: the steps (from the server, cached on the phone), the run in
// progress, and which steps each signed-in user has already seen.

import { create } from 'zustand';
import { mmkvStorage } from '../../db/mmkv';
import { getBackendUrl } from '../../config/api';
import { DEFAULT_TOUR, parseTourConfig, type TourConfig, type TourStep, type TourTargetId } from './tourSchema';

const CONFIG_KEY = 'tour_config_v1';
const seenKey = (userId: string) => `tour_seen_v1_${userId}`;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/* ---- Where each target is on screen: registered by the screens that draw them ---- */

type Measure = () => Promise<Rect | null>;
const targets = new Map<TourTargetId, Measure>();
let scroller: ((y: number) => void) | null = null;

export const tourTargets = {
  register(id: TourTargetId, measure: Measure) {
    targets.set(id, measure);
    return () => {
      if (targets.get(id) === measure) targets.delete(id);
    };
  },
  measure(id: TourTargetId): Promise<Rect | null> {
    const m = targets.get(id);
    return m ? m().catch(() => null) : Promise.resolve(null);
  },
  /** The scrolling screen under the tour: scrolls by `dy` so an off-screen target comes into view. */
  setScroller(fn: ((dy: number) => void) | null) {
    scroller = fn;
  },
  scrollBy(dy: number) {
    scroller?.(dy);
    return !!scroller;
  },
};

/* ---- Seen steps, per user, on this phone ---- */

export function seenSteps(userId: string): Set<string> {
  try {
    const list = mmkvStorage.getObject<string[]>(seenKey(userId));
    return new Set(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}

/** Null = this user has never had the tour on this phone. */
export function hasTourRecord(userId: string): boolean {
  try {
    return mmkvStorage.getObject<string[]>(seenKey(userId)) !== null;
  } catch {
    return false;
  }
}

function markSeen(userId: string, ids: string[]) {
  try {
    const all = seenSteps(userId);
    ids.forEach((id) => all.add(id));
    mmkvStorage.setObject(seenKey(userId), [...all]);
  } catch {}
}

/* ---- Store ---- */

interface TourState {
  config: TourConfig;
  run: { userId: string; steps: TourStep[]; index: number } | null;
  /** Set by "Replay the tour": Home starts it the next time it's on screen. */
  replayRequested: boolean;
  fetchConfig: () => Promise<void>;
  start: (userId: string, steps: TourStep[]) => void;
  next: () => void;
  /** Ends the tour. Every step of this run counts as seen, so Skip doesn't bring it back. */
  stop: () => void;
  requestReplay: () => void;
  clearReplay: () => void;
}

const loadConfig = (): TourConfig => {
  try {
    return parseTourConfig(mmkvStorage.getObject(CONFIG_KEY)) ?? DEFAULT_TOUR;
  } catch {
    return DEFAULT_TOUR;
  }
};

export const useTourStore = create<TourState>((set, get) => ({
  config: loadConfig(),
  run: null,
  replayRequested: false,
  fetchConfig: async () => {
    try {
      const res = await fetch(`${getBackendUrl()}/onboarding-tour`, { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      const parsed = parseTourConfig(await res.json());
      // Version 0 is the server's built-in default: the phone's own default is the same
      if (!parsed || parsed.version === 0) return;
      mmkvStorage.setObject(CONFIG_KEY, parsed);
      set({ config: parsed });
    } catch {
      // Offline: keep the cached or default tour
    }
  },
  start: (userId, steps) => {
    if (steps.length === 0 || get().run) return;
    set({ run: { userId, steps, index: 0 } });
  },
  next: () => {
    const run = get().run;
    if (!run) return;
    markSeen(run.userId, [run.steps[run.index].id]);
    if (run.index + 1 >= run.steps.length) set({ run: null });
    else set({ run: { ...run, index: run.index + 1 } });
  },
  stop: () => {
    const run = get().run;
    if (run) markSeen(run.userId, run.steps.map((s) => s.id));
    set({ run: null });
  },
  requestReplay: () => set({ replayRequested: true }),
  clearReplay: () => set({ replayRequested: false }),
}));

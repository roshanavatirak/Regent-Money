// Which AI features work right now (GET /ai-status), and the one-line notice the app shows
// when one doesn't. Two reasons a feature stops:
//   busy   - every free AI provider hit its limit; clears by itself in a few minutes
//   paused - a master admin turned it off; stays off until they turn it back on
// The server refuses those calls too (503 AI_UNAVAILABLE); report() takes that reply so the
// notice appears straight away instead of an error.

import { useCallback, useEffect, useState } from 'react';
import { create } from 'zustand';
import { getBackendUrl } from '../config/api';

import {
  KEYS,
  LIVE,
  effectiveStatus,
  isKey,
  parseOne,
  type AiServiceKey,
  type AiServiceStatus,
} from './aiNoticeCopy';

export * from './aiNoticeCopy';

/** A status younger than this is reused when a screen opens. */
const STALE_MS = 30_000;
/** While something is down with no end time, check this often. */
const POLL_MS = 60_000;

interface AiStatusStore {
  services: Record<AiServiceKey, AiServiceStatus>;
  fetchedAt: number;
}

export const useAiStatusStore = create<AiStatusStore>(() => ({
  services: { chat: LIVE, scan: LIVE, statement: LIVE, voice: LIVE },
  fetchedAt: 0,
}));

let inflight: Promise<void> | null = null;

export const aiStatus = {
  /** Reads /ai-status. Skipped when the last read is fresh, unless forced. Never throws. */
  refresh(force = false): Promise<void> {
    if (!force && Date.now() - useAiStatusStore.getState().fetchedAt < STALE_MS) return Promise.resolve();
    if (inflight) return inflight;
    inflight = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${getBackendUrl()}/ai-status`, { signal: controller.signal });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (!json?.services) return;
        const services = {} as Record<AiServiceKey, AiServiceStatus>;
        for (const k of KEYS) services[k] = parseOne(json.services[k]);
        useAiStatusStore.setState({ services, fetchedAt: Date.now() });
      } catch {
        // Can't reach the server: keep what we know. A real outage shows up on the next call.
      } finally {
        clearTimeout(timer);
        inflight = null;
      }
    })();
    return inflight;
  },

  /** Takes a server error body. Returns true when it was AI_UNAVAILABLE (the notice now shows). */
  report(body: any): boolean {
    if (body?.code !== 'AI_UNAVAILABLE' || !isKey(body.service)) return false;
    const next = parseOne(body);
    const s = useAiStatusStore.getState();
    useAiStatusStore.setState({
      services: { ...s.services, [body.service]: next.state === 'live' ? { ...next, state: 'busy' } : next },
    });
    return true;
  },

  get(key: AiServiceKey): AiServiceStatus {
    return effectiveStatus(useAiStatusStore.getState().services[key]);
  },
};

/** Thrown by service calls when the server says the AI feature is busy or paused. */
export class AiUnavailableError extends Error {
  constructor(public service: AiServiceKey, message = 'This AI feature is unavailable right now.') {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

/**
 * Status of one AI feature for a screen. Checks when the screen opens, again when a busy
 * window or the admin's turn-on time ends, and every minute while it is down.
 */
export function useAiService(key: AiServiceKey, active = true) {
  const raw = useAiStatusStore((s) => s.services[key]);
  const [, tick] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const status = effectiveStatus(raw);

  useEffect(() => {
    if (active) aiStatus.refresh();
  }, [active]);

  useEffect(() => {
    if (!active || raw.state === 'live') return;
    const wait = raw.until ? Math.min(Math.max(raw.until - Date.now() + 1000, 1000), POLL_MS) : POLL_MS;
    const t = setTimeout(() => {
      tick((n) => n + 1);
      aiStatus.refresh(true);
    }, wait);
    return () => clearTimeout(t);
  }, [active, raw]);

  const retry = useCallback(async () => {
    setRetrying(true);
    try {
      await aiStatus.refresh(true);
    } finally {
      setRetrying(false);
    }
  }, []);

  return { status, live: status.state === 'live', retry, retrying };
}

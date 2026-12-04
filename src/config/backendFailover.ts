// src/config/backendFailover.ts
//
// Automatic switch from the main backend to a backup backend when the main one is down.
//
// Configured only by build settings (eas.json), never by code:
//   EXPO_PUBLIC_BACKEND_URL           main server   (e.g. the Oracle VM)
//   EXPO_PUBLIC_BACKEND_FALLBACK_URL  backup server (e.g. Render)
// With no fallback set, or the same URL for both, nothing here changes any request.
//
// How it works, per request to the main server:
//   - The main server can't be reached (connection error), or its proxy answers 502/504
//     (backend process down): send the same request to the backup and remember that the main
//     server is down for PRIMARY_RETRY_AFTER_MS.
//   - While it's remembered as down, requests go straight to the backup (no slow failed try first).
//   - After that, the next request tries the main server again.
// 503 is NOT a failover reason: the backend itself answers 503 for "AI busy / paused".
// A request the caller cancelled (its AbortSignal fired) is not treated as an outage.
//
// Kept free of react-native imports so it can be unit tested with node:test.

export const PRIMARY_RETRY_AFTER_MS = 2 * 60 * 1000;
const FAILOVER_STATUSES = new Set([502, 504]);

let primaryDownUntil = 0;

export const markPrimaryDown = (now: number = Date.now()) => {
  primaryDownUntil = now + PRIMARY_RETRY_AFTER_MS;
};

export const markPrimaryUp = () => {
  primaryDownUntil = 0;
};

export const isPrimaryMarkedDown = (now: number = Date.now()) => now < primaryDownUntil;

export const trimUrl = (url: string) => url.trim().replace(/\/+$/, '');

/** The backup URL to use, or null when failover is not configured. */
export function resolveFallbackUrl(primary: string, fallbackSetting: string | undefined | null): string | null {
  const raw = fallbackSetting?.trim();
  if (!raw) return null;
  const fallback = trimUrl(raw);
  if (!/^https?:\/\//i.test(fallback)) return null;
  if (fallback === trimUrl(primary)) return null;
  return fallback;
}

/** True when `url` is on the `origin` server (not just a longer host that starts the same way). */
export function isOnServer(url: string, origin: string): boolean {
  if (!url.startsWith(origin)) return false;
  const next = url.charAt(origin.length);
  return next === '' || next === '/' || next === '?' || next === '#';
}

type FetchFn = (input: any, init?: any) => Promise<Response>;
type Urls = () => { primary: string; fallback: string | null };

/** Wraps a fetch so requests to the main backend fall back to the backup backend. */
export function createFailoverFetch(baseFetch: FetchFn, getUrls: Urls): FetchFn {
  return async (input: any, init?: any) => {
    const { primary, fallback } = getUrls();
    const url = typeof input === 'string' ? input : null;
    if (!fallback || !url || !isOnServer(url, primary)) return baseFetch(input, init);

    const sendToFallback = () => baseFetch(fallback + url.slice(primary.length), init);

    if (isPrimaryMarkedDown()) return sendToFallback();

    let res: Response;
    try {
      res = await baseFetch(url, init);
    } catch (e) {
      if (init?.signal?.aborted) throw e; // the caller cancelled or timed out: not an outage
      console.warn('[Backend] Main server unreachable, using backup server');
      markPrimaryDown();
      return sendToFallback();
    }

    if (FAILOVER_STATUSES.has(res.status)) {
      console.warn(`[Backend] Main server answered ${res.status}, using backup server`);
      markPrimaryDown();
      return sendToFallback();
    }
    return res;
  };
}

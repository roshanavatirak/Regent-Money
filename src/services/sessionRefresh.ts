// src/services/sessionRefresh.ts
//
// Keeps the 15-minute access token fresh without the user noticing.
//
// installAuthFetch() wraps the global fetch once at app start. Every request to the Regent
// backend that carries an Authorization header goes through it, so all ~23 files that call
// fetch themselves are covered without changes, and so is any code added later:
//   1. If the access token has under 2 minutes left, refresh first.
//   2. Send the request with the current token.
//   3. If the server still says TOKEN_EXPIRED, refresh once and send it again.
// Only one refresh runs at a time; every request waiting on it shares the same promise
// (two refreshes at once would look like a stolen token to the server).

import { NativeModules, Platform } from 'react-native';
import {
  BACKEND_URL,
  getAllBackendUrls,
  getBackendUrl,
  getFallbackBackendUrl,
  getPrimaryBackendUrl,
} from '../config/api';
import { createFailoverFetch, isOnServer } from '../config/backendFailover';
import { tokenStore } from './tokenStore';
import type { SessionTokens } from './tokenStore';
import { reportHomeCardsHeader } from '../features/homeCards/homeCardsSignal';

const REFRESH_EARLY_MS = 2 * 60 * 1000;

export type RefreshResult = 'ok' | 'ended' | 'offline';

let refreshInFlight: Promise<RefreshResult> | null = null;
let onSessionEnded: (() => void) | null = null;
let originalFetch: typeof fetch | null = null;

/** authService registers what to do when the session can't be refreshed (log out + message). */
export const setSessionEndedHandler = (handler: () => void) => {
  onSessionEnded = handler;
};

/** Gives the native Android SMS worker its SMS-only token (or the old token for old sessions). */
export function syncNativeAuthCredentials(token: string | null, userId?: string | null) {
  if (Platform.OS !== 'android') return;
  try {
    if (token) {
      NativeModules.NativeStorage?.setAuthCredentials?.(token, getBackendUrl(), userId || null);
    } else {
      NativeModules.NativeStorage?.clearAuthCredentials?.();
    }
  } catch (e) {
    console.warn('[Session] Failed to sync credentials to native storage:', e);
  }
}

/** Saves a session from the server and hands the background SMS token to native code. */
export function saveSession(tokens: SessionTokens, userId?: string | null) {
  tokenStore.setSession(tokens);
  syncNativeAuthCredentials(tokens.ingestToken || tokens.accessToken, userId);
}

const rawFetch = (input: any, init?: any) => (originalFetch || fetch)(input, init);

/**
 * Swaps the refresh token for a new pair. Concurrent callers share one request.
 * 'ended' means the server refused it (logged out, expired, banned): the user must log in.
 * 'offline' means the server couldn't be reached: keep the current token and try later.
 */
export function refreshSession(): Promise<RefreshResult> {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = tokenStore.getRefreshToken();
  if (!refreshToken) return Promise.resolve('ended');

  refreshInFlight = (async (): Promise<RefreshResult> => {
    try {
      const res = await rawFetch(`${getBackendUrl()}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (res.ok) {
        const data = await res.json();
        if (!data?.accessToken) return 'offline';
        // A logout that happened while this was in flight wins: don't bring the session back
        if (tokenStore.getRefreshToken() !== refreshToken) return 'ok';
        let userId: string | null = null;
        try {
          const { useAuthStore } = require('../store');
          userId = useAuthStore.getState().user?.id || null;
        } catch {}
        saveSession(data, userId);
        return 'ok';
      }
      if (res.status === 401 || res.status === 403) {
        onSessionEnded?.();
        return 'ended';
      }
      return 'offline'; // 429 / 5xx: try again on the next request
    } catch {
      return 'offline';
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

/** Refreshes first when the access token is about to expire (sessions with a refresh token only). */
export async function ensureFreshAccessToken(): Promise<void> {
  if (!tokenStore.getRefreshToken()) return;
  const expiresAt = tokenStore.getAccessExpiresAt();
  if (expiresAt && expiresAt - Date.now() > REFRESH_EARLY_MS) return;
  await refreshSession();
}

const backendOrigins = () => {
  const out = new Set<string>();
  for (const u of [getBackendUrl(), BACKEND_URL, ...getAllBackendUrls()]) {
    if (typeof u === 'string' && u) out.add(u.replace(/\/+$/, ''));
  }
  return [...out];
};

// isOnServer, not a plain startsWith: "https://<backend>.other-site.com" must never get the token
const isBackendRequest = (url: string) => backendOrigins().some((o) => isOnServer(url, o));

/** Shown when the server can't be reached. */
export const OFFLINE_MESSAGE = 'We couldn’t connect right now. Please check your internet connection and try again.';

/** Wraps global fetch once (call at app start, also covers headless background tasks). */
export function installAuthFetch() {
  if (originalFetch) return;
  // Requests to the main backend fall back to the backup backend when it's down (backendFailover.ts)
  originalFetch = createFailoverFetch(globalThis.fetch.bind(globalThis), () => ({
    primary: getPrimaryBackendUrl(),
    fallback: getFallbackBackendUrl(),
  })) as typeof fetch;

  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    if (!isBackendRequest(url)) return originalFetch!(input, init);
    let res: Response;
    try {
      res = await authedFetch(url, input, init);
    } catch (e: any) {
      // Timeouts and cancels stay as they are; a connection failure ("fetch failed:
      // java.net.ConnectException...") becomes a message any screen can show as is.
      if (e?.name === 'AbortError') throw e;
      const err: any = new TypeError(OFFLINE_MESSAGE);
      err.offline = true;
      err.cause = e;
      throw err;
    }
    // The live Home cards version rides on every backend response (see homeCardsSignal)
    reportHomeCardsHeader(res);
    return res;
  }) as typeof fetch;
}

async function authedFetch(url: string, input: any, init?: any): Promise<Response> {
  if (url.includes('/auth/refresh')) {
    return originalFetch!(input, init);
  }

  const headers = new Headers(init?.headers || (typeof input === 'object' && input?.headers) || undefined);
  if (!headers.has('Authorization')) {
    return originalFetch!(input, init);
  }

  // 1. Refresh early if needed, then always send the newest token
  await ensureFreshAccessToken();
  const current = tokenStore.getAccessToken();
  if (current) headers.set('Authorization', `Bearer ${current}`);

  let res = await originalFetch!(input, { ...init, headers });

  // 2. Expired anyway (phone clock off, app was asleep), or not accepted at all (the server's
  //    signing key changed): refresh once and retry. A refresh the server refuses signs the
  //    user out (refreshSession), so they are asked to sign in instead of every sync failing
  //    silently. Cancelled by the server (logged out elsewhere, banned): sign out here too.
  if (res.status === 401) {
    const body = await res.clone().json().catch(() => ({}));
    const code = body?.code;
    if (tokenStore.getRefreshToken()) {
      if (code === 'SESSION_REVOKED') {
        onSessionEnded?.();
      } else if (code === 'TOKEN_EXPIRED' || code === 'TOKEN_INVALID') {
        const result = await refreshSession();
        if (result === 'ok') {
          const next = tokenStore.getAccessToken();
          if (next) headers.set('Authorization', `Bearer ${next}`);
          res = await originalFetch!(input, { ...init, headers });
        }
      }
    } else if (code === 'TOKEN_INVALID' || code === 'SESSION_REVOKED') {
      // An older session with no refresh token can't recover: ask the user to sign in
      onSessionEnded?.();
    }
  }

  // 3. The account hasn't accepted the Terms yet (e.g. a Google sign-up accepted on no device so
  //    far): mark it, and the app shows the Terms screen over everything until it's accepted.
  if (res.status === 403) {
    const body = await res.clone().json().catch(() => ({}));
    if (body?.code === 'TERMS_REQUIRED') {
      try {
        const { useAuthStore } = require('../store');
        const state = useAuthStore.getState();
        if (state.user?.termsAccepted !== false) state.updateUser({ termsAccepted: false, termsAcceptedAt: null });
      } catch {}
    }
  }
  return res;
}

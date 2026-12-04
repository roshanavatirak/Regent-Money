import { Platform } from 'react-native';
import { isPrimaryMarkedDown, resolveFallbackUrl } from './backendFailover';

const PRODUCTION_RENDER_URL = 'https://regent-money.onrender.com';

/**
 * Automatically chooses the appropriate backend URL:
 * - Production Release APK (!__DEV__): Always connects to Render (https://regent-money.onrender.com)
 * - Local Development (__DEV__): Connects to your local backend (localhost / 10.0.2.2)
 */
export const getPrimaryBackendUrl = (): string => {
  const envUrl = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();

  // In Production Release APK: Always use Render URL
  if (typeof __DEV__ !== 'undefined' && !__DEV__) {
    if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('10.0.2.2')) {
      return envUrl.replace(/\/+$/, '');
    }
    return PRODUCTION_RENDER_URL;
  }

  // In Web Browser: match the browser's current hostname (localhost, 127.0.0.1, or LAN IP)
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location && window.location.hostname) {
      const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      const protocol = isLocal ? 'http:' : window.location.protocol;
      const port = (envUrl && envUrl.match(/:(\d+)/)?.[1]) || '3000';
      return `${protocol}//${window.location.hostname}:${port}`;
    }
    if (envUrl && !envUrl.includes('10.0.2.2')) {
      return envUrl.replace(/\/+$/, '');
    }
    return 'http://localhost:3000';
  }

  // In Native (Android / iOS):
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    // In Android Emulator during development, 10.0.2.2 maps to host machine localhost:3000
    if (Platform.OS === 'android') {
      if (envUrl) {
        return envUrl.replace('localhost', '10.0.2.2').replace('127.0.0.1', '10.0.2.2').replace(/\/+$/, '');
      }
      return 'http://10.0.2.2:3000';
    }
    if (envUrl) {
      return envUrl.replace(/\/+$/, '');
    }
    return 'http://localhost:3000';
  }

  if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('10.0.2.2')) {
    return envUrl.replace(/\/+$/, '');
  }

  // On native release build fallback to live Render backend
  return PRODUCTION_RENDER_URL;
};

/** Backup server from EXPO_PUBLIC_BACKEND_FALLBACK_URL, or null when failover isn't set up. */
export const getFallbackBackendUrl = (): string | null =>
  resolveFallbackUrl(getPrimaryBackendUrl(), process.env.EXPO_PUBLIC_BACKEND_FALLBACK_URL);

/**
 * The backend to use right now: the main server, or the backup while the main one is down
 * (see backendFailover.ts). Requests that still target the main server are switched by the
 * global fetch wrapper, so code that saved this URL once at startup is covered too.
 */
export const getBackendUrl = (): string => {
  const fallback = getFallbackBackendUrl();
  if (fallback && isPrimaryMarkedDown()) return fallback;
  return getPrimaryBackendUrl();
};

/** Every backend server this build may talk to (main first, then backup). */
export const getAllBackendUrls = (): string[] => {
  const fallback = getFallbackBackendUrl();
  return fallback ? [getPrimaryBackendUrl(), fallback] : [getPrimaryBackendUrl()];
};

export const BACKEND_URL = {
  toString: () => getBackendUrl(),
  valueOf: () => getBackendUrl(),
} as unknown as string;

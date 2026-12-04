// src/services/syncHealthReport.ts
//
// When the phone refuses a sync reply (manifest mismatch or guard rail), it tells the server,
// so the problem raises an alert instead of staying unseen on one phone. Kind and a short
// reason only: long numbers (amount sums) are masked. At most one report per kind every 10
// minutes; never throws, never waits.

import Constants from 'expo-constants';
import { apiFetch } from './apiClient';

const EVERY_MS = 10 * 60 * 1000;
const lastSent = new Map<string, number>();

/** Masks numbers of 4+ digits (amount sums in paise); row counts stay readable. */
export function maskReason(reason: string): string {
  return String(reason || '').replace(/\d{4,}/g, '#').slice(0, 300);
}

export function reportSyncProblem(kind: 'manifest' | 'guard_rail', reason: string): void {
  const now = Date.now();
  if (now - (lastSent.get(kind) ?? 0) < EVERY_MS) return;
  lastSent.set(kind, now);
  try {
    apiFetch('/sync/health-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, reason: maskReason(reason), appVersion: Constants.expoConfig?.version ?? '?' }),
    }).catch(() => {});
  } catch {
    // reporting must never break a sync
  }
}

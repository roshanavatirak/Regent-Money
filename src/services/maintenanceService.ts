// src/services/maintenanceService.ts
//
// Maintenance mode on the phone (docs/plans/maintenance-mode.md). The server answers every
// request with 503 { code: 'MAINTENANCE' } while it's on; this notices that answer on any
// request, and also asks GET /app/status on launch, on return to the app and every 30 s while
// the maintenance screen is up. A network error never counts as maintenance.

import { getBackendUrl } from '../config/api';
import { useMaintenanceStore } from '../store';
import { readMaintenance } from '../utils/maintenance';

export const MAINTENANCE_POLL_MS = 30_000;
let installed = false;

/** Watches every response for the server's maintenance answer. Safe to call more than once. */
export function installMaintenanceWatch(): void {
  if (installed || typeof globalThis.fetch !== 'function') return;
  installed = true;
  const baseFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (input: any, init?: any) => {
    const res = await baseFetch(input, init);
    if (res.status === 503) {
      res
        .clone()
        .json()
        .then((body) => {
          const m = readMaintenance(body);
          if (m?.on) useMaintenanceStore.getState().setInfo(m);
        })
        .catch(() => {});
    }
    return res;
  }) as typeof fetch;
}

/** Asks the server whether maintenance is on. Keeps the current state if it can't be reached. */
export async function checkMaintenance(): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${getBackendUrl()}/app/status`, { signal: controller.signal });
    if (!res.ok) return; // an older server without /app/status: nothing to do
    const m = readMaintenance(await res.json());
    if (m) useMaintenanceStore.getState().setInfo(m.on ? m : null);
  } catch {
    // offline or timed out: not maintenance
  } finally {
    clearTimeout(timer);
  }
}

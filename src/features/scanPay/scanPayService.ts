// src/features/scanPay/scanPayService.ts
//
// Scan & pay on the phone. The UPI app (Google Pay, PhonePe...) makes the payment; this app only
// opens it with the payee and amount filled in (UpiPayModule.kt) and records what it reports.
//
// A successful payment goes to POST /sync/scan-pay, which stores it like a payment notification:
// the bank SMS for the same UPI reference completes that row, and moves it if the bank names
// another account than the one picked here (backend/src/sync/scan-pay.util.ts).
// Saving that fails (offline) waits in a small queue and is sent again later.

import { NativeModules, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { create } from 'zustand';
import { mmkvStorage } from '../../db/mmkv';
import { apiFetch } from '../../services/apiClient';
import { syncService } from '../../services/syncService';
import { useAuthStore, useBankStore, useTransactionStore } from '../../store';

export interface UpiApp {
  packageName: string;
  name: string;
}

export type UpiStatus = 'SUCCESS' | 'FAILURE' | 'SUBMITTED' | 'UNKNOWN';

export interface UpiResult {
  status: UpiStatus;
  txnId?: string | null;
  /** The bank reference (RRN); the bank SMS carries the same one. */
  approvalRefNo?: string | null;
  responseCode?: string | null;
}

export interface ScanPayRecord {
  clientId: string;
  amount: number;
  payee: string;
  vpa: string;
  /** Left out: the server picks one from the payee's name. */
  category?: string;
  note?: string;
  bankProfileId?: string;
  referenceId?: string;
  app: string;
  timestamp: number;
}

export interface SavedPayment {
  id: string;
  bankProfileId: string | null;
  bankName: string | null;
  accountSuffix: string | null;
}

const Native = NativeModules.UpiPay as
  | { apps: () => Promise<UpiApp[]>; pay: (uri: string, pkg: string | null) => Promise<UpiResult> }
  | undefined;

/** Android only: iPhones don't let an app hear back from the UPI app. */
/**
 * Scan & pay needs native code that only builds from 1.0.71 have: the UpiPay module and the camera.
 * An older APK (or a dev build made before them) has neither, so the screen is never loaded there.
 */
export const scanPayAvailable =
  Platform.OS === 'android' && !!Native && !!requireOptionalNativeModule('ExpoCamera') && !!requireOptionalNativeModule('ExpoAudio');

/** The usual ones first. */
const PREFERRED = ['com.google.android.apps.nbu.paisa.user', 'com.phonepe.app', 'net.one97.paytm', 'in.org.npci.upiapp'];

export async function listUpiApps(): Promise<UpiApp[]> {
  if (!Native) return [];
  const apps = await Native.apps().catch(() => [] as UpiApp[]);
  const rank = (p: string) => (PREFERRED.includes(p) ? PREFERRED.indexOf(p) : PREFERRED.length);
  return [...apps].sort((a, b) => rank(a.packageName) - rank(b.packageName) || a.name.localeCompare(b.name));
}

/** Opens the UPI app; resolves when the person comes back. */
export async function payWithApp(uri: string, pkg: string): Promise<UpiResult> {
  if (!Native) throw new Error('Scan & pay works on Android phones.');
  return Native.pay(uri, pkg);
}

/* What the phone remembers: the last app, and the account each app paid from */

const PREFS_KEY = 'scan_pay_prefs';
const QUEUE_KEY = 'scan_pay_queue';

interface Prefs {
  lastApp: string | null;
}

const loadPrefs = (): Prefs => {
  try {
    return { lastApp: mmkvStorage.getObject<Prefs>(PREFS_KEY)?.lastApp ?? null };
  } catch {
    return { lastApp: null };
  }
};

export const useScanPayPrefs = create<Prefs & { remember: (app: string) => void }>((set) => ({
  ...loadPrefs(),
  remember: (app) => {
    const next: Prefs = { lastApp: app };
    mmkvStorage.setObject(PREFS_KEY, next);
    set(next);
  },
}));

export const newClientId = () => `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

/* Saving */

type Queued = ScanPayRecord & { userId: string };

const loadQueue = (): Queued[] => {
  try {
    return mmkvStorage.getObject<Queued[]>(QUEUE_KEY) ?? [];
  } catch {
    return [];
  }
};
const saveQueue = (q: Queued[]) => (q.length ? mmkvStorage.setObject(QUEUE_KEY, q) : mmkvStorage.delete(QUEUE_KEY));

async function post(record: ScanPayRecord): Promise<SavedPayment & { updatedBalance: number | null }> {
  const res = await apiFetch('/sync/scan-pay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const e: any = new Error(err.message || `Could not save this payment (error ${res.status}).`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

/** Shows the saved row at once; the sync that follows brings the server's version. */
function showLocally(record: ScanPayRecord, saved: SavedPayment & { updatedBalance: number | null }) {
  const bankId = saved.bankProfileId ?? null;
  if (bankId && saved.updatedBalance != null) useBankStore.getState().updateBankBalance(bankId, saved.updatedBalance);
  const txs = useTransactionStore.getState();
  const fields = { ...(record.category ? { category: record.category } : {}), merchant: record.payee, bankProfileId: bankId };
  if (txs.transactions.some((t: any) => t.id === saved.id)) txs.updateTransactionState(saved.id, fields);
  else
    txs.addTransactionState({
      id: saved.id,
      amount: record.amount,
      timestamp: record.timestamp,
      type: 'debit',
      status: 'cleared',
      detectedFrom: `app:${record.app}`,
      updatedAt: Date.now(),
      ...fields,
    });
  syncService.syncAfterWrite().catch(() => {});
}

/**
 * Saves a successful payment. Resolves with the saved row, or null when it waits in the queue
 * (no connection): it is sent with the next payment or the next time Scan & pay opens.
 */
export async function recordPayment(record: ScanPayRecord): Promise<SavedPayment | null> {
  try {
    const saved = await post(record);
    showLocally(record, saved);
    return saved;
  } catch (e: any) {
    // The server refused it (bad input): queuing it would only fail again
    if (e?.status && e.status >= 400 && e.status < 500) throw e;
    const userId = useAuthStore.getState().user?.id;
    if (userId) saveQueue([...loadQueue().filter((q) => q.clientId !== record.clientId), { ...record, userId }]);
    return null;
  }
}

/** Sends payments saved while offline. Safe to call often: each is sent once per call. */
export async function flushQueue(): Promise<void> {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return;
  let queue = loadQueue();
  for (const item of queue.filter((q) => q.userId === userId)) {
    const { userId: _u, ...record } = item;
    try {
      const saved = await post(record);
      showLocally(record, saved);
      queue = queue.filter((q) => q.clientId !== item.clientId);
    } catch (e: any) {
      if (e?.status && e.status >= 400 && e.status < 500) queue = queue.filter((q) => q.clientId !== item.clientId);
      else break;
    }
  }
  saveQueue(queue);
}

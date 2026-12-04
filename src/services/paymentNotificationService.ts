// src/services/paymentNotificationService.ts
//
// JS side of payment-app notification detection (native module "NotificationAccess",
// android/app/src/main/java/com/regentmoney/notif/). Android only.
//
// Detected payments are kept in an on-phone list and, with live sync on, sent to the account
// (POST /sync/direct-notification). The server matches each one with the bank SMS for the same
// payment, so nothing is counted twice.

import { NativeModules, Platform } from 'react-native';
import { mmkvStorage } from '../db/mmkv';

const CONSENT_KEY = 'payment_notif_consent_v1';

/**
 * Whether the feature's entry points are shown. Kept to dev builds until the privacy-policy
 * update and the Play Data safety form (Phase 4) are done.
 */
export const PAYMENT_NOTIF_FEATURE_VISIBLE = __DEV__;

/**
 * Send detected payments to the account. Needs the backend with /sync/direct-notification
 * deployed first (an older server answers 404 and payments then stay on the phone only).
 */
export const PAYMENT_NOTIF_LIVE_SYNC = true;

export interface PaymentNotifStatus {
  /** The user opted in inside the app (listener component switched on). */
  enabled: boolean;
  /** Notification access granted in Android settings. */
  accessGranted: boolean;
  /** Detection is running: enabled and granted. */
  active: boolean;
  brand: string;
  needsAutostartHelp: boolean;
  /** Detected payments are sent to the account. */
  liveSync: boolean;
  sdk: number;
}

export interface PaymentNotifSource {
  pkg: string;
  appName: string;
  kind: 'upi' | 'bank';
  installed: boolean;
  enabled: boolean;
}

export interface DetectedPayment {
  id: string;
  pkg: string;
  app: string;
  postTime: number;
  amount: number;
  type: 'debit' | 'credit';
  merchant: string;
  accountSuffix: string;
  bankName: string;
  referenceId: string | null;
}

export interface ShadowSummary {
  total: number;
  /** pkg -> outcome -> count ("parsed", "promo", "no_amount", ...). */
  stats: Record<string, Record<string, number>>;
  recent: DetectedPayment[];
}

const Native: any = Platform.OS === 'android' ? NativeModules.NotificationAccess : null;

const OFF: PaymentNotifStatus = {
  enabled: false,
  accessGranted: false,
  active: false,
  brand: '',
  needsAutostartHelp: false,
  liveSync: false,
  sdk: 0,
};

export const paymentNotificationService = {
  isSupported(): boolean {
    return !!Native;
  },

  /** The user accepted the disclosure at least once. */
  hasConsented(): boolean {
    return mmkvStorage.getBoolean(CONSENT_KEY) ?? false;
  },

  async getStatus(): Promise<PaymentNotifStatus> {
    if (!Native) return OFF;
    try {
      return await Native.getStatus();
    } catch (e) {
      console.warn('[PaymentNotif] getStatus failed:', e);
      return OFF;
    }
  },

  /**
   * After the disclosure: record consent, switch the listener on, and open the system
   * Notification access screen. Returns false if the settings screen couldn't be opened.
   */
  async optIn(): Promise<boolean> {
    if (!Native) return false;
    mmkvStorage.setBoolean(CONSENT_KEY, true);
    await Native.enable();
    await Native.setLiveSync(PAYMENT_NOTIF_LIVE_SYNC);
    return Native.openAccessSettings();
  },

  /**
   * Keeps the phone's live-sync switch in line with this build, e.g. for someone who opted in
   * while payments were only kept on the phone.
   */
  async alignLiveSync(status: PaymentNotifStatus): Promise<void> {
    if (!Native || !status.enabled || status.liveSync === PAYMENT_NOTIF_LIVE_SYNC) return;
    await Native.setLiveSync(PAYMENT_NOTIF_LIVE_SYNC);
  },

  async openAccessSettings(): Promise<boolean> {
    return Native ? Native.openAccessSettings() : false;
  },

  /** Stops detection immediately. Detected data is kept unless [clearData] is called. */
  async turnOff(): Promise<void> {
    if (!Native) return;
    await Native.disable();
  },

  async openAutostartSettings(): Promise<boolean> {
    return Native ? Native.openAutostartSettings() : false;
  },

  async getSources(): Promise<PaymentNotifSource[]> {
    if (!Native) return [];
    try {
      return JSON.parse(await Native.getSources());
    } catch (e) {
      console.warn('[PaymentNotif] getSources failed:', e);
      return [];
    }
  },

  async setSourceEnabled(pkg: string, enabled: boolean): Promise<void> {
    if (!Native) return;
    await Native.setSourceEnabled(pkg, enabled);
  },

  async getShadowSummary(limit = 10): Promise<ShadowSummary> {
    const empty: ShadowSummary = { total: 0, stats: {}, recent: [] };
    if (!Native) return empty;
    try {
      return JSON.parse(await Native.getShadowSummary(limit));
    } catch (e) {
      console.warn('[PaymentNotif] getShadowSummary failed:', e);
      return empty;
    }
  },

  /** Deletes all payments detected from notifications on this phone. */
  async clearData(): Promise<void> {
    if (!Native) return;
    await Native.clearData();
  },
};

export { sortSources, parseRate } from '../utils/paymentNotif';

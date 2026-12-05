/**
 * Apps whose payment notifications may be read.
 *
 * The phone downloads this list (GET /sync/notification-sources), so adding an app here and
 * deploying the server makes it available without an app release. Apps added here start
 * switched off on the phone until the person turns them on. The phone also has its own
 * built-in copy (android/app/src/main/java/com/regentmoney/notif/NotificationSources.kt).
 *
 * Besides these, the phone finds UPI apps on its own (apps that open upi:// links). Those too
 * start off and are read only after the person turns them on, so the server accepts them, but
 * never apps in NEVER_NOTIFICATION_SOURCES.
 */
export interface NotificationSource {
  appName: string;
  kind: 'upi' | 'bank';
  /** Bank apps: the bank whose accounts the notification belongs to. */
  bankName?: string;
}

export const NOTIFICATION_SOURCES: Record<string, NotificationSource> = {
  'com.google.android.apps.nbu.paisa.user': { appName: 'Google Pay', kind: 'upi' },
  'com.phonepe.app': { appName: 'PhonePe', kind: 'upi' },
  'net.one97.paytm': { appName: 'Paytm', kind: 'upi' },
  'in.org.npci.upiapp': { appName: 'BHIM', kind: 'upi' },
  'com.mobikwik_new': { appName: 'MobiKwik', kind: 'upi' },
  'com.naviapp': { appName: 'Navi', kind: 'upi' },
  'indwin.c3.shareapp': { appName: 'slice', kind: 'upi' },
  'com.dreamplug.androidapp': { appName: 'CRED', kind: 'upi' },
  'org.altruist.BajajExperia': { appName: 'Bajaj Pay', kind: 'upi' },
  'in.amazon.mShop.android.shopping': { appName: 'Amazon Pay', kind: 'upi' },
  'com.freecharge.android': { appName: 'Freecharge', kind: 'upi' },
  'money.super.payments': { appName: 'super.money', kind: 'upi' },
  'com.sbi.upi': { appName: 'BHIM SBI Pay', kind: 'upi', bankName: 'SBI' },
  'com.msf.kbank.mobile': { appName: 'Kotak', kind: 'bank', bankName: 'Kotak' },
  'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge': {
    appName: 'Kotak 811',
    kind: 'bank',
    bankName: 'Kotak',
  },
  'com.sbi.lotusintouch': { appName: 'YONO SBI', kind: 'bank', bankName: 'SBI' },
  'com.csam.icici.bank.imobile': { appName: 'ICICI iMobile', kind: 'bank', bankName: 'ICICI' },
  'com.snapwork.hdfc': { appName: 'HDFC Bank', kind: 'bank', bankName: 'HDFC' },
  'com.axis.mobile': { appName: 'Axis Mobile', kind: 'bank', bankName: 'Axis' },
};

/**
 * Apps that carry private messages: never read, even if they handle UPI (WhatsApp Pay,
 * Truecaller) or the person tries to turn them on. The phone has the same list built in and
 * also adds this one to it, so the server can block more apps but never unblock one.
 */
export const NEVER_NOTIFICATION_SOURCES: readonly string[] = [
  'com.whatsapp',
  'com.whatsapp.w4b',
  'org.telegram.messenger',
  'org.thoughtcrime.securesms',
  'com.truecaller',
  'com.google.android.apps.messaging',
  'com.samsung.android.messaging',
  'com.android.mms',
  'com.google.android.gm',
  'com.facebook.orca',
  'com.instagram.android',
  'com.snapchat.android',
];

/** Raised when the list changes, so phones know to replace their copy. */
export const NOTIFICATION_SOURCES_VERSION = 2;

/** What the phone downloads. */
export function notificationSourcesManifest() {
  return {
    version: NOTIFICATION_SOURCES_VERSION,
    apps: Object.entries(NOTIFICATION_SOURCES).map(([pkg, s]) => ({ pkg, ...s })),
    never: [...NEVER_NOTIFICATION_SOURCES],
  };
}

/**
 * The app a notification came from: one on the list, or a UPI app the phone found and the
 * person turned on (named by the phone). Null for apps that must never be read.
 */
export function resolveNotificationSource(pkg: string, appName?: string): NotificationSource | null {
  if (NEVER_NOTIFICATION_SOURCES.includes(pkg)) return null;
  const listed = NOTIFICATION_SOURCES[pkg];
  if (listed) return listed;
  const name = (appName || '').replace(/[^\p{L}\p{N} .&'-]/gu, '').trim().slice(0, 40);
  return { appName: name || 'UPI app', kind: 'upi' };
}

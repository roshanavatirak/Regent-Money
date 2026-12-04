/**
 * Apps whose payment notifications may be ingested. Mirrors the phone's allow-list
 * (android/app/src/main/java/com/regentmoney/notif/NotificationSources.kt): anything else is
 * refused, so a modified client can't turn arbitrary notifications into transactions.
 */
export interface NotificationSource {
  appName: string;
  /** Bank apps: the bank whose accounts the notification belongs to. */
  bankName?: string;
}

export const NOTIFICATION_SOURCES: Record<string, NotificationSource> = {
  'com.google.android.apps.nbu.paisa.user': { appName: 'Google Pay' },
  'com.phonepe.app': { appName: 'PhonePe' },
  'net.one97.paytm': { appName: 'Paytm' },
  'in.org.npci.upiapp': { appName: 'BHIM' },
  'com.mobikwik_new': { appName: 'MobiKwik' },
  'com.naviapp': { appName: 'Navi' },
  'indwin.c3.shareapp': { appName: 'slice' },
  'com.dreamplug.androidapp': { appName: 'CRED' },
  'org.altruist.BajajExperia': { appName: 'Bajaj Pay' },
  'in.amazon.mShop.android.shopping': { appName: 'Amazon Pay' },
  'com.freecharge.android': { appName: 'Freecharge' },
  'money.super.payments': { appName: 'super.money' },
  'com.sbi.upi': { appName: 'BHIM SBI Pay', bankName: 'SBI' },
  'com.msf.kbank.mobile': { appName: 'Kotak', bankName: 'Kotak' },
  'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge': {
    appName: 'Kotak 811',
    bankName: 'Kotak',
  },
  'com.sbi.lotusintouch': { appName: 'YONO SBI', bankName: 'SBI' },
  'com.csam.icici.bank.imobile': {
    appName: 'ICICI iMobile',
    bankName: 'ICICI',
  },
  'com.snapwork.hdfc': { appName: 'HDFC Bank', bankName: 'HDFC' },
  'com.axis.mobile': { appName: 'Axis Mobile', bankName: 'Axis' },
};

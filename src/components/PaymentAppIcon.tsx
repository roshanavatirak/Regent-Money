import React from 'react';
import { Image, View, type ImageSourcePropType } from 'react-native';
import { BankIcon } from './BankIcon';

/** Logos by Android package id; the ids match BUILT_IN in NotificationSources.kt. */
const LOGOS: Record<string, ImageSourcePropType> = {
  'com.google.android.apps.nbu.paisa.user': require('../../assets/Payment apps logo/gpay.png'),
  'com.phonepe.app': require('../../assets/Payment apps logo/phonepe.png'),
  'net.one97.paytm': require('../../assets/Payment apps logo/paytm.png'),
  'in.org.npci.upiapp': require('../../assets/Payment apps logo/bhim.png'),
  'com.mobikwik_new': require('../../assets/Payment apps logo/mobikwik.png'),
  'com.naviapp': require('../../assets/Payment apps logo/navi.png'),
  'indwin.c3.shareapp': require('../../assets/Payment apps logo/slice.png'),
  'com.dreamplug.androidapp': require('../../assets/Payment apps logo/cred.png'),
  'org.altruist.BajajExperia': require('../../assets/Payment apps logo/bajaj_pay.png'),
  'in.amazon.mShop.android.shopping': require('../../assets/Payment apps logo/amazon_pay.png'),
  'com.freecharge.android': require('../../assets/Payment apps logo/freecharge.png'),
  'money.super.payments': require('../../assets/Payment apps logo/super_money.png'),
  'com.sbi.upi': require('../../assets/Payment apps logo/bhim_sbi_pay.png'),
  'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge': require('../../assets/Payment apps logo/kotak811.png'),
  'com.sbi.lotusintouch': require('../../assets/Payment apps logo/yono_sbi.png'),
  'com.csam.icici.bank.imobile': require('../../assets/Payment apps logo/icici.png'),
  'com.snapwork.hdfc': require('../../assets/Payment apps logo/hdfc.png'),
  'com.axis.mobile': require('../../assets/Payment apps logo/axis.png'),
};

const KOTAK_BANK = 'com.msf.kbank.mobile';

/** Names said by a screen reader for the logos above. */
const NAMES: Record<string, string> = {
  'com.google.android.apps.nbu.paisa.user': 'Google Pay',
  'com.phonepe.app': 'PhonePe',
  'net.one97.paytm': 'Paytm',
  'in.org.npci.upiapp': 'BHIM',
  'com.mobikwik_new': 'MobiKwik',
  'com.naviapp': 'Navi',
  'indwin.c3.shareapp': 'slice',
  'com.dreamplug.androidapp': 'CRED',
  'org.altruist.BajajExperia': 'Bajaj Pay',
  'in.amazon.mShop.android.shopping': 'Amazon Pay',
  'com.freecharge.android': 'Freecharge',
  'money.super.payments': 'super.money',
  'com.sbi.upi': 'BHIM SBI Pay',
  'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge': 'Kotak 811',
  'com.sbi.lotusintouch': 'YONO SBI',
  'com.csam.icici.bank.imobile': 'ICICI iMobile',
  'com.snapwork.hdfc': 'HDFC Bank',
  'com.axis.mobile': 'Axis Mobile',
  [KOTAK_BANK]: 'Kotak Bank',
};

export const paymentAppName = (pkg: string): string | undefined => NAMES[pkg];

/** A payment app's logo in a rounded tile; `fallback` is shown for apps without one. */
export const PaymentAppIcon = ({
  pkg,
  size = 38,
  radius = 12,
  fallback,
}: {
  pkg: string;
  size?: number;
  radius?: number;
  fallback: React.ReactElement;
}) => {
  const logo = LOGOS[pkg];
  if (!logo && pkg !== KOTAK_BANK) return fallback;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {logo ? <Image source={logo} style={{ width: size, height: size }} /> : <BankIcon code="KKBK" name="Kotak" size={size} />}
      {/* Outline on top, so white logos still read as a tile on the white card */}
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: radius, borderWidth: 1, borderColor: 'rgba(11, 31, 23, 0.08)' }}
      />
    </View>
  );
};

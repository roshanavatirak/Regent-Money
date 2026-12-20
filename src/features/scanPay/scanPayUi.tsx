// Shared look of the Scan & pay screens (designs: the "Scan & pay" canvas).

import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Font from 'expo-font';
import { getBankCode } from '../../constants/bankBrand';
import { BankIcon } from '../../components/BankIcon';
import { shortFor } from '../creditCards/issuers';
import type { BankProfileType } from '../../store';

export const FOREST = '#0B3D2C';
export const LIME = '#B8F36B';
export const INK = '#0B1F17';
export const MUTED = '#5B6B63';
export const LINE = '#E1E9E4';
export const PAGE = '#F3F6F4';

export const inr = (n: number) =>
  `₹${(Math.round(n * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

export const fonts = () => ({
  display: Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined,
  body: Font.isLoaded('Figtree_500Medium') ? 'Figtree_500Medium' : undefined,
  semi: Font.isLoaded('Figtree_600SemiBold') ? 'Figtree_600SemiBold' : undefined,
  bold: Font.isLoaded('Figtree_700Bold') ? 'Figtree_700Bold' : undefined,
});

/** fontFamily when loaded, else the same weight from the system font. */
export const face = (family: string | undefined, weight: '500' | '600' | '700' | '800') =>
  family ? { fontFamily: family } : { fontWeight: weight };

/** "HDFC •• 4020" */
export const accountLabel = (b: Pick<BankProfileType, 'bankName' | 'accountNumberSuffix'>) =>
  `${shortFor(b.bankName || 'Bank')}${b.accountNumberSuffix ? ` •• ${b.accountNumberSuffix}` : ''}`;

/** The payee's two-letter badge. */
export function PayeeBadge({ text, size = 34, bg = FOREST, fg = LIME }: { text: string; size?: number; bg?: string; fg?: string }) {
  const f = fonts();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: fg, fontSize: Math.round(size * 0.38), ...face(f.bold, '800') }}>{text}</Text>
    </View>
  );
}

/** The bank's logo in a white coin, with a lime ring and tick when picked. */
export function AccountLogo({ bank, size = 30, on = false }: { bank: Pick<BankProfileType, 'bankName'>; size?: number; on?: boolean }) {
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: '#FFFFFF',
          borderWidth: on ? 2 : 1,
          borderColor: on ? LIME : LINE,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <BankIcon code={getBankCode(bank.bankName)} name={bank.bankName} size={size - (on ? 6 : 4)} />
      </View>
      {on ? (
        <View
          style={{
            position: 'absolute',
            right: -3,
            bottom: -3,
            width: 15,
            height: 15,
            borderRadius: 8,
            backgroundColor: LIME,
            borderWidth: 2,
            borderColor: FOREST,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Feather name="check" size={8} color={FOREST} />
        </View>
      ) : null}
    </View>
  );
}

/** A "Pay from" choice: bank logo, short name and the last four digits. */
export function AccountChip({
  bank,
  on = false,
  onPress,
  dark = false,
  role = 'radio',
}: {
  bank: Pick<BankProfileType, 'bankName' | 'accountNumberSuffix'>;
  on?: boolean;
  onPress: () => void;
  dark?: boolean;
  role?: 'radio' | 'button';
}) {
  const f = fonts();
  const ink = on ? '#FFFFFF' : dark ? '#F1F5F3' : INK;
  const sub = on ? LIME : dark ? 'rgba(255,255,255,0.55)' : MUTED;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { selected: on } : undefined}
      accessibilityLabel={accountLabel(bank)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        height: 46,
        paddingLeft: 6,
        paddingRight: 15,
        borderRadius: 23,
        borderWidth: 1,
        backgroundColor: on ? FOREST : dark ? 'rgba(255,255,255,0.06)' : '#FFFFFF',
        borderColor: on ? FOREST : dark ? 'rgba(255,255,255,0.14)' : LINE,
        transform: [{ scale: pressed ? 0.97 : 1 }],
        shadowColor: '#0B3D2C',
        shadowOpacity: on ? 0.22 : 0.06,
        shadowRadius: on ? 10 : 6,
        shadowOffset: { width: 0, height: on ? 4 : 2 },
        elevation: on ? 4 : 1,
      })}
    >
      <AccountLogo bank={bank} size={34} on={on} />
      <View>
        <Text style={{ color: ink, fontSize: 13.5, lineHeight: 16, ...face(f.bold, '800') }}>{shortFor(bank.bankName || 'Bank')}</Text>
        {bank.accountNumberSuffix ? (
          <Text style={{ color: sub, fontSize: 11, lineHeight: 13, letterSpacing: 0.6, ...face(f.semi, '600') }}>•• {bank.accountNumberSuffix}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

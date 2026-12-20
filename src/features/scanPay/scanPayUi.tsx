// Shared look of the Scan & pay screens (designs: the "Scan & pay" canvas).

import React from 'react';
import { Text, View } from 'react-native';
import * as Font from 'expo-font';
import { bankBrandColor } from '../../constants/bankBrand';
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

export const accountDot = (b: Pick<BankProfileType, 'bankName'>) => bankBrandColor(b.bankName);

/** The payee's two-letter badge. */
export function PayeeBadge({ text, size = 34, bg = FOREST, fg = LIME }: { text: string; size?: number; bg?: string; fg?: string }) {
  const f = fonts();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: fg, fontSize: Math.round(size * 0.38), ...face(f.bold, '800') }}>{text}</Text>
    </View>
  );
}

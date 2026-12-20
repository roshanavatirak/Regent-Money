// src/components/MerchantLogo.tsx
//
// A payment's tile: the brand's logo when it is a known brand (constants/brandMatch) and logos are
// switched on (EXPO_PUBLIC_BRAND_LOGOS), else the tag icon, exactly as before.
//
//   <MerchantLogo names={[tx.merchant, tx.upiId]} category={tx.category} variant="soft" size={42} />

import React from 'react';
import { Image, StyleProp, View, ViewStyle } from 'react-native';
import { CategoryIcon } from './CategoryIcon';
import { matchBrand } from '../constants/brandMatch';
import { BRAND_LOGOS, BRAND_LOGOS_ON } from '../constants/brandLogos';
import { useTheme } from '../store';
import type { CategoryIconName } from '../constants/categories';

interface MerchantLogoProps {
  /** Names to look for a brand in: merchant, payee, UPI ID. */
  names: (string | null | undefined)[];
  /** Tag icon shown when there is no logo. */
  category?: string;
  /** Glyph for the tag tile when there is no logo */
  icon?: CategoryIconName;
  size?: number;
  variant?: 'solid' | 'soft';
  style?: StyleProp<ViewStyle>;
}

/** The logo for these names, or null (logos off, or not a known brand). */
export function brandLogoFor(names: (string | null | undefined)[]) {
  if (!BRAND_LOGOS_ON) return null;
  const id = matchBrand(...names);
  return id ? BRAND_LOGOS[id] ?? null : null;
}

export const MerchantLogo: React.FC<MerchantLogoProps> = ({ names, category, icon, size = 52, variant = 'solid', style }) => {
  const { isDark } = useTheme();
  const logo = brandLogoFor(names);
  if (!logo) return <CategoryIcon category={category} icon={icon} size={size} variant={variant} style={style} />;
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.32),
          overflow: 'hidden',
          backgroundColor: '#FFFFFF',
          // Keeps white logos from melting into a white card
          borderWidth: 1,
          borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.07)',
        },
        style,
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image source={logo} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
    </View>
  );
};

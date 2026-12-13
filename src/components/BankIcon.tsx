import React, { useState } from 'react';
import { View, Image, Platform, StyleProp, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { parse, SvgAst, type JsxAST } from 'react-native-svg';
import { BANK_LOGO_SVGS } from '../constants/bankLogoSvgs';
import { resolveBankCode } from '../constants/bankBrand';
import { PfLogo } from '../features/pf/PfLogo';

export const LOCAL_SVG_MAP: { [key: string]: any } = {
  'AIRP': require('../../assets/Banks logo/airp.svg'),
  'BARB': require('../../assets/Banks logo/bob.svg'),
  'BKID': require('../../assets/Banks logo/boi.svg'),
  'CNRB': require('../../assets/Banks logo/cnrb.svg'),
  'HDFC': require('../../assets/Banks logo/hdfc.svg'),
  'ICIC': require('../../assets/Banks logo/icic.svg'),
  'IDFB': require('../../assets/Banks logo/idfc.svg'),
  'IDIB': require('../../assets/Banks logo/idib.svg'),
  'IPOS': require('../../assets/Banks logo/ippb.svg'),
  'JIOP': require('../../assets/Banks logo/jiop.svg'),
  'KKBK': require('../../assets/Banks logo/kkbk.svg'),
  'MAHB': require('../../assets/Banks logo/mahb.svg'),
  'NESF': require('../../assets/Banks logo/slice.svg'),
  'PUNB': require('../../assets/Banks logo/punb.svg'),
  'PYTM': require('../../assets/Banks logo/pytm.svg'),
  'SBIN': require('../../assets/Banks logo/sbi.svg'),
  'UBIN': require('../../assets/Banks logo/ubin.svg'),
  'UTIB': require('../../assets/Banks logo/axis.svg'),
  'YESB': require('../../assets/Banks logo/yesb.svg'),
};

export { resolveBankCode };

/*
 * Bank logos on phones are drawn with react-native-svg as plain native views, so they are part
 * of the first frame of a screen or sheet. Skia's <Canvas> drew into its own GPU surface and
 * showed nothing until Android handed that surface over, which inside a sliding Modal (the bank
 * sheet) left an empty white circle for 2-3 seconds. The SVG text is bundled in
 * constants/bankLogoSvgs.ts (generated from assets/Banks logo) and each logo is parsed once.
 */
const astCache = new Map<string, JsxAST | null>();
const logoAst = (code: string): JsxAST | null => {
  if (!astCache.has(code)) {
    const xml = BANK_LOGO_SVGS[code];
    let ast: JsxAST | null = null;
    try {
      ast = xml ? parse(xml) : null;
    } catch {
      ast = null;
    }
    astCache.set(code, ast);
  }
  return astCache.get(code) ?? null;
};

const NativeSvgIcon = React.memo(({ code, size }: { code: string; size: number }) => {
  const ast = logoAst(code);
  const target = size * 0.75;
  if (!ast) {
    return <MaterialCommunityIcons name="bank" size={Math.round(size * 0.55)} color="#2dba4e" />;
  }
  return <SvgAst ast={ast} override={{ width: target, height: target }} />;
});

const WebSvgIcon = ({ source, size }: { source: any; size: number }) => {
  const [hasError, setHasError] = useState(false);
  const targetSize = size * 0.75;

  if (hasError) {
    return (
      <View style={{ width: targetSize, height: targetSize, alignItems: 'center', justifyContent: 'center' }}>
        <MaterialCommunityIcons name="bank" size={size * 0.55} color="#2dba4e" />
      </View>
    );
  }

  const imageSource = typeof source === 'string' ? { uri: source } : (source?.default || source);

  return (
    <Image
      source={imageSource}
      style={{ width: targetSize, height: targetSize }}
      resizeMode="contain"
      onError={() => setHasError(true)}
    />
  );
};

const LocalSvgIcon = ({ code, source, size }: { code: string; source: any; size: number }) => {
  if (Platform.OS === 'web') {
    return <WebSvgIcon source={source} size={size} />;
  }
  return <NativeSvgIcon code={code} size={size} />;
};

/** True when this bank has its own logo (not the generic bank symbol or the cash icon). */
export const hasBankLogo = (code: string, name: string): boolean =>
  code !== 'CASH' && (name || '').trim().toLowerCase() !== 'cash' && !!LOCAL_SVG_MAP[resolveBankCode(name, undefined, code)];

export const BankIcon = ({
  code,
  name,
  size = 40,
  style,
}: {
  code: string;
  name: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) => {
  // The cash wallet is stored as an account named "Cash": show a cash icon, not a bank.
  if (code === 'CASH' || (name || '').trim().toLowerCase() === 'cash') {
    return (
      <View
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: '#E3F2E8',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          },
          style,
        ]}
      >
        <MaterialCommunityIcons name="cash" size={Math.round(size * 0.58)} color="#0B3D2C" />
      </View>
    );
  }

  // The EPFO account (bank name "EPF"), where goals list it
  if ((name || '').trim().toUpperCase() === 'EPF') {
    return (
      <View style={[{ flexShrink: 0 }, style]}>
        <PfLogo size={size} />
      </View>
    );
  }

  const resolved = resolveBankCode(name, undefined, code);
  const localSource = LOCAL_SVG_MAP[resolved];

  const baseStyle: ViewStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  };

  if (localSource) {
    return (
      <View style={[baseStyle, style]}>
        <LocalSvgIcon code={resolved} source={localSource} size={size} />
      </View>
    );
  }

  // Consistent fallback logo for other banks: white background and symbols in green (#2dba4e)
  return (
    <View
      style={[
        baseStyle,
        {
          borderWidth: 1,
          borderColor: 'rgba(45, 186, 78, 0.18)',
        },
        style,
      ]}
    >
      <MaterialCommunityIcons name="bank" size={Math.round(size * 0.55)} color="#2dba4e" />
    </View>
  );
};

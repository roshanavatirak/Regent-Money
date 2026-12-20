// The card at the top of the Add credit card sheet. It looks like the real card: the issuer's
// colours as a gradient, a soft pattern, a chip, and the typed name and last 4 digits. Picking
// another bank fades the new colours in and sweeps a shine across the card.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

type Stops = readonly [string, string, string];

export interface CardPalette {
  /** Changes when the colours change; drives the fade. */
  key: string;
  /** Dark corner to light corner. */
  stops: Stops;
  /** Colour of the pattern lines. */
  pattern: string;
}

/** Hand-picked colours for the issuers shown as tiles. */
const PALETTES: Record<string, Stops> = {
  HDFC: ['#061C4A', '#0F4C9C', '#2B7DE0'],
  'SBI Card': ['#08183F', '#1F4E9D', '#1BA3DD'],
  ICICI: ['#3E0610', '#9E1B32', '#E8642C'],
  Axis: ['#2A0715', '#861F41', '#C25578'],
  Kotak: ['#3F040C', '#C8102E', '#F0603E'],
  Amex: ['#0B2E57', '#2B6CB5', '#9CC3E6'],
  'IDFC First': ['#2C060B', '#9C1D26', '#D2533F'],
  IndusInd: ['#22061A', '#7A1C38', '#B0647A'],
  RBL: ['#0A1440', '#21409A', '#5B7FE6'],
};

const FOREST_STOPS: Stops = ['#04190F', '#0B3D2C', '#24704F'];

const hex = (c: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  const n = m ? parseInt(m[1], 16) : 0x0b3d2c;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** Mixes a colour toward black (amount < 0) or white (amount > 0). */
const shade = (c: string, amount: number) => {
  const to = amount < 0 ? 0 : 255;
  const a = Math.abs(amount);
  return `#${hex(c)
    .map((v) => Math.round(v + (to - v) * a).toString(16).padStart(2, '0'))
    .join('')}`;
};

/** The card's colours for an issuer tile ("HDFC"), else built from the bank's brand colour. */
export function cardPalette(short: string, brandColor: string | null): CardPalette {
  const stops = PALETTES[short] ?? (brandColor ? ([shade(brandColor, -0.6), brandColor, shade(brandColor, 0.3)] as const) : FOREST_STOPS);
  return { key: stops.join(), stops, pattern: shade(stops[2], 0.5) };
}

export function CardGradient({ palette }: { palette: CardPalette }) {
  return (
    <>
      <LinearGradient colors={palette.stops} locations={[0, 0.55, 1]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 340 210" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <RadialGradient id="glow" cx="85%" cy="5%" r="75%">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.28" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="340" height="210" fill="url(#glow)" />
        {[70, 100, 130, 160, 190].map((r) => (
          <Circle key={r} cx="330" cy="215" r={r} stroke={palette.pattern} strokeOpacity={0.16} strokeWidth={1.2} fill="none" />
        ))}
        <Path d="M-10 150 C 70 110, 140 190, 230 140 S 360 120, 360 120" stroke="#FFFFFF" strokeOpacity={0.07} strokeWidth={18} fill="none" />
      </Svg>
    </>
  );
}

export function CreditCardPreview({
  palette,
  logo,
  bankLabel,
  cardName,
  last4,
  facts,
}: {
  palette: CardPalette;
  logo: React.ReactNode;
  bankLabel: string;
  cardName: string;
  last4: string;
  facts: { label: string; value: string }[];
}) {
  // The colours shown under the new ones while they fade in
  const [layers, setLayers] = useState({ prev: palette, cur: palette });
  if (layers.cur.key !== palette.key) setLayers({ prev: layers.cur, cur: palette });

  const width = useSharedValue(340);
  const sweep = useSharedValue(1);
  const scale = useSharedValue(1);
  useEffect(() => {
    sweep.value = 0;
    sweep.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) });
    scale.value = withSequence(withTiming(0.97, { duration: 110 }), withSpring(1, { damping: 12, stiffness: 180 }));
  }, [palette.key, sweep, scale]);

  const cardStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const shineStyle = useAnimatedStyle(() => ({
    opacity: sweep.value < 1 ? 1 : 0,
    transform: [{ translateX: -width.value * 0.7 + sweep.value * width.value * 1.7 }, { rotate: '20deg' }],
  }));

  const name = cardName.trim();
  const digits = last4.padEnd(4, '•');

  return (
    <Animated.View style={[s.shadow, { shadowColor: palette.stops[1] }, cardStyle]}>
      <View style={s.card} onLayout={(e) => (width.value = e.nativeEvent.layout.width)}>
        <CardGradient palette={layers.prev} />
        <Animated.View key={layers.cur.key} entering={FadeIn.duration(420)} style={StyleSheet.absoluteFill}>
          <CardGradient palette={layers.cur} />
        </Animated.View>
        <Animated.View pointerEvents="none" style={[s.shine, shineStyle]}>
          <LinearGradient
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.26)', 'rgba(255,255,255,0)'] as const}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <View style={s.top}>
          <View style={s.bank}>
            <View style={s.logo}>{logo}</View>
            <Text style={s.bankName} numberOfLines={1}>{bankLabel}</Text>
          </View>
          <MaterialCommunityIcons name="contactless-payment" size={24} color="rgba(255,255,255,0.85)" />
        </View>

        <LinearGradient colors={['#F4E3A1', '#C9A44C', '#EBD385'] as const} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.chip}>
          <View style={s.chipLineH} />
          <View style={s.chipLineV} />
        </LinearGradient>

        <Text style={s.number}>•••• •••• •••• {digits}</Text>
        <Text style={[s.name, !name && s.namePlaceholder]} numberOfLines={1}>{name || 'Card name'}</Text>

        <View style={s.facts}>
          {facts.map((f) => (
            <View key={f.label} style={s.fact}>
              <Text style={s.factLabel}>{f.label}</Text>
              <Text style={s.factValue} numberOfLines={1}>{f.value}</Text>
            </View>
          ))}
        </View>
      </View>
    </Animated.View>
  );
}

const TEXT_SHADOW = { textShadowColor: 'rgba(0,0,0,0.3)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 };

const s = StyleSheet.create({
  shadow: { borderRadius: 22, shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 10 },
  card: {
    minHeight: 206,
    borderRadius: 22,
    paddingHorizontal: 20,
    paddingVertical: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  shine: { position: 'absolute', top: -80, bottom: -80, width: 90, left: 0 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bank: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  logo: { width: 30, height: 30, borderRadius: 8, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  bankName: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', flexShrink: 1, ...TEXT_SHADOW },
  chip: { width: 42, height: 31, borderRadius: 7, marginTop: 18, overflow: 'hidden', borderWidth: 0.5, borderColor: 'rgba(120,90,20,0.5)' },
  chipLineH: { position: 'absolute', left: 0, right: 0, top: 15, height: 1, backgroundColor: 'rgba(120,90,20,0.45)' },
  chipLineV: { position: 'absolute', top: 0, bottom: 0, left: 20, width: 1, backgroundColor: 'rgba(120,90,20,0.45)' },
  number: { color: '#FFFFFF', fontSize: 19, fontWeight: '700', letterSpacing: 2.6, marginTop: 12, fontVariant: ['tabular-nums'], ...TEXT_SHADOW },
  name: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', letterSpacing: 1.4, marginTop: 6, textTransform: 'uppercase', ...TEXT_SHADOW },
  namePlaceholder: { color: 'rgba(255,255,255,0.45)' },
  facts: { flexDirection: 'row', gap: 22, marginTop: 12 },
  fact: { flexShrink: 1 },
  factLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  factValue: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', marginTop: 2, ...TEXT_SHADOW },
});

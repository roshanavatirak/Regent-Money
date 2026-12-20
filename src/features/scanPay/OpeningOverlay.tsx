// "Opening Google Pay…": shown from the tap until the UPI app is on screen. Android takes 1–3 s to
// bring another app up, and a screen that doesn't react in that time looks like the tap was missed.

import React, { useEffect } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  ZoomIn,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { PaymentAppIcon } from '../../components/PaymentAppIcon';
import type { UpiApp } from './scanPayService';
import { FOREST, INK, LIME, MUTED, face, fonts, inr } from './scanPayUi';

const RM = ReduceMotion.System;

/** Calls onGone once the app has left the screen (the UPI app is up), or after `timeout` ms. */
export function useWhileOpening(active: boolean, onGone: () => void, timeout = 8000) {
  useEffect(() => {
    if (!active) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') onGone();
    });
    const t = setTimeout(onGone, timeout);
    return () => {
      sub.remove();
      clearTimeout(t);
    };
  }, [active, onGone, timeout]);
}

export function OpeningOverlay({ app, amount }: { app: UpiApp; amount?: number }) {
  const f = fonts();
  const spin = useSharedValue(0);

  useEffect(() => {
    spin.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.linear, reduceMotion: RM }), -1, false));
    return () => cancelAnimation(spin);
  }, [spin]);

  const ring = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));

  return (
    <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(160)} style={s.backdrop} accessibilityLiveRegion="polite">
      <Animated.View entering={ZoomIn.duration(240).reduceMotion(RM)} style={s.card}>
        <View style={s.iconWrap}>
          <Animated.View style={[s.ring, ring]} />
          <View style={s.icon}>
            <PaymentAppIcon pkg={app.packageName} size={40} radius={10} fallback={<Feather name="smartphone" size={26} color={FOREST} />} />
          </View>
        </View>
        <Text style={[s.title, face(f.bold, '800')]}>Opening {app.name}</Text>
        {amount ? <Text style={[s.sub, face(f.body, '500')]}>{inr(amount)} ready to pay</Text> : null}
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(7,17,13,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
    elevation: 50,
  },
  card: {
    width: 240,
    paddingVertical: 26,
    paddingHorizontal: 20,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  iconWrap: { width: 84, height: 84, alignItems: 'center', justifyContent: 'center' },
  ring: {
    position: 'absolute',
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 3,
    borderColor: '#E3F2E8',
    borderTopColor: FOREST,
    borderRightColor: LIME,
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1E9E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: INK, fontSize: 17, marginTop: 16 },
  sub: { color: MUTED, fontSize: 13.5, marginTop: 4 },
});

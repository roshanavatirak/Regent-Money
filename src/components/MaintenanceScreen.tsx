// src/components/MaintenanceScreen.tsx
//
// Full-screen "We'll be right back." shown to everyone but admins while maintenance mode is on
// (canvas boards M1 and M2, docs/plans/maintenance-mode.md). No buttons: the app checks again by
// itself (maintenanceService). When it ends, "We're back." shows for a moment and the app opens
// where the person left off.
//
// Signed out, an admin can still reach the sign-in screens: hold the Regent Money wordmark for
// two seconds. Anyone else who signs in is stopped by the server's answer and sees this again.

import React, { useEffect } from 'react';
import { View, Text, StyleSheet, Modal, BackHandler, Pressable } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ZoomIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque';
import { useMaintenanceStore, useAuthStore } from '../store';
import { formatBackBy, DEFAULT_MAINTENANCE_MESSAGE } from '../utils/maintenance';

const C = {
  bg: '#F3F6F4',
  ink: '#0B1F17',
  body: '#3A4A42',
  muted: '#5E7A6C',
  line: '#E1E9E4',
  mist: '#E3F2E8',
  forest: '#0B3D2C',
  forestRim: '#2F5E48',
  green: '#16A34A',
  lime: '#B8F36B',
  amber: '#E8A317',
};

/** How long "We're back." stays before the app shows. */
export const BACK_SCREEN_MS = 1400;

const EMBLEM = 232;

function Emblem({ back }: { back: boolean }) {
  const reduceMotion = useReducedMotion();
  const spin = useSharedValue(0);
  useEffect(() => {
    if (back || reduceMotion) return;
    spin.value = withRepeat(withTiming(360, { duration: 14000, easing: Easing.linear }), -1, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [back, reduceMotion]);
  const arc = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));

  return (
    <View style={s.emblem}>
      <View style={[s.outerRing, { borderColor: back ? 'rgba(22,163,74,0.45)' : 'rgba(11,61,44,0.16)' }]} />
      {!back && (
        <Animated.View style={[StyleSheet.absoluteFill, arc]} pointerEvents="none">
          <Svg width={EMBLEM} height={EMBLEM}>
            <Circle
              cx={EMBLEM / 2}
              cy={EMBLEM / 2}
              r={EMBLEM / 2 - 2}
              stroke={C.green}
              strokeWidth={2}
              strokeLinecap="round"
              fill="none"
              strokeDasharray="70 646"
            />
          </Svg>
        </Animated.View>
      )}
      <View style={s.innerRing}>
        {back ? (
          <Animated.View entering={ZoomIn.duration(380)} style={[s.coin, { backgroundColor: C.lime }]}>
            <Feather name="check" size={40} color={C.forest} />
          </Animated.View>
        ) : (
          <View style={[s.coin, { backgroundColor: C.forest }]}>
            <Text style={s.coinText}>₹</Text>
          </View>
        )}
      </View>
      {!back && (
        <View style={s.badge}>
          <Feather name="tool" size={17} color={C.forest} />
        </View>
      )}
    </View>
  );
}

/** The screen itself (M1, or M2 when back). Also used for the admin preview. */
export function MaintenanceView({
  message,
  until,
  back = false,
  onHoldWordmark,
}: {
  message: string;
  until: string | null;
  back?: boolean;
  onHoldWordmark?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [fontsLoaded] = useFonts({ BricolageGrotesque_800ExtraBold });
  const display = fontsLoaded ? { fontFamily: 'BricolageGrotesque_800ExtraBold' } : { fontWeight: '800' as const };
  const backBy = formatBackBy(until);
  const ringColor = back ? 'rgba(11,61,44,0.14)' : 'rgba(184,243,107,0.13)';

  return (
    <View
      style={[s.screen, { paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
      accessibilityViewIsModal
    >
      <View pointerEvents="none" style={s.bigRing} />

      <Pressable onLongPress={onHoldWordmark} delayLongPress={2000} style={s.wordmarkRow} accessible={false}>
        <Text style={[s.wordmark, display]}>
          Regent <Text style={{ color: C.green }}>Money</Text>
        </Text>
      </Pressable>

      <Animated.View entering={FadeInDown.duration(500)} style={s.middle}>
        <Emblem back={back} />
        <View style={s.textBlock}>
          <View style={s.chip}>
            <View style={[s.dot, { backgroundColor: back ? C.green : C.amber }]} />
            <Text style={s.chipText}>{back ? 'All running' : 'Scheduled maintenance'}</Text>
          </View>
          <Text style={[s.title, display]} accessibilityRole="header">
            {back ? 'We’re back.' : 'We’ll be right back.'}
          </Text>
          <Text style={s.sub}>{back ? 'Opening Regent…' : message || DEFAULT_MAINTENANCE_MESSAGE}</Text>
        </View>
      </Animated.View>

      <Animated.View
        entering={FadeIn.delay(120).duration(500)}
        style={[s.panel, back ? s.panelBack : s.panelOn]}
        accessible
        accessibilityLabel={
          back ? 'Back online' : backBy ? `Expected back ${backBy.time} ${backBy.ampm}, ${backBy.day}` : 'Back soon'
        }
      >
        <View pointerEvents="none" style={[s.panelRing, s.panelRingBig, { borderColor: ringColor }]} />
        <View pointerEvents="none" style={[s.panelRing, s.panelRingSmall, { borderColor: ringColor }]} />
        {back ? (
          <>
            <Text style={[s.panelLabel, { color: 'rgba(11,61,44,0.62)' }]}>Status</Text>
            <Text style={[s.panelBig, display, { color: C.forest, fontSize: 44, lineHeight: 50 }]}>Back online</Text>
          </>
        ) : (
          <>
            <View style={s.panelLabelRow}>
              <View style={s.liveDot} />
              <Text style={[s.panelLabel, { color: '#B5CEC1' }]}>Expected back</Text>
            </View>
            {backBy ? (
              <View style={s.timeRow}>
                <Text style={[s.panelBig, display]}>{backBy.time}</Text>
                <Text style={[s.ampm, display]}>{backBy.ampm}</Text>
                <Text style={s.day}>{backBy.day}</Text>
              </View>
            ) : (
              <Text style={[s.panelBig, display, { fontSize: 46, lineHeight: 54 }]}>Back soon</Text>
            )}
          </>
        )}
      </Animated.View>
    </View>
  );
}

/** Shown over the whole app while maintenance is on, to everyone but admins. */
export function MaintenanceScreen() {
  const info = useMaintenanceStore((st) => st.info);
  const last = useMaintenanceStore((st) => st.last);
  const justBack = useMaintenanceStore((st) => st.justBack);
  const adminPass = useMaintenanceStore((st) => st.adminPass);
  const clearBack = useMaintenanceStore((st) => st.clearBack);
  const openAdminPass = useMaintenanceStore((st) => st.openAdminPass);
  const user = useAuthStore((st) => st.user);
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';

  useEffect(() => {
    if (!justBack) return;
    const t = setTimeout(clearBack, BACK_SCREEN_MS);
    return () => clearTimeout(t);
  }, [justBack, clearBack]);

  const on = !!info?.on;
  // A signed-out admin who held the wordmark can reach the sign-in screens
  const visible = !isAdmin && ((on && !(adminPass && !user)) || justBack);
  if (!visible) return null;
  const shown = info ?? last;

  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {
        // Nothing to go back to: leave the app instead
        BackHandler.exitApp();
      }}
    >
      <MaintenanceView
        message={shown?.message ?? ''}
        until={shown?.until ?? null}
        back={!on && justBack}
        onHoldWordmark={() => {
          if (!user) openAdminPass();
        }}
      />
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, paddingHorizontal: 16, overflow: 'hidden' },
  bigRing: {
    position: 'absolute',
    width: 520,
    height: 520,
    borderRadius: 260,
    left: -65,
    top: -60,
    borderWidth: 1,
    borderColor: 'rgba(11,61,44,0.05)',
  },
  wordmarkRow: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  wordmark: { fontSize: 17, letterSpacing: -0.3, color: C.ink },
  middle: { flex: 1, justifyContent: 'center' },
  emblem: { width: EMBLEM, height: EMBLEM, alignSelf: 'center' },
  outerRing: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: EMBLEM / 2, borderWidth: 1 },
  innerRing: {
    position: 'absolute',
    top: 36,
    left: 36,
    right: 36,
    bottom: 36,
    borderRadius: 80,
    backgroundColor: C.mist,
    borderWidth: 1.5,
    borderColor: C.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coin: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 5,
    borderColor: C.forestRim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coinText: { fontSize: 40, fontWeight: '800', color: C.lime, lineHeight: 46 },
  badge: {
    position: 'absolute',
    right: 44,
    top: 40,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.lime,
    borderWidth: 4,
    borderColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBlock: { marginTop: 34, paddingHorizontal: 12, alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: C.line,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { fontSize: 12.5, fontWeight: '600', color: C.body },
  title: { marginTop: 16, fontSize: 36, lineHeight: 42, letterSpacing: -1.2, color: C.ink, textAlign: 'center' },
  sub: { marginTop: 10, maxWidth: 280, fontSize: 15.5, lineHeight: 23, color: C.muted, textAlign: 'center' },
  panel: { borderRadius: 28, paddingHorizontal: 24, paddingTop: 22, paddingBottom: 24, overflow: 'hidden' },
  panelOn: {
    backgroundColor: C.forest,
    shadowColor: C.forest,
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  panelBack: { backgroundColor: C.lime },
  panelRing: { position: 'absolute', borderWidth: 1 },
  panelRingBig: { width: 220, height: 220, borderRadius: 110, right: -80, top: -110 },
  panelRingSmall: { width: 140, height: 140, borderRadius: 70, right: -40, top: -70 },
  panelLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.lime },
  panelLabel: { fontSize: 13, fontWeight: '600' },
  timeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 4 },
  panelBig: { fontSize: 60, lineHeight: 66, letterSpacing: -2.4, color: C.lime },
  ampm: { fontSize: 22, letterSpacing: -0.4, color: C.lime },
  day: { marginLeft: 'auto', fontSize: 14, color: 'rgba(255,255,255,0.6)' },
});

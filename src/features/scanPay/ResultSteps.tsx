// Scan & pay, last step. PaidStep: the receipt (design "4b · Paid – receipt"): a lime tick that
// draws itself, a glow and rings, the amount counting up, a chime and a double tap of the phone,
// then the receipt card. PendingStep: the UPI app didn't confirm, or the payment failed.

import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as IntentLauncher from 'expo-intent-launcher';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import Svg, { Path } from 'react-native-svg';
import { format } from 'date-fns';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { BankProfileType } from '../../store';
import { PaymentAppIcon } from '../../components/PaymentAppIcon';
import { getCategory } from '../../constants/categories';
import { initials } from './upiQr';
import type { UpiApp } from './scanPayService';
import { AccountSheet } from './AmountStep';
import { FOREST, INK, LIME, LINE, MUTED, PAGE, PayeeBadge, accountDot, accountLabel, face, fonts, inr } from './scanPayUi';

const APath = Animated.createAnimatedComponent(Path);
const EXPO = Easing.bezier(0.16, 1, 0.3, 1);
const RM = ReduceMotion.System;
const CHIME = require('../../../assets/sounds/paid.wav');

/** When the tick lands (ms after the screen opens): the chime and the tap go with it. */
const LAND = 360;
/** The sound ("Orbit") rises for 0.3 s, then its bell rings: started early so the bell lands with the tick. */
const BELL_AT = 300;

function playChime() {
  // Quiet when the phone is on silent or vibrate
  setAudioModeAsync({ playsInSilentMode: false }).catch(() => {});
  try {
    const player = createAudioPlayer(CHIME);
    player.volume = 0.8;
    player.play();
    setTimeout(() => {
      try {
        player.remove();
      } catch {
        // already gone
      }
    }, 2500);
  } catch {
    // No sound is fine
  }
}

/** ₹0 → amount over about 0.6 s. */
function useCountUp(target: number, delay: number, reduced: boolean) {
  const [value, setValue] = useState(reduced ? target : 0);
  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const start = Date.now() + delay;
    const tick = () => {
      const t = Math.min(1, Math.max(0, (Date.now() - start) / 620));
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(target * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, delay, reduced]);
  return value;
}

export function PaidStep({
  amount,
  payee,
  vpa,
  app,
  referenceId,
  at,
  category,
  bank,
  accounts,
  saveState,
  onPickAccount,
  onDone,
}: {
  amount: number;
  payee: string;
  vpa: string;
  app: UpiApp;
  referenceId: string | null;
  at: number;
  category: string | null;
  /** The account it was paid from, when known. */
  bank: BankProfileType | null;
  accounts: BankProfileType[];
  /** asking: waiting for "Paid from?"; saved; queued (no connection, sent later). */
  saveState: 'asking' | 'saving' | 'saved' | 'queued' | 'failed';
  onPickAccount: (id: string) => void;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const f = fonts();
  const reduced = useReducedMotion();
  const [moreAccounts, setMoreAccounts] = useState(false);

  const pop = useSharedValue(0);
  const tick = useSharedValue(24);
  const bloom = useSharedValue(0);
  const shock = useSharedValue(0);
  const rings = [useSharedValue(0), useSharedValue(0), useSharedValue(0)];

  useEffect(() => {
    pop.value = withSpring(1, { damping: 10, stiffness: 170, reduceMotion: RM });
    tick.value = withDelay(180, withTiming(0, { duration: 360, easing: Easing.bezier(0.65, 0, 0.35, 1), reduceMotion: RM }));
    bloom.value = withSequence(withTiming(1.15, { duration: 520, easing: EXPO, reduceMotion: RM }), withTiming(1, { duration: 600, reduceMotion: RM }));
    shock.value = withDelay(LAND - 40, withTiming(1, { duration: 900, easing: EXPO, reduceMotion: RM }));
    rings.forEach((r, i) => {
      r.value = withDelay(220 + i * 110, withTiming(1, { duration: 1000, easing: EXPO, reduceMotion: RM }));
    });
    const sound = setTimeout(playChime, Math.max(0, LAND - BELL_AT));
    const t = setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}), 120);
    }, LAND);
    return () => {
      clearTimeout(sound);
      clearTimeout(t);
    };
    // Once, when the screen opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useCountUp(amount, 420, reduced);

  const popStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.value * 2), transform: [{ scale: 0.35 + 0.65 * pop.value }] }));
  const bloomStyle = useAnimatedStyle(() => ({ opacity: Math.min(0.55, bloom.value * 0.6), transform: [{ scale: 0.3 + 0.7 * bloom.value }] }));
  const shockStyle = useAnimatedStyle(() => ({ opacity: shock.value < 0.02 ? 0 : 0.9 * (1 - shock.value), transform: [{ scale: 1 + 2.2 * shock.value }] }));
  const ring0 = useAnimatedStyle(() => ({ opacity: rings[0].value, transform: [{ scale: 0.5 + 0.5 * rings[0].value }] }));
  const ring1 = useAnimatedStyle(() => ({ opacity: rings[1].value, transform: [{ scale: 0.5 + 0.5 * rings[1].value }] }));
  const ring2 = useAnimatedStyle(() => ({ opacity: rings[2].value, transform: [{ scale: 0.5 + 0.5 * rings[2].value }] }));
  const tickProps = useAnimatedProps(() => ({ strokeDashoffset: tick.value }));

  const asking = saveState === 'asking';
  const tag = category ? getCategory(category).label : null;
  const when = format(new Date(at), 'd MMM, HH:mm');
  const ref = referenceId ? referenceId.replace(/(\d{4})(?=\d)/g, '$1 ') : null;

  const share = () =>
    Share.share({
      message: [`Paid ${inr(amount)} to ${payee} (${vpa}) with ${app.name}`, when, ref ? `UPI ref ${ref}` : ''].filter(Boolean).join('\n'),
    }).catch(() => {});

  const chips = accounts.slice(0, 2);
  const status =
    saveState === 'saved' ? 'Saved to your spends' : saveState === 'queued' ? 'Saves when you’re back online' : saveState === 'failed' ? 'Couldn’t save it; your bank SMS will add it' : null;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.heroArea} pointerEvents="none">
        <Animated.View style={[s.circle, { width: 340, height: 340, borderRadius: 170, borderWidth: 1, borderColor: 'rgba(184,243,107,0.08)' }, ring0]} />
        <Animated.View style={[s.circle, { width: 240, height: 240, borderRadius: 120, borderWidth: 1, borderColor: 'rgba(184,243,107,0.14)' }, ring1]} />
        <Animated.View style={[s.circle, { width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(184,243,107,0.12)' }, ring2]} />
        <Animated.View style={[s.circle, { width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(184,243,107,0.28)' }, bloomStyle]} />
        <Animated.View style={[s.circle, { width: 84, height: 84, borderRadius: 42, borderWidth: 1.5, borderColor: LIME }, shockStyle]} />
        <Animated.View style={[s.tick, popStyle]}>
          <Svg width={40} height={40} viewBox="0 0 24 24">
            <APath d="M4 12l5 5L20 6" stroke={FOREST} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={24} animatedProps={tickProps} />
          </Svg>
        </Animated.View>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.delay(420).duration(520).reduceMotion(RM)} style={s.amountBlock} accessible accessibilityLabel={`Paid ${inr(amount)} to ${payee}`}>
          <Text style={[s.paidLabel, face(f.bold, '700')]}>PAID</Text>
          <Text style={[s.amount, face(f.display, '800')]}>{inr(Math.round(shown * 100) / 100)}</Text>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(620).duration(620).springify().damping(18).reduceMotion(RM)} style={s.card}>
          <Animated.View entering={FadeInDown.delay(760).duration(400).reduceMotion(RM)} style={s.payeeRow}>
            <PayeeBadge text={initials(payee)} size={46} bg="#E3F2E8" fg={FOREST} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[s.payee, face(f.bold, '800')]} numberOfLines={1}>
                {payee}
              </Text>
              <Text style={[s.vpa, face(f.body, '500')]} numberOfLines={1}>
                {vpa}
              </Text>
            </View>
            {tag ? (
              <View style={s.tagPill}>
                <Text style={[s.tagText, face(f.bold, '700')]}>{tag}</Text>
              </View>
            ) : null}
          </Animated.View>

          <View style={s.tear}>
            <View style={[s.notch, { left: -10 }]} />
            <View style={s.dash} />
            <View style={[s.notch, { right: -10 }]} />
          </View>

          <Animated.View entering={FadeInDown.delay(880).duration(400).reduceMotion(RM)} style={s.grid}>
            <Cell label="PAID WITH">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <PaymentAppIcon pkg={app.packageName} size={18} radius={4} fallback={<Feather name="smartphone" size={14} color={INK} />} />
                <Text style={[s.value, face(f.bold, '700')]} numberOfLines={1}>
                  {app.name}
                </Text>
              </View>
            </Cell>
            {bank ? (
              <Cell label="FROM">
                <Text style={[s.value, face(f.bold, '700')]}>{accountLabel(bank)}</Text>
              </Cell>
            ) : null}
            <Cell label="WHEN">
              <Text style={[s.value, face(f.bold, '700')]}>{when}</Text>
            </Cell>
            {ref ? (
              <Cell label="UPI REF">
                <Text style={[s.value, face(f.bold, '700'), { letterSpacing: 0.3 }]}>{ref}</Text>
              </Cell>
            ) : null}
          </Animated.View>

          {asking ? (
            <Animated.View entering={FadeInDown.delay(1000).duration(400).reduceMotion(RM)} style={s.ask}>
              <Text style={[s.askTitle, face(f.bold, '800')]}>Paid from?</Text>
              <View style={s.askChips}>
                {chips.map((a) => (
                  <Pressable key={a.id} onPress={() => onPickAccount(a.id)} style={s.chip} accessibilityRole="button">
                    <View style={[s.dot, { backgroundColor: accountDot(a) }]} />
                    <Text style={[s.chipText, face(f.bold, '700')]}>{accountLabel(a)}</Text>
                  </Pressable>
                ))}
                {accounts.length > chips.length ? (
                  <Pressable onPress={() => setMoreAccounts(true)} style={s.moreChip} accessibilityLabel="Other account">
                    <Feather name="more-horizontal" size={18} color={INK} />
                  </Pressable>
                ) : null}
              </View>
            </Animated.View>
          ) : null}
        </Animated.View>

        {status ? (
          <Animated.View entering={FadeIn.delay(asking ? 0 : 1100).duration(400)} style={s.statusRow}>
            <View style={[s.statusDot, saveState !== 'saved' && { backgroundColor: '#F2B53A' }]} />
            <Text style={[s.status, face(f.semi, '600')]}>{status}</Text>
          </Animated.View>
        ) : null}
      </ScrollView>

      <View style={[s.footer, { paddingBottom: insets.bottom + 20 }]}>
        <Pressable onPress={share} style={s.shareBtn} accessibilityRole="button" accessibilityLabel="Share receipt">
          <Feather name="share" size={20} color="#FFFFFF" />
        </Pressable>
        <Pressable onPress={onDone} style={s.doneBtn} accessibilityRole="button">
          <Text style={[s.doneText, face(f.bold, '800')]}>Done</Text>
        </Pressable>
      </View>

      <AccountSheet
        visible={moreAccounts}
        accounts={accounts}
        selected={null}
        title="Paid from"
        onClose={() => setMoreAccounts(false)}
        onPick={(id) => {
          setMoreAccounts(false);
          onPickAccount(id);
        }}
      />
    </View>
  );
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  const f = fonts();
  return (
    <View style={s.cell}>
      <Text style={[s.cellLabel, face(f.bold, '700')]}>{label}</Text>
      <View style={{ marginTop: 4 }}>{children}</View>
    </View>
  );
}

/** Not confirmed (SUBMITTED / no answer) or failed. */
export function PendingStep({
  failed,
  amount,
  payee,
  app,
  onPaid,
  onFailed,
  onRetry,
  onClose,
}: {
  failed: boolean;
  amount: number;
  payee: string;
  app: UpiApp;
  onPaid: () => void;
  onFailed: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const f = fonts();
  const tone = failed
    ? { bg: '#FDECEA', badge: '#D9534F', ring: 'rgba(217,83,79,0.2)', title: '#5C1410', sub: '#8A2A22', icon: 'x' as const }
    : { bg: '#FFF4DB', badge: '#F2B53A', ring: 'rgba(242,181,58,0.22)', title: '#4A2C00', sub: '#7A4A00', icon: 'clock' as const };

  return (
    <View style={{ flex: 1, backgroundColor: PAGE }}>
      <Animated.View entering={FadeIn.duration(260)} style={[s.pendHero, { backgroundColor: tone.bg, paddingTop: insets.top + 56 }]}>
        <Animated.View
          entering={FadeInDown.duration(420).springify().damping(14).reduceMotion(RM)}
          style={[s.pendBadge, { backgroundColor: tone.badge, shadowColor: tone.badge, borderColor: tone.ring }]}
        >
          <Feather name={tone.icon} size={40} color="#FFFFFF" />
        </Animated.View>
        <Text style={[s.pendTitle, { color: tone.title }, face(f.display, '800')]}>
          {failed ? 'Payment failed' : `${inr(amount)} not confirmed`}
        </Text>
        <Text style={[s.pendSub, { color: tone.sub }, face(f.body, '500')]} numberOfLines={2}>
          {failed ? 'No money left your account.' : `to ${payee} · ${app.name}`}
        </Text>
      </Animated.View>

      {failed ? null : (
        <Animated.View entering={FadeInDown.delay(160).duration(420).reduceMotion(RM)} style={s.pendCard}>
          <Text style={[s.pendQ, face(f.display, '800')]}>Did the money go?</Text>
          <Text style={[s.pendHint, face(f.body, '500')]}>Your bank SMS will confirm it too.</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <Pressable onPress={onPaid} style={s.yesBtn} accessibilityRole="button">
              <Text style={[s.yesText, face(f.bold, '800')]}>Yes, paid</Text>
            </Pressable>
            <Pressable onPress={onFailed} style={s.noBtn} accessibilityRole="button">
              <Text style={[s.noText, face(f.bold, '700')]}>No, it failed</Text>
            </Pressable>
          </View>
        </Animated.View>
      )}

      <View style={[s.pendFooter, { paddingBottom: insets.bottom + 20 }]}>
        {failed ? (
          <Pressable onPress={onRetry} style={s.retryBtn} accessibilityRole="button">
            <Text style={[s.doneText, face(f.bold, '800')]}>Try again</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => IntentLauncher.openApplication(app.packageName)} style={s.checkBtn} accessibilityRole="button">
            <PaymentAppIcon pkg={app.packageName} size={22} radius={5} fallback={<Feather name="smartphone" size={18} color={INK} />} />
            <Text style={[s.checkText, face(f.bold, '700')]}>Check in {app.name}</Text>
          </Pressable>
        )}
        <Pressable onPress={onClose} style={s.laterBtn} accessibilityRole="button">
          <Text style={[s.laterText, face(f.bold, '700')]}>{failed ? 'Close' : 'Decide later'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: FOREST },
  heroArea: { position: 'absolute', left: 0, right: 0, top: 0, height: 320, alignItems: 'center', justifyContent: 'center' },
  circle: { position: 'absolute' },
  tick: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: LIME,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: LIME,
    shadowOpacity: 0.55,
    shadowRadius: 20,
    elevation: 14,
  },
  amountBlock: { alignItems: 'center', marginTop: 232 },
  paidLabel: { color: LIME, fontSize: 13, letterSpacing: 1.6 },
  amount: { color: '#FFFFFF', fontSize: 60, letterSpacing: -2.4, lineHeight: 68, marginTop: 4 },
  card: {
    marginHorizontal: 20,
    marginTop: 30,
    backgroundColor: '#FFFFFF',
    borderRadius: 26,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 18 },
    elevation: 10,
  },
  payeeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, paddingBottom: 16 },
  payee: { color: INK, fontSize: 16 },
  vpa: { color: MUTED, fontSize: 12.5, marginTop: 2 },
  tagPill: { backgroundColor: '#E3F2E8', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  tagText: { color: FOREST, fontSize: 12 },
  tear: { height: 20, justifyContent: 'center' },
  notch: { position: 'absolute', top: 0, width: 20, height: 20, borderRadius: 10, backgroundColor: FOREST },
  dash: { marginHorizontal: 18, borderTopWidth: 2, borderStyle: 'dashed', borderColor: LINE },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 20, rowGap: 16 },
  cell: { width: '50%', paddingRight: 8 },
  cellLabel: { color: MUTED, fontSize: 11.5, letterSpacing: 0.4 },
  value: { color: INK, fontSize: 14 },
  ask: { marginHorizontal: 12, marginBottom: 12, backgroundColor: '#FFF4DB', borderRadius: 18, padding: 14 },
  askTitle: { color: '#4A2C00', fontSize: 13.5 },
  askChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 40, paddingHorizontal: 10, borderRadius: 20, borderWidth: 1, borderColor: '#D5DED9', backgroundColor: '#FFFFFF' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { color: INK, fontSize: 13 },
  moreChip: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: '#9DB2A7', alignItems: 'center', justifyContent: 'center' },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 22 },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: LIME },
  status: { color: '#B5CEC1', fontSize: 13 },
  footer: { position: 'absolute', left: 20, right: 20, bottom: 0, flexDirection: 'row', gap: 10 },
  shareBtn: { width: 56, height: 56, borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  doneBtn: { flex: 1, height: 56, borderRadius: 28, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  doneText: { color: FOREST, fontSize: 16 },
  pendHero: { borderBottomLeftRadius: 32, borderBottomRightRadius: 32, paddingHorizontal: 24, paddingBottom: 34, alignItems: 'center' },
  pendBadge: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 10,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 8,
  },
  pendTitle: { fontSize: 31, letterSpacing: -0.8, marginTop: 22, textAlign: 'center' },
  pendSub: { fontSize: 15, marginTop: 4, textAlign: 'center' },
  pendCard: { margin: 16, marginTop: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, borderRadius: 22, padding: 18 },
  pendQ: { color: INK, fontSize: 19, letterSpacing: -0.3 },
  pendHint: { color: MUTED, fontSize: 13.5, marginTop: 4 },
  yesBtn: { flex: 1, height: 50, borderRadius: 25, backgroundColor: FOREST, alignItems: 'center', justifyContent: 'center' },
  yesText: { color: LIME, fontSize: 15 },
  noBtn: { flex: 1, height: 50, borderRadius: 25, borderWidth: 1, borderColor: '#F1C6C0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  noText: { color: '#B42318', fontSize: 15 },
  pendFooter: { position: 'absolute', left: 16, right: 16, bottom: 0, gap: 8 },
  checkBtn: { height: 56, borderRadius: 28, borderWidth: 1, borderColor: LINE, backgroundColor: '#FFFFFF', flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  checkText: { color: INK, fontSize: 16 },
  retryBtn: { height: 56, borderRadius: 28, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  laterBtn: { height: 48, alignItems: 'center', justifyContent: 'center' },
  laterText: { color: INK, fontSize: 15 },
});

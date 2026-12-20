// A payment to a person (not a shop): UPI apps refuse person-to-person payments that another app
// starts ("may fail as per UPI Risk Policy"), so the person pays in their UPI app themselves.
// We copy the UPI ID, open the app, and when they come back ask whether the money went. The UPI
// app's notification or the bank SMS then completes the saved row (matched by amount and time).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as IntentLauncher from 'expo-intent-launcher';
import Animated, { FadeIn, FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { PaymentAppIcon } from '../../components/PaymentAppIcon';
import { OpeningOverlay, useWhileOpening } from './OpeningOverlay';
import { initials, type UpiPayee } from './upiQr';
import type { UpiApp } from './scanPayService';
import { FOREST, INK, LIME, LINE, MUTED, PAGE, PayeeBadge, face, fonts, inr } from './scanPayUi';

const RM = ReduceMotion.System;

/** Typed as a UPI ID, not scanned from a QR. */
const typedId = (p: UpiPayee) => p.params.every(([k]) => k === 'pa');

export function HandoffStep({
  payee,
  amount,
  app,
  onPaid,
  onBack,
  onClose,
}: {
  payee: UpiPayee;
  amount: number;
  app: UpiApp;
  onPaid: () => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const f = fonts();
  const [copied, setCopied] = useState(false);
  const [back, setBack] = useState(false);
  const opened = useRef(false);
  const [opening, setOpening] = useState(false);
  const stopOpening = useCallback(() => setOpening(false), []);
  useWhileOpening(opening, stopOpening);

  // Back from the UPI app: ask whether it went through
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && opened.current) setBack(true);
    });
    return () => sub.remove();
  }, []);

  const copy = async () => {
    await Clipboard.setStringAsync(payee.vpa).catch(() => {});
    setCopied(true);
    Haptics.selectionAsync().catch(() => {});
  };

  const open = async () => {
    if (opening) return;
    setOpening(true);
    await copy();
    opened.current = true;
    try {
      await IntentLauncher.openApplication(app.packageName);
    } catch {
      opened.current = false;
      setOpening(false);
    }
  };

  const how = typedId(payee) ? `Paste the UPI ID in ${app.name}` : `Scan the same QR in ${app.name}`;

  return (
    <View style={{ flex: 1, backgroundColor: PAGE }}>
      <Animated.View entering={FadeIn.duration(260)} style={[s.hero, { paddingTop: insets.top + 14 }]}>
        <Pressable onPress={onBack} hitSlop={12} style={s.backBtn} accessibilityRole="button" accessibilityLabel="Back">
          <Feather name="arrow-left" size={22} color={LIME} />
        </Pressable>
        <PayeeBadge text={initials(payee.name)} size={58} bg={LIME} fg={FOREST} />
        <Text style={[s.name, face(f.bold, '800')]} numberOfLines={1}>
          {payee.name}
        </Text>
        <Pressable onPress={copy} style={s.vpaPill} accessibilityRole="button" accessibilityLabel={`Copy ${payee.vpa}`}>
          <Text style={[s.vpa, face(f.semi, '600')]} numberOfLines={1}>
            {payee.vpa}
          </Text>
          <Feather name={copied ? 'check' : 'copy'} size={14} color={LIME} />
        </Pressable>
        <Text style={[s.amount, face(f.display, '800')]}>{inr(amount)}</Text>
      </Animated.View>

      {back ? (
        <Animated.View key="ask" entering={FadeInDown.duration(380).reduceMotion(RM)} style={s.card}>
          <Text style={[s.q, face(f.display, '800')]}>Did you pay {inr(amount)}?</Text>
          <Text style={[s.hint, face(f.body, '500')]}>Your bank SMS will confirm it too.</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <Pressable onPress={onPaid} style={s.yesBtn} accessibilityRole="button">
              <Text style={[s.yesText, face(f.bold, '800')]}>Yes, paid</Text>
            </Pressable>
            <Pressable onPress={() => setBack(false)} style={s.noBtn} accessibilityRole="button">
              <Text style={[s.noText, face(f.bold, '700')]}>Not yet</Text>
            </Pressable>
          </View>
        </Animated.View>
      ) : (
        <Animated.View key="how" entering={FadeInDown.delay(120).duration(380).reduceMotion(RM)} style={s.card}>
          <Text style={[s.q, face(f.display, '800')]}>Finish in {app.name}</Text>
          <Text style={[s.hint, face(f.body, '500')]}>UPI apps only allow payments to people that you start there.</Text>
          <View style={s.steps}>
            <Step n={1} text={how} />
            <Step n={2} text={`Pay ${inr(amount)}, then come back`} />
          </View>
        </Animated.View>
      )}

      <View style={[s.footer, { paddingBottom: insets.bottom + 20 }]}>
        <Pressable onPress={open} style={({ pressed }) => [s.openBtn, pressed && { opacity: 0.9 }]} accessibilityRole="button">
          <View style={s.appIcon}>
            <PaymentAppIcon pkg={app.packageName} size={24} radius={6} fallback={<Feather name="smartphone" size={18} color={FOREST} />} />
          </View>
          <Text style={[s.openText, face(f.bold, '800')]}>{back ? `Open ${app.name} again` : `Open ${app.name}`}</Text>
        </Pressable>
        <Pressable onPress={onClose} style={s.laterBtn} accessibilityRole="button">
          <Text style={[s.laterText, face(f.bold, '700')]}>Cancel</Text>
        </Pressable>
      </View>
      {opening ? <OpeningOverlay app={app} /> : null}
    </View>
  );
}

function Step({ n, text }: { n: number; text: string }) {
  const f = fonts();
  return (
    <View style={s.step}>
      <View style={s.stepNum}>
        <Text style={[s.stepNumText, face(f.bold, '800')]}>{n}</Text>
      </View>
      <Text style={[s.stepText, face(f.semi, '600')]}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  hero: {
    backgroundColor: FOREST,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingBottom: 30,
  },
  backBtn: { alignSelf: 'flex-start', width: 40, height: 40, justifyContent: 'center', marginBottom: 6 },
  name: { color: '#FFFFFF', fontSize: 19, marginTop: 12, maxWidth: '90%' },
  vpaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(184,243,107,0.35)',
    maxWidth: '90%',
  },
  vpa: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  amount: { color: '#FFFFFF', fontSize: 52, letterSpacing: -2, marginTop: 14 },
  card: { margin: 16, marginTop: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE, borderRadius: 22, padding: 18 },
  q: { color: INK, fontSize: 19, letterSpacing: -0.3 },
  hint: { color: MUTED, fontSize: 13.5, marginTop: 4 },
  steps: { marginTop: 16, gap: 12 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNum: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#E3F2E8', alignItems: 'center', justifyContent: 'center' },
  stepNumText: { color: FOREST, fontSize: 13 },
  stepText: { color: INK, fontSize: 14.5, flex: 1 },
  yesBtn: { flex: 1, height: 50, borderRadius: 25, backgroundColor: FOREST, alignItems: 'center', justifyContent: 'center' },
  yesText: { color: LIME, fontSize: 15 },
  noBtn: { flex: 1, height: 50, borderRadius: 25, borderWidth: 1, borderColor: LINE, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  noText: { color: INK, fontSize: 15 },
  footer: { position: 'absolute', left: 16, right: 16, bottom: 0, gap: 8 },
  openBtn: { height: 58, borderRadius: 29, backgroundColor: LIME, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  appIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  openText: { color: FOREST, fontSize: 16.5 },
  laterBtn: { height: 48, alignItems: 'center', justifyContent: 'center' },
  laterText: { color: INK, fontSize: 15 },
});

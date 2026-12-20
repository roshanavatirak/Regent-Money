// Scan & pay, step 1: the camera finds a UPI QR. When it does, the frame locks onto it, a lime
// tick draws itself and the payee appears, then the amount step opens (about 1.2 s).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CameraView, scanFromURLAsync, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import Animated, {
  Easing,
  FadeIn,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { KeyboardSheetModal } from '../../components/KeyboardSheetModal';
import { initials, isUpiId, parseUpiQr, payeeFromVpa, type UpiPayee } from './upiQr';
import { FOREST, INK, LIME, LINE, MUTED, PayeeBadge, face, fonts } from './scanPayUi';

const FRAME = 280;
const CORNER = 48;
/** How far each corner slides in to hug the QR. */
const LOCK = 40;
const APath = Animated.createAnimatedComponent(Path);
const EXPO = Easing.bezier(0.16, 1, 0.3, 1);

export function ScanStep({ onClose, onPayee }: { onClose: () => void; onPayee: (p: UpiPayee) => void }) {
  const insets = useSafeAreaInsets();
  const f = fonts();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [found, setFound] = useState<UpiPayee | null>(null);
  const [notUpi, setNotUpi] = useState(false);
  const [typing, setTyping] = useState(false);
  const busy = useRef(false);
  const reduced = useReducedMotion();

  const lock = useSharedValue(0);
  const breathe = useSharedValue(1);
  const pop = useSharedValue(0);
  const tick = useSharedValue(24);
  const ripple = useSharedValue(0);
  const pill = useSharedValue(0);

  // The corners breathe while looking
  useEffect(() => {
    if (reduced) return;
    breathe.value = withRepeat(
      withSequence(
        withTiming(0.965, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
    );
  }, [breathe, reduced]);

  const accept = useCallback(
    (payee: UpiPayee) => {
      busy.current = true;
      setFound(payee);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      const rm = ReduceMotion.System;
      breathe.set(withTiming(1, { duration: 150 }));
      lock.set(withTiming(1, { duration: 420, easing: EXPO, reduceMotion: rm }));
      pop.set(withDelay(320, withSpring(1, { damping: 11, stiffness: 180, reduceMotion: rm })));
      tick.set(withDelay(480, withTiming(0, { duration: 320, easing: Easing.bezier(0.65, 0, 0.35, 1), reduceMotion: rm })));
      ripple.set(withDelay(400, withTiming(1, { duration: 700, easing: EXPO, reduceMotion: rm })));
      pill.set(withDelay(620, withTiming(1, { duration: 420, easing: EXPO, reduceMotion: rm })));
      setTimeout(() => onPayee(payee), 1250);
    },
    [breathe, lock, pop, tick, ripple, pill, onPayee],
  );

  const onScanned = useCallback(
    (r: BarcodeScanningResult) => {
      if (busy.current) return;
      const payee = parseUpiQr(r.data);
      if (payee) accept(payee);
      else setNotUpi(true);
    },
    [accept],
  );

  const fromGallery = async () => {
    const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (pick.canceled || !pick.assets?.[0]?.uri) return;
    const results = await scanFromURLAsync(pick.assets[0].uri, ['qr']).catch(() => []);
    const payee = results.map((r) => parseUpiQr(r.data)).find(Boolean);
    if (payee) accept(payee);
    else setNotUpi(true);
  };

  useEffect(() => {
    if (!notUpi) return;
    const id = setTimeout(() => setNotUpi(false), 2500);
    return () => clearTimeout(id);
  }, [notUpi]);

  const frameStyle = useAnimatedStyle(() => ({ transform: [{ scale: breathe.value }] }));
  const tl = useAnimatedStyle(() => ({ transform: [{ translateX: LOCK * lock.value }, { translateY: LOCK * lock.value }] }));
  const tr = useAnimatedStyle(() => ({ transform: [{ translateX: -LOCK * lock.value }, { translateY: LOCK * lock.value }] }));
  const bl = useAnimatedStyle(() => ({ transform: [{ translateX: LOCK * lock.value }, { translateY: -LOCK * lock.value }] }));
  const br = useAnimatedStyle(() => ({ transform: [{ translateX: -LOCK * lock.value }, { translateY: -LOCK * lock.value }] }));
  const glow = useAnimatedStyle(() => ({ opacity: pop.value * 0.9, transform: [{ scale: 0.5 + pop.value * 0.5 }] }));
  const popStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.value * 1.5), transform: [{ scale: 0.3 + pop.value * 0.7 }] }));
  const ring = useAnimatedStyle(() => ({ opacity: ripple.value < 0.05 ? 0 : 0.55 * (1 - ripple.value), transform: [{ scale: 0.9 + ripple.value * 1.4 }] }));
  const pillStyle = useAnimatedStyle(() => ({ opacity: pill.value, transform: [{ translateY: (1 - pill.value) * 16 }] }));
  const hintStyle = useAnimatedStyle(() => ({ opacity: 1 - lock.value }));
  const tickProps = useAnimatedProps(() => ({ strokeDashoffset: tick.value }));

  const granted = permission?.granted;

  // Ask for the camera as soon as the scanner opens. Once Android stops showing the prompt
  // ("Don't allow" twice), the button below opens the app's settings instead.
  const asked = useRef(false);
  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
    asked.current = true;
    requestPermission().catch(() => {});
  }, [permission, requestPermission]);

  return (
    <View style={s.root}>
      {granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={found ? undefined : onScanned}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, s.shade]} pointerEvents="none" />

      <View style={[s.top, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={onClose} style={s.round} accessibilityRole="button" accessibilityLabel="Close">
          <Feather name="x" size={20} color="#FFFFFF" />
        </Pressable>
        <Text style={[s.topTitle, face(f.bold, '700')]}>Scan & pay</Text>
        <Pressable
          onPress={() => setTorch((t) => !t)}
          style={[s.round, torch && { backgroundColor: LIME }]}
          accessibilityRole="switch"
          accessibilityState={{ checked: torch }}
          accessibilityLabel="Torch"
          disabled={!granted}
        >
          <Feather name="zap" size={20} color={torch ? FOREST : '#FFFFFF'} />
        </Pressable>
      </View>

      <Text style={[s.title, face(f.display, '800')]}>Scan any UPI QR</Text>

      <Animated.View style={[s.frame, frameStyle]}>
        <Animated.View style={[s.corner, s.cTL, tl]} />
        <Animated.View style={[s.corner, s.cTR, tr]} />
        <Animated.View style={[s.corner, s.cBL, bl]} />
        <Animated.View style={[s.corner, s.cBR, br]} />
        <Animated.View pointerEvents="none" style={[s.glow, glow]} />
        <Animated.View pointerEvents="none" style={[s.ring, ring]} />
        <Animated.View style={[s.tickCircle, popStyle]}>
          <Svg width={38} height={38} viewBox="0 0 24 24">
            <APath
              d="M4 12l5 5L20 6"
              stroke={FOREST}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              strokeDasharray={24}
              animatedProps={tickProps}
            />
          </Svg>
        </Animated.View>
      </Animated.View>

      {!granted ? (
        <View style={s.permission}>
          <Text style={[s.permissionText, face(f.semi, '600')]}>Allow the camera to scan QR codes</Text>
          <Pressable
            onPress={() => (permission && !permission.canAskAgain ? Linking.openSettings() : requestPermission())}
            style={s.allowBtn}
            accessibilityRole="button"
          >
            <Text style={[s.allowText, face(f.bold, '800')]}>{permission && !permission.canAskAgain ? 'Open settings' : 'Allow camera'}</Text>
          </Pressable>
        </View>
      ) : found ? (
        <Animated.View style={[s.pillWrap, pillStyle]}>
          <View style={s.pill}>
            <PayeeBadge text={initials(found.name)} bg={LIME} fg={FOREST} />
            <View style={{ flexShrink: 1 }}>
              <Text style={[s.pillName, face(f.bold, '700')]} numberOfLines={1}>
                {found.name}
              </Text>
              <Text style={[s.pillVpa, face(f.body, '500')]} numberOfLines={1}>
                {found.vpa}
              </Text>
            </View>
          </View>
        </Animated.View>
      ) : (
        <Animated.Text style={[s.hint, face(f.semi, '600'), hintStyle]} accessibilityLiveRegion="polite">
          {notUpi ? 'That isn’t a UPI QR' : 'Any shop, person or UPI app QR'}
        </Animated.Text>
      )}

      <View style={[s.bottom, { paddingBottom: insets.bottom + 24 }]}>
        <Pressable onPress={fromGallery} style={s.ghostBtn} accessibilityRole="button" disabled={!!found}>
          <Feather name="image" size={18} color="#FFFFFF" />
          <Text style={[s.ghostText, face(f.bold, '700')]}>Scan from gallery</Text>
        </Pressable>
        <Pressable onPress={() => setTyping(true)} style={s.limeBtn} accessibilityRole="button" disabled={!!found}>
          <Feather name="at-sign" size={18} color={FOREST} />
          <Text style={[s.limeText, face(f.bold, '800')]}>Pay a UPI ID</Text>
        </Pressable>
      </View>

      <UpiIdSheet
        visible={typing}
        onClose={() => setTyping(false)}
        onDone={(p) => {
          setTyping(false);
          onPayee(p);
        }}
      />
    </View>
  );
}

function UpiIdSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (p: UpiPayee) => void }) {
  const f = fonts();
  const [vpa, setVpa] = useState('');
  const ok = isUpiId(vpa);
  return (
    <KeyboardSheetModal visible={visible} onClose={onClose}>
      <Animated.View entering={FadeIn.duration(160)} style={s.sheet}>
        <View style={s.handle} />
        <Text style={[s.sheetTitle, face(f.display, '800')]}>Pay a UPI ID</Text>
        <TextInput
          value={vpa}
          onChangeText={setVpa}
          placeholder="name@bank"
          placeholderTextColor={MUTED}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoFocus
          style={[s.input, face(f.semi, '600')]}
          accessibilityLabel="UPI ID"
          onSubmitEditing={() => ok && onDone(payeeFromVpa(vpa)!)}
        />
        <Pressable
          onPress={() => ok && onDone(payeeFromVpa(vpa)!)}
          disabled={!ok}
          style={[s.sheetBtn, !ok && { opacity: 0.4 }]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !ok }}
        >
          <Text style={[s.sheetBtnText, face(f.bold, '700')]}>Continue</Text>
        </Pressable>
      </Animated.View>
    </KeyboardSheetModal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07110D' },
  shade: { backgroundColor: 'rgba(7,17,13,0.45)' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  topTitle: { color: '#FFFFFF', fontSize: 16 },
  title: { color: '#FFFFFF', fontSize: 26, letterSpacing: -0.5, textAlign: 'center', marginTop: 44 },
  frame: { width: FRAME, height: FRAME, alignSelf: 'center', marginTop: 34 },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: LIME },
  cTL: { left: 0, top: 0, borderLeftWidth: 4, borderTopWidth: 4, borderTopLeftRadius: 26 },
  cTR: { right: 0, top: 0, borderRightWidth: 4, borderTopWidth: 4, borderTopRightRadius: 26 },
  cBL: { left: 0, bottom: 0, borderLeftWidth: 4, borderBottomWidth: 4, borderBottomLeftRadius: 26 },
  cBR: { right: 0, bottom: 0, borderRightWidth: 4, borderBottomWidth: 4, borderBottomRightRadius: 26 },
  glow: { position: 'absolute', left: 30, top: 30, width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(184,243,107,0.22)' },
  ring: { position: 'absolute', left: 100, top: 100, width: 80, height: 80, borderRadius: 40, borderWidth: 1.5, borderColor: LIME },
  tickCircle: {
    position: 'absolute',
    left: 100,
    top: 100,
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: LIME,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: LIME,
    shadowOpacity: 0.6,
    shadowRadius: 20,
    elevation: 12,
  },
  hint: { color: 'rgba(255,255,255,0.78)', fontSize: 14, textAlign: 'center', marginTop: 28 },
  pillWrap: { alignItems: 'center', marginTop: 20 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: '88%',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: 18,
  },
  pillName: { color: '#FFFFFF', fontSize: 14 },
  pillVpa: { color: 'rgba(255,255,255,0.7)', fontSize: 12 },
  permission: { alignItems: 'center', marginTop: 22, gap: 12 },
  permissionText: { color: 'rgba(255,255,255,0.85)', fontSize: 14 },
  allowBtn: { height: 44, borderRadius: 22, paddingHorizontal: 22, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  allowText: { color: FOREST, fontSize: 14 },
  bottom: { position: 'absolute', left: 16, right: 16, bottom: 0, gap: 10 },
  ghostBtn: {
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { color: '#FFFFFF', fontSize: 15 },
  limeBtn: { height: 56, borderRadius: 28, backgroundColor: LIME, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  limeText: { color: FOREST, fontSize: 15 },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingTop: 10, paddingBottom: 28 },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: '#D5DED9', alignSelf: 'center' },
  sheetTitle: { color: INK, fontSize: 22, letterSpacing: -0.4, marginTop: 18 },
  input: { height: 54, borderRadius: 16, borderWidth: 1, borderColor: LINE, paddingHorizontal: 16, fontSize: 16, color: INK, marginTop: 14 },
  sheetBtn: { height: 54, borderRadius: 27, backgroundColor: FOREST, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  sheetBtnText: { color: LIME, fontSize: 16 },
});

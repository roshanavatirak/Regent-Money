// The welcome tour on screen: dims everything except the step's target, rings it in lime,
// and shows one line about it with Next and Skip. Mount once, over the screen it tours.

import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import * as Haptics from 'expo-haptics';
import Svg, { Path } from 'react-native-svg';
import { tourTargets, useTourStore, type Rect } from './tourStore';
import { fillText } from './tourSchema';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const DIM = 'rgba(7, 17, 13, 0.62)';
const PAD = 6;
const CARD_H = 210;
/** Room kept for the bottom tab bar, so the card never covers it. */
const TAB_BAR = 104;
const R = 22;

/** The whole screen dimmed, with a rounded hole over the target. */
const holePath = (W: number, H: number, x: number, y: number, w: number, h: number) => {
  const r = Math.min(R, w / 2, h / 2);
  return `M0 0H${W}V${H}H0Z M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const TourOverlay: React.FC<{ values: Record<string, string> }> = ({ values }) => {
  const run = useTourStore((s) => s.run);
  const next = useTourStore((s) => s.next);
  const stop = useTourStore((s) => s.stop);
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [rect, setRect] = useState<Rect | null>(null);
  const step = run ? run.steps[run.index] : null;

  // Find the step's target; scroll it into view when it's off screen; skip it when it isn't there
  useEffect(() => {
    if (!step) return;
    let cancelled = false;
    let follow: ReturnType<typeof setInterval> | null = null;
    setRect(null);
    (async () => {
      await wait(120);
      let r = await tourTargets.measure(step.target);
      // Only scroll when the target is under the status bar or behind the bottom bar
      const top = insets.top + 8;
      const bottom = H - insets.bottom - 110;
      if (r && (r.y < top || r.y + r.height > bottom) && !step.target.startsWith('tab.')) {
        const wanted = r.y + r.height > bottom ? r.y - Math.max(top, bottom - r.height - CARD_H) : r.y - top;
        if (tourTargets.scrollBy(wanted)) {
          // Wait until the page has stopped scrolling: two readings in a row in the same place
          let prev: Rect | null = null;
          for (let i = 0; i < 20 && !cancelled; i++) {
            await wait(110);
            r = await tourTargets.measure(step.target);
            if (prev && r && Math.abs(r.y - prev.y) < 1) break;
            prev = r;
          }
        }
      }
      if (cancelled) return;
      if (!r) {
        next();
        return;
      }
      Haptics.selectionAsync().catch(() => {});
      setRect(r);
      // Keep the ring on the card if the page moves under it (a sync finishing, a card appearing)
      follow = setInterval(async () => {
        const now = await tourTargets.measure(step.target);
        if (cancelled || !now) return;
        setRect((old) =>
          old && Math.abs(old.y - now.y) < 1 && Math.abs(old.height - now.height) < 1 && Math.abs(old.x - now.x) < 1 ? old : now,
        );
      }, 400);
    })();
    return () => {
      cancelled = true;
      if (follow) clearInterval(follow);
    };
  }, [step?.id, run?.index]);

  if (!run || !step) return null;
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? { fontFamily: 'BricolageGrotesque_800ExtraBold' } : { fontWeight: '800' as const };
  const last = run.index === run.steps.length - 1;

  const hole = rect
    ? { x: Math.max(0, rect.x - PAD), y: Math.max(0, rect.y - PAD), w: Math.min(W, rect.width + PAD * 2), h: rect.height + PAD * 2 }
    : null;
  // The card goes below the target when there's room, else above it; a target too tall for
  // either gets the card pinned just above the bottom bar, over its lower part
  const floor = H - insets.bottom - TAB_BAR;
  const fitsBelow = !!hole && hole.y + hole.h + 14 + CARD_H < floor;
  const fitsAbove = !!hole && hole.y - 14 - CARD_H > insets.top + 8;
  const cardTop = hole && fitsBelow ? hole.y + hole.h + 14 : undefined;
  const cardBottom = !hole || fitsBelow ? undefined : fitsAbove ? H - hole.y + 14 : H - floor + 8;

  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={stop}>
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        {hole ? (
          <>
            <Svg width={W} height={H} style={StyleSheet.absoluteFill} pointerEvents="none">
              <Path d={holePath(W, H, hole.x, hole.y, hole.w, hole.h)} fill={DIM} fillRule="evenodd" />
            </Svg>
            <Animated.View
              key={`ring-${step.id}`}
              entering={FadeIn.duration(220)}
              pointerEvents="none"
              style={[s.ring, { left: hole.x, top: hole.y, width: hole.w, height: hole.h }]}
            />
            <Animated.View
              key={`card-${step.id}`}
              entering={FadeInDown.duration(260)}
              style={[s.card, { top: cardTop, bottom: cardBottom }]}
            >
              <View style={s.cardTop}>
                <Text style={s.count}>
                  {run.index + 1} of {run.steps.length}
                </Text>
                <Pressable onPress={stop} hitSlop={12} accessibilityRole="button" accessibilityLabel="Skip the tour">
                  <Text style={s.skip}>Skip</Text>
                </Pressable>
              </View>
              <Text style={[s.title, display]} accessibilityRole="header">
                {fillText(step.title, values)}
              </Text>
              <Text style={s.body}>{fillText(step.body, values)}</Text>
              <View style={s.actions}>
                <View style={s.dots}>
                  {run.steps.map((x, i) => (
                    <View key={x.id} style={[s.dot, i === run.index && s.dotOn]} />
                  ))}
                </View>
                <Pressable
                  onPress={next}
                  style={({ pressed }) => [s.next, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                  accessibilityLabel={last ? 'Finish the tour' : 'Next'}
                >
                  <Text style={s.nextText}>{last ? 'Got it' : 'Next'}</Text>
                </Pressable>
              </View>
            </Animated.View>
          </>
        ) : (
          <View style={[s.dim, StyleSheet.absoluteFill]} />
        )}
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  dim: { position: 'absolute', backgroundColor: DIM },
  ring: { position: 'absolute', borderRadius: R, borderWidth: 3, borderColor: LIME },
  card: {
    position: 'absolute',
    left: 16,
    right: 16,
    borderRadius: 22,
    backgroundColor: FOREST,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.3,
    shadowRadius: 26,
    elevation: 16,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { color: '#B5CEC1', fontSize: 12, fontWeight: '700' },
  skip: { color: '#D9E7DF', fontSize: 13, fontWeight: '700' },
  title: { color: LIME, fontSize: 19, letterSpacing: -0.3, marginTop: 8 },
  body: { color: '#E6EFEA', fontSize: 14, lineHeight: 20, marginTop: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  dots: { flex: 1, flexDirection: 'row', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  dotOn: { width: 18, backgroundColor: LIME },
  next: { height: 40, paddingHorizontal: 22, borderRadius: 20, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  nextText: { color: FOREST, fontSize: 14, fontWeight: '800' },
});

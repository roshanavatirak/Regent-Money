// Pull-to-refresh with Regent's own indicator: a ₹ badge fills with lime as
// you pull, and a lime arc spins around it while the refresh runs.
import React, { forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  type FlatListProps,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  runOnJS,
  Extrapolation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '../store';

const LIME = '#B8F36B';
const FOREST = '#0B3D2C';
const PALE = '#E8F2EC';

// How far the content moves for a refresh, where it rests while refreshing,
// and how much a finger's travel moves it.
const TRIGGER = 72;
const HOLD = 68;
const MAX_PULL = 130;
const DRAG = 0.55;
const MIN_SPIN_MS = 700;

const BADGE = 38;
const RING = 52;
const RING_R = 24;
const RING_LEN = 2 * Math.PI * RING_R;

type Extra = {
  refreshing: boolean;
  onRefresh: () => void | Promise<unknown>;
  indicatorTop?: number;
};

type Props = ScrollViewProps & {
  /** The scrollable to render: ScrollView by default, or a FlatList or
   *  keyboard-aware scroll view; every other prop is passed through to it. */
  as?: React.ComponentType<any>;
  refreshing: boolean;
  onRefresh: () => void | Promise<unknown>;
  /** Space above the content that the indicator must clear (status bar). */
  indicatorTop?: number;
};

export const RupeeRefreshScrollView = forwardRef<any, Props>(
  function RupeeRefreshScrollView(
    { as: List = ScrollView as React.ComponentType<any>, refreshing, onRefresh, indicatorTop = 0, onScroll, children, style, ...rest },
    ref,
  ) {
    const { isDark } = useTheme();
    const pull = useSharedValue(0);
    const busy = useSharedValue(0);
    const atTop = useSharedValue(1);
    const tracking = useSharedValue(0);
    const spin = useSharedValue(0);
    const [spinning, setSpinning] = useState(false);
    const refreshingRef = useRef(refreshing);
    const startedAt = useRef(0);
    const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const close = useCallback(() => {
      const wait = Math.max(0, MIN_SPIN_MS - (Date.now() - startedAt.current));
      if (closeTimer.current) clearTimeout(closeTimer.current);
      closeTimer.current = setTimeout(() => {
        busy.value = 0;
        pull.value = withTiming(0, { duration: 280, easing: Easing.out(Easing.cubic) });
        setSpinning(false);
      }, wait);
    }, [busy, pull]);

    const start = useCallback(async () => {
      startedAt.current = Date.now();
      setSpinning(true);
      try {
        await onRefresh();
      } finally {
        // Screens that keep `refreshing` true close when it turns false.
        if (!refreshingRef.current) close();
      }
    }, [onRefresh, close]);

    useEffect(() => {
      const was = refreshingRef.current;
      refreshingRef.current = refreshing;
      if (was && !refreshing && busy.value) close();
    }, [refreshing, busy, close]);

    useEffect(() => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    }, []);

    useEffect(() => {
      if (spinning) {
        spin.value = 0;
        spin.value = withRepeat(withTiming(360, { duration: 900, easing: Easing.linear }), -1, false);
      } else {
        cancelAnimation(spin);
        spin.value = 0;
      }
    }, [spinning, spin]);

    const handleScroll = useCallback(
      (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        atTop.value = e.nativeEvent.contentOffset.y <= 1 ? 1 : 0;
        onScroll?.(e);
      },
      [atTop, onScroll],
    );

    // Runs beside the scroll view's own drag. Android never overscrolls, so a
    // downward drag that starts at the top moves nothing and becomes a pull.
    const native = Gesture.Native();
    const pan = Gesture.Pan()
      .activeOffsetY([-8, 8])
      .failOffsetX([-18, 18])
      .simultaneousWithExternalGesture(native)
      .onStart(() => {
        tracking.value = atTop.value && !busy.value ? 1 : 0;
      })
      .onUpdate((e) => {
        if (!tracking.value) return;
        pull.value = Math.min(MAX_PULL, Math.max(0, e.translationY * DRAG));
      })
      .onEnd(() => {
        if (!tracking.value) return;
        tracking.value = 0;
        if (pull.value >= TRIGGER) {
          busy.value = 1;
          pull.value = withSpring(HOLD, { damping: 18, stiffness: 220 });
          runOnJS(start)();
        } else {
          pull.value = withTiming(0, { duration: 220 });
        }
      })
      .onFinalize(() => {
        if (tracking.value && !busy.value) {
          tracking.value = 0;
          pull.value = withTiming(0, { duration: 220 });
        }
      });

    const contentStyle = useAnimatedStyle(() => ({ transform: [{ translateY: pull.value }] }));
    const indicatorStyle = useAnimatedStyle(() => ({
      opacity: interpolate(pull.value, [6, 30], [0, 1], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(pull.value, [6, TRIGGER], [0.7, 1], Extrapolation.CLAMP) }],
    }));
    const fillStyle = useAnimatedStyle(() => ({
      height: busy.value ? BADGE : interpolate(pull.value, [10, TRIGGER], [0, BADGE], Extrapolation.CLAMP),
    }));
    const ringStyle = useAnimatedStyle(() => ({
      opacity: busy.value ? 1 : 0,
      transform: [{ rotate: `${spin.value}deg` }],
    }));

    const outline = isDark ? 'rgba(250,251,252,0.35)' : FOREST;
    const glyph = isDark ? PALE : FOREST;

    return (
      <View style={[styles.wrap, style]}>
        <Animated.View pointerEvents="none" style={[styles.indicator, { top: indicatorTop + 8 }, indicatorStyle]}>
          <Animated.View style={[StyleSheet.absoluteFill, ringStyle]}>
            <Svg width={RING} height={RING}>
              <Circle
                cx={RING / 2}
                cy={RING / 2}
                r={RING_R}
                stroke={LIME}
                strokeWidth={2.5}
                strokeLinecap="round"
                fill="none"
                strokeDasharray={`${RING_LEN / 4} ${RING_LEN}`}
              />
            </Svg>
          </Animated.View>
          <View style={[styles.badge, { borderColor: outline }]}>
            <Animated.Text style={[styles.glyph, { color: glyph }]}>₹</Animated.Text>
            <Animated.View style={[styles.fill, fillStyle]}>
              <View style={styles.fillGlyphBox}>
                <Animated.Text style={[styles.glyph, { color: FOREST }]}>₹</Animated.Text>
              </View>
            </Animated.View>
          </View>
        </Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.wrap, contentStyle]}>
            <GestureDetector gesture={native}>
              <List
                ref={ref}
                {...rest}
                onScroll={handleScroll}
                scrollEventThrottle={(rest.scrollEventThrottle as number | undefined) ?? 16}
                overScrollMode="never"
                bounces={false}
              >
                {children}
              </List>
            </GestureDetector>
          </Animated.View>
        </GestureDetector>
      </View>
    );
  },
);


/** The same pull-to-refresh around a FlatList, keeping its item types. */
export const RupeeRefreshFlatList = forwardRef(function RupeeRefreshFlatList<T>(
  props: FlatListProps<T> & Extra,
  ref: React.Ref<FlatList<T>>,
) {
  return <RupeeRefreshScrollView as={FlatList} ref={ref} {...(props as any)} />;
}) as <T>(props: FlatListProps<T> & Extra & { ref?: React.Ref<FlatList<T>> }) => React.ReactElement;

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  indicator: {
    position: 'absolute',
    alignSelf: 'center',
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: 18, fontWeight: '800', includeFontPadding: false },
  fill: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: LIME, overflow: 'hidden' },
  fillGlyphBox: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: BADGE - 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

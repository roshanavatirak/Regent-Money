// ToggleSquash: the only on/off switch in the app. Use it for every toggle.
//
// A 46 × 28 pill: forest with a lime knob when on (lime with a forest knob in dark mode). The
// knob squashes into a wider pill while pressed and while it slides. Colours and size live here
// only, so no screen passes its own. React Native's Switch is blocked in eslint.config.js.

import React, { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../store';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const W = 46;
const H = 28;
const KNOB = 22;
const PAD = 3;
const TRAVEL = W - KNOB - PAD * 2;
/** How much wider the knob gets at full squash, and how much of that it loses in height. */
const SQUASH = 6;
const FLATTEN = 0.4;

type Props = {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  /** Set when the toggle sits on a forest card, which stays dark in light mode too. */
  onDark?: boolean;
  accessibilityLabel?: string;
};

export const ToggleSquash: React.FC<Props> = ({ value, onValueChange, disabled, onDark, accessibilityLabel }) => {
  const { isDark } = useTheme();
  const dark = isDark || !!onDark;
  const on = useSharedValue(value ? 1 : 0);
  const press = useSharedValue(0);

  useEffect(() => {
    on.value = withTiming(value ? 1 : 0, { duration: 200 });
  }, [value, on]);

  const trackOn = dark ? LIME : FOREST;
  const trackOff = onDark ? 'rgba(255, 255, 255, 0.25)' : dark ? 'rgba(250, 251, 252, 0.18)' : '#D5DFD9';
  const knobOn = dark ? FOREST : LIME;
  const knobOff = isDark && !onDark ? '#C9CED2' : '#FFFFFF';

  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(on.value, [0, 1], [trackOff, trackOn]),
  }));
  const knob = useAnimatedStyle(() => {
    const extra = SQUASH * Math.max(press.value, Math.sin(Math.PI * on.value));
    return {
      width: KNOB + extra,
      height: KNOB - extra * FLATTEN,
      backgroundColor: interpolateColor(on.value, [0, 1], [knobOff, knobOn]),
      // The squashed knob is wider, so it travels less and never leaves the track.
      transform: [{ translateX: on.value * (TRAVEL - extra) }],
    };
  });

  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      onPressIn={() => {
        press.value = withTiming(1, { duration: 100 });
      }}
      onPressOut={() => {
        press.value = withTiming(0, { duration: 160 });
      }}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      style={disabled ? s.disabled : undefined}
    >
      <Animated.View style={[s.track, track]}>
        <Animated.View style={[s.knob, knob]} />
      </Animated.View>
    </Pressable>
  );
};

const s = StyleSheet.create({
  track: { width: W, height: H, borderRadius: H / 2, padding: PAD, justifyContent: 'center' },
  knob: { borderRadius: KNOB / 2 },
  disabled: { opacity: 0.5 },
});

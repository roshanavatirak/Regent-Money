// The app's own on/off switch: a 51 × 31 pill, forest when on (lime in dark mode), grey when
// off, with a 27 px white knob that slides across. Android's built-in Switch is a thin track
// with a small thumb, which doesn't match the designs.

import React, { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../store';

const W = 51;
const H = 31;
const KNOB = 27;
const PAD = 2;

type Props = {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
};

export const BrandSwitch: React.FC<Props> = ({ value, onValueChange, disabled, accessibilityLabel }) => {
  const { isDark } = useTheme();
  const on = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    on.value = withTiming(value ? 1 : 0, { duration: 180 });
  }, [value]);

  const onColor = isDark ? '#B8F36B' : '#0B3D2C';
  const offColor = isDark ? 'rgba(255,255,255,0.18)' : '#CBD5E1';

  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(on.value, [0, 1], [offColor, onColor]),
  }));
  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: on.value * (W - KNOB - PAD * 2) }],
  }));

  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      style={disabled ? { opacity: 0.5 } : undefined}
    >
      <Animated.View style={[s.track, track]}>
        <Animated.View style={[s.knob, knob]} />
      </Animated.View>
    </Pressable>
  );
};

const s = StyleSheet.create({
  track: { width: W, height: H, borderRadius: H / 2, padding: PAD, justifyContent: 'center' },
  knob: {
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
});

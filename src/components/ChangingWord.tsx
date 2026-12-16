import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { useIsFocused } from '@react-navigation/native';

/** Long enough to read a word and forget it is moving. */
const HOLD_MS = 3200;
const OUT_MS = 260;
const IN_MS = 420;
const SHIFT = 7;

const Word = ({ text, active, style }: { text: string; active: boolean; style?: StyleProp<TextStyle> }) => {
  const opacity = useSharedValue(active ? 1 : 0);
  const y = useSharedValue(0);

  useEffect(() => {
    if (active) {
      // Waits for the old word to leave, so two words are never read on top of each other
      const ease = { duration: IN_MS, easing: Easing.out(Easing.cubic) };
      y.value = withSequence(withTiming(SHIFT, { duration: 0 }), withDelay(OUT_MS, withTiming(0, ease)));
      opacity.value = withDelay(OUT_MS, withTiming(1, ease));
    } else {
      const ease = { duration: OUT_MS, easing: Easing.in(Easing.cubic) };
      y.value = withTiming(-SHIFT, ease);
      opacity.value = withTiming(0, ease);
    }
  }, [active, opacity, y]);

  const motion = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: y.value }] }));
  return (
    <Animated.Text numberOfLines={1} style={[style, styles.word, motion]}>
      {text}
    </Animated.Text>
  );
};

/**
 * One word that slowly changes through `words`, fading up into place. As wide as the longest word,
 * so nothing around it moves. Rests while the screen is out of view or `paused`, and shows `still`
 * when the phone is set to reduce motion.
 */
export const ChangingWord = ({ words, still, paused, style }: { words: string[]; still: string; paused?: boolean; style?: StyleProp<TextStyle> }) => {
  const reduceMotion = useReducedMotion();
  const focused = useIsFocused();
  const [turn, setTurn] = useState(0);
  const running = focused && !paused && !reduceMotion && words.length > 1;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setTurn((t) => t + 1), HOLD_MS);
    return () => clearInterval(timer);
  }, [running]);

  if (reduceMotion || words.length === 0) return <Text style={style}>{still}</Text>;

  return (
    <View>
      {/* Unseen: these set the width */}
      {words.map((w) => (
        <Text key={w} numberOfLines={1} style={[style, styles.sizer]}>
          {w}
        </Text>
      ))}
      <Text style={[style, { opacity: 0 }]}> </Text>
      {words.map((w, i) => (
        <Word key={w} text={w} active={i === turn % words.length} style={style} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  word: { position: 'absolute', left: 0, top: 0 },
  sizer: { height: 0, opacity: 0 },
});

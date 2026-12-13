// src/features/goals/components/GoalEmptyState.tsx
//
// No goals yet: one blank boarding pass that fills in as you tap a starter,
// and one button to plan it.

import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Font from 'expo-font';
import { useTheme } from '../../../store';
import { GOAL_CATEGORIES } from '../../../services/goalService';
import { formatIndianCompactRupees } from '../services/goalNudgeTemplates';
import { FOREST, LIME, Perforation } from './ticketParts';
import { GoalIcon } from './GoalIcon';

interface GoalEmptyStateProps {
  /** Plan a goal of this category (`custom` for your own). */
  onPlan: (categoryId: string) => void;
}

const STARTERS: { id: string; label: string }[] = [
  { id: 'bike', label: 'Bike' },
  { id: 'travel', label: 'Trip' },
  { id: 'emergency', label: 'Safety net' },
  { id: 'gadget', label: 'Gadget' },
  { id: 'home', label: 'Home' },
  { id: 'custom', label: 'Your own' },
];

const takesLabel = (months: number) => {
  if (months >= 12 && months % 12 === 0) {
    const y = months / 12;
    return `${y} year${y === 1 ? '' : 's'}`;
  }
  return `${months} months`;
};

export const GoalEmptyState: React.FC<GoalEmptyStateProps> = ({ onPlan }) => {
  const { colors, isDark } = useTheme();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const [picked, setPicked] = useState('bike');

  const cat = GOAL_CATEGORIES.find((c) => c.id === picked) || GOAL_CATEGORIES[1];
  const own = picked === 'custom';

  const ink = colors.text;
  const muted = colors.textSecondary;
  const pageBg = isDark ? colors.background : '#F3F6F4';
  const line = isDark ? colors.border : '#E1E9E4';
  const dash = isDark ? 'rgba(255,255,255,0.16)' : '#DCE5E0';
  const accent = isDark ? LIME : FOREST;
  const accentFg = isDark ? FOREST : LIME;

  return (
    <View style={{ marginTop: 18 }}>
      {/* The blank pass */}
      <View style={[s.pass, { backgroundColor: colors.card }]}>
        <View style={s.top}>
          <View style={s.route}>
            <Text style={[s.routeText, { color: muted }]}>TODAY</Text>
            <View style={[s.routeLine, { backgroundColor: muted }]} />
            <Ionicons name="chevron-forward" size={10} color={muted} style={{ marginLeft: -6 }} />
            <View style={[s.routeBlank, { borderColor: dash }]} />
          </View>
          <Animated.Text
            key={cat.id}
            entering={FadeIn.duration(220)}
            style={[s.title, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}
            numberOfLines={1}
          >
            {own ? 'Your goal' : cat.defaultTitle}
          </Animated.Text>

          <View style={s.track}>
            <View style={[s.trackDash, { borderColor: dash }]} />
            {[25, 50, 75].map((m) => (
              <View key={m} style={[s.stop, { left: `${m}%`, backgroundColor: dash }]} />
            ))}
            <View style={s.rider}>
              <GoalIcon category={cat.id} size={18} tone="lime" />
            </View>
            <View style={[s.flag, { borderColor: accent }]}>
              <Ionicons name="flag-outline" size={11} color={accent} />
            </View>
          </View>
        </View>

        <Perforation notch={pageBg} line={line} />

        <View style={s.stub}>
          {[
            ['USUALLY', own ? 'You pick' : `~${formatIndianCompactRupees(cat.defaultAmount)}`],
            ['TAKES', own ? 'You pick' : takesLabel(cat.typicalMonths)],
            ['SAVED', '₹0'],
          ].map(([k, v]) => (
            <View key={k} style={{ flex: 1 }}>
              <Text style={[s.key, { color: muted }]}>{k}</Text>
              <Text style={[s.val, { color: ink }]} numberOfLines={1}>{v}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Starters */}
      <View style={s.chips}>
        {STARTERS.map((st) => {
          const on = st.id === picked;
          return (
            <Pressable
              key={st.id}
              onPress={() => setPicked(st.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[s.chip, on ? { backgroundColor: accent, borderColor: accent } : { backgroundColor: colors.card, borderColor: line }]}
            >
              <Text style={[s.chipText, { color: on ? accentFg : ink }, on && { fontWeight: '700' }]}>{st.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable
        onPress={() => onPlan(picked)}
        style={({ pressed }) => [s.plan, { backgroundColor: accent }, pressed && { transform: [{ scale: 0.98 }] }]}
        accessibilityRole="button"
      >
        <Text style={[s.planText, { color: accentFg }]}>Plan this goal</Text>
        <Ionicons name="arrow-forward" size={18} color={accentFg} />
      </Pressable>
    </View>
  );
};

const s = StyleSheet.create({
  pass: { borderRadius: 26, shadowColor: '#0B1F17', shadowOpacity: 0.08, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  top: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 14 },
  route: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  routeText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  routeLine: { width: 24, height: 1.4 },
  routeBlank: { width: 64, borderTopWidth: 2, borderStyle: 'dashed', marginLeft: 2 },
  title: { fontSize: 28, letterSpacing: -0.7, marginTop: 10 },

  track: { height: 34, marginTop: 16 },
  trackDash: { position: 'absolute', left: 0, right: 0, top: 15, borderTopWidth: 2, borderStyle: 'dashed' },
  stop: { position: 'absolute', top: 11, width: 10, height: 10, borderRadius: 5, marginLeft: -5 },
  rider: { position: 'absolute', left: 0, top: 1, width: 32, height: 32, borderRadius: 16, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  flag: { position: 'absolute', right: 0, top: 5, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },

  stub: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 18 },
  key: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6 },
  val: { fontSize: 16, fontWeight: '700', marginTop: 3 },

  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 26 },
  chip: { height: 44, paddingHorizontal: 18, borderRadius: 22, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '600' },

  plan: { height: 56, borderRadius: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 28 },
  planText: { fontSize: 16, fontWeight: '700' },
});

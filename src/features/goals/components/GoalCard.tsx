// src/features/goals/components/GoalCard.tsx
//
// One goal as a boarding pass: where it's headed and when on the ticket,
// how far along on the tear-off stub.

import React from 'react';
import { useGoalAccounts } from '../useGoalAccounts';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Font from 'expo-font';
import { useTheme, useGoalsStore } from '../../../store';
import type { Goal } from '../services/goalPacingService';
import { getGoalPacing } from '../services/goalPacingService';
import { getGoalCardCopy, formatIndianCompactRupees, formatIndianFullRupees } from '../services/goalNudgeTemplates';
import { getBankAllocationSummary } from '../services/goalBankAllocationService';
import { accountsOf } from '../goalAccounts';
import { FOREST, LIME, RouteLabel, goalArrivalLabel, goalStatusLabel, toneColor } from './ticketParts';
import { GoalIcon } from './GoalIcon';

interface GoalCardProps {
  goal: Goal;
  onPress: () => void;
  onLogSavings?: (goal: Goal) => void;
  onSecondaryAction?: (goal: Goal, action: string) => void;
  onEditImage?: (goal: Goal) => void;
  /** Lead ticket (the next goal due) gets the forest icon tile. */
  lead?: boolean;
}

const STUB = 104;

export const GoalCard: React.FC<GoalCardProps> = ({ goal, onPress, onEditImage, lead }) => {
  const { colors, isDark } = useTheme();
  const display = Font.isLoaded('BricolageGrotesque_700Bold')
    ? 'BricolageGrotesque_700Bold'
    : Font.isLoaded('BricolageGrotesque_800ExtraBold')
      ? 'BricolageGrotesque_800ExtraBold'
      : undefined;
  const big = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;

  const bankProfiles = useGoalAccounts();
  const allGoals = useGoalsStore((s) => s.goals);
  // Any account this goal uses that goals have over-allocated
  const shortOne = accountsOf(goal)
    .map((id) => bankProfiles.find((b) => b.id === id))
    .filter(Boolean)
    .map((b) => ({ bank: b!, sum: getBankAllocationSummary(b!, allGoals) }))
    .find((x) => x.sum.isOverallocated);
  const linkedBank = shortOne?.bank;
  const bankSummary = shortOne?.sum;

  const pacing = getGoalPacing(goal);
  const copy = getGoalCardCopy(pacing, Boolean(goal.reminder && !goal.reminder.paused));
  const chip = goalStatusLabel(pacing.status, pacing.monthsDelta);
  const done = pacing.status === 'completed';
  const pct = Math.min(100, Math.max(0, Math.round(pacing.pctSaved)));
  const behindBy = (pacing.status === 'behind' || pacing.status === 'slightly_behind') && pacing.gapPerMonth > 0
    ? `${formatIndianCompactRupees(pacing.gapPerMonth)}/mo short`
    : null;
  const stash = Boolean(goal.isMilestoneBased) || goal.category === 'wealth_stash';
  const to = done ? 'REACHED' : stash ? `MILESTONE ${goal.milestoneStep || 1}` : goalArrivalLabel(goal.targetDate);

  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const ink = colors.text;
  const muted = colors.textSecondary;
  const notch = isDark ? colors.background : '#F3F6F4';
  const line = isDark ? colors.border : '#E1E9E4';
  const tile = lead || done ? (isDark ? LIME : FOREST) : isDark ? 'rgba(255,255,255,0.08)' : '#E8EFEA';
  const statusColor = toneColor(chip.tone, isDark);
  const short = bankSummary?.isOverallocated;

  return (
    <Animated.View style={pressStyle}>
      <Pressable
        onPress={onPress}
        onLongPress={() => onEditImage?.(goal)}
        onPressIn={() => (scale.value = withSpring(0.98, { damping: 15, stiffness: 300 }))}
        onPressOut={() => (scale.value = withSpring(1, { damping: 15, stiffness: 300 }))}
        style={[s.card, { backgroundColor: colors.card, borderColor: line }]}
        accessibilityRole="button"
        accessibilityLabel={`${goal.name}. ${formatIndianFullRupees(pacing.saved)} of ${formatIndianCompactRupees(pacing.effectiveTarget)}, ${pct} percent. ${copy.statusText}`}
      >
        <View style={s.main}>
          <RouteLabel to={to} color={muted} />
          <View style={s.nameRow}>
            <View style={[s.tile, { backgroundColor: tile }]}>
              <GoalIcon category={goal.category} size={20} tone={lead || done ? (isDark ? 'lime' : 'forest') : 'plain'} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[s.name, { color: ink, fontFamily: display, fontWeight: display ? undefined : '700' }]} numberOfLines={1}>
                {goal.name}
              </Text>
              <Text style={[s.sub, { color: short ? (isDark ? '#FFA8A8' : '#C92A2A') : muted }]} numberOfLines={1}>
                {short
                  ? `${linkedBank?.bankName || 'Account'} short by ${formatIndianCompactRupees(bankSummary!.deficitAmount)}`
                  : `${formatIndianCompactRupees(pacing.saved)} of ${formatIndianCompactRupees(pacing.effectiveTarget)}`}
              </Text>
            </View>
          </View>
        </View>

        {/* Tear line with notches */}
        <View style={[s.tear, { borderColor: line }]} />
        <View style={[s.notch, { top: -9, backgroundColor: notch, borderBottomWidth: 1, borderColor: line }]} />
        <View style={[s.notch, { bottom: -9, backgroundColor: notch, borderTopWidth: 1, borderColor: line }]} />

        <View style={s.stub}>
          <Text style={[s.pct, { color: ink, fontFamily: big, fontWeight: big ? undefined : '800' }]}>{pct}%</Text>
          <Text style={[s.status, { color: statusColor }]} numberOfLines={1}>{behindBy || chip.label}</Text>
        </View>
      </Pressable>
    </Animated.View>
  );
};

const s = StyleSheet.create({
  card: { flexDirection: 'row', borderRadius: 22, borderWidth: 1 },
  main: { flex: 1, minWidth: 0, paddingVertical: 14, paddingLeft: 16, paddingRight: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 9 },
  tile: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, letterSpacing: -0.2 },
  sub: { fontSize: 12, marginTop: 1, fontVariant: ['tabular-nums'] },
  tear: { width: 0, borderLeftWidth: 2, borderStyle: 'dashed', marginVertical: 12 },
  notch: { position: 'absolute', right: STUB - 9, width: 18, height: 18, borderRadius: 9 },
  stub: { width: STUB, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  pct: { fontSize: 24, letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  status: { fontSize: 11, fontWeight: '700', marginTop: 1 },
});

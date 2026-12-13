// Goal history: every reached goal on one timeline, newest first.

import React, { useMemo } from 'react';
import { Modal, View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { useTheme } from '../../../store';
import type { Goal } from '../services/goalPacingService';
import { formatIndianCompactRupees } from '../services/goalNudgeTemplates';
import { paceLabel, reachedDayLabel, reachedGoals, takenLabel } from '../goalHistory';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

interface Props {
  visible: boolean;
  goals: Goal[];
  onClose: () => void;
  onOpenGoal: (goal: Goal) => void;
}

export const GoalHistoryModal: React.FC<Props> = ({ visible, goals, onClose, onOpenGoal }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };

  const rows = useMemo(() => reachedGoals(goals), [goals]);
  const saved = rows.reduce((sum, r) => sum + r.saved, 0);
  const early = rows.filter((r) => (r.monthsEarly ?? 0) > 0).length;

  const ink = colors.text;
  const muted = colors.textSecondary;
  const pageBg = isDark ? colors.background : '#F3F6F4';
  const surface = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const tagBg = isDark ? 'rgba(184,243,107,0.16)' : '#E8F6D6';
  const tagFg = isDark ? LIME : '#1F5C2E';
  const lateBg = isDark ? 'rgba(245,159,0,0.18)' : '#FFF1DA';
  const lateFg = isDark ? '#FFD27A' : '#8A5A00';

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: pageBg }}>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: Math.max(insets.top, 16) + 8, paddingBottom: insets.bottom + 32 }}
          showsVerticalScrollIndicator={false}
        >
          <View style={s.titleRow}>
            <Pressable onPress={onClose} style={[s.back, { backgroundColor: surface, borderColor: line }]} accessibilityLabel="Back" hitSlop={6}>
              <Feather name="chevron-left" size={20} color={ink} />
            </Pressable>
            <Text style={[s.pageTitle, { color: ink }, heading]}>History</Text>
          </View>

          <View style={s.stats}>
            <View style={[s.stat, { backgroundColor: FOREST }]}>
              <Text style={[s.statValue, { color: '#FFFFFF' }, heading]}>{rows.length}</Text>
              <Text style={[s.statLabel, { color: '#B5CEC1' }]}>Goals reached</Text>
            </View>
            <View style={[s.stat, { backgroundColor: surface, borderColor: line, borderWidth: 1 }]}>
              <Text style={[s.statValue, { color: ink }, heading]} numberOfLines={1} adjustsFontSizeToFit>
                {formatIndianCompactRupees(saved)}
              </Text>
              <Text style={[s.statLabel, { color: muted }]}>Saved</Text>
            </View>
            <View style={[s.stat, { backgroundColor: surface, borderColor: line, borderWidth: 1 }]}>
              <Text style={[s.statValue, { color: ink }, heading]}>{early}</Text>
              <Text style={[s.statLabel, { color: muted }]}>Early</Text>
            </View>
          </View>

          <View style={s.timeline}>
            {rows.length > 1 && <View style={[s.rail, { borderColor: isDark ? 'rgba(181,206,193,0.3)' : '#C9D6CE' }]} />}
            {rows.map((r) => {
              const pace = paceLabel(r.monthsEarly);
              const late = (r.monthsEarly ?? 0) < 0;
              const took = takenLabel(r.monthsTaken);
              return (
                <View key={r.goal.id} style={s.item}>
                  <View style={[s.dot, { borderColor: isDark ? LIME : FOREST, backgroundColor: isDark ? FOREST : LIME }]} />
                  <Text style={[s.date, { color: muted }]}>{reachedDayLabel(r.reachedAt)}</Text>
                  <Pressable
                    onPress={() => onOpenGoal(r.goal)}
                    style={({ pressed }) => [s.card, { backgroundColor: surface, borderColor: line }, pressed && { opacity: 0.85 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`${r.goal.name}, ${formatIndianCompactRupees(r.saved)}${pace ? `, ${pace}` : ''}`}
                  >
                    <View style={s.cardTop}>
                      <Text style={[s.name, { color: ink }]} numberOfLines={1}>
                        {r.goal.name}
                      </Text>
                      <Text style={[s.amount, { color: ink }, heading]}>{formatIndianCompactRupees(r.saved)}</Text>
                    </View>
                    {(took || pace) ? (
                      <View style={s.cardBottom}>
                        <Text style={[s.took, { color: muted }]}>{took}</Text>
                        {pace ? (
                          <View style={[s.tag, { backgroundColor: late ? lateBg : tagBg }]}>
                            <Text style={[s.tagText, { color: late ? lateFg : tagFg }]}>{pace}</Text>
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </Pressable>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  back: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pageTitle: { fontSize: 24, letterSpacing: -0.5 },

  stats: { flexDirection: 'row', gap: 8, marginTop: 16 },
  stat: { flex: 1, borderRadius: 18, padding: 12 },
  statValue: { fontSize: 22, letterSpacing: -0.4 },
  statLabel: { fontSize: 11.5, marginTop: 2 },

  timeline: { marginTop: 22, paddingLeft: 30 },
  rail: { position: 'absolute', left: 8, top: 10, bottom: 40, borderLeftWidth: 2, borderStyle: 'dashed' },
  item: { marginBottom: 14 },
  dot: { position: 'absolute', left: -30, top: 0, width: 18, height: 18, borderRadius: 9, borderWidth: 4 },
  date: { fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  card: { marginTop: 6, borderWidth: 1, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14 },
  cardTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: '700' },
  amount: { fontSize: 16 },
  cardBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, minHeight: 22 },
  took: { fontSize: 12 },
  tag: { height: 22, paddingHorizontal: 8, borderRadius: 11, justifyContent: 'center' },
  tagText: { fontSize: 11, fontWeight: '700' },
});

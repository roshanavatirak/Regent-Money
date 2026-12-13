// src/features/goals/components/ticketParts.tsx
//
// Shared pieces of the boarding-pass Goals design: the tear line between a
// ticket and its stub, the metro line a goal travels along, and goal icons/labels.

import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { GOAL_CATEGORIES } from '../../../services/goalService';
import { normalizeTargetYearMonth } from '../services/goalPacingService';
import { formatFinishMonthDisplay } from '../services/goalNudgeTemplates';

export const FOREST = '#0B3D2C';
export const LIME = '#B8F36B';

/** Outline Ionicon for a goal's category (falls back to a trophy). */
export function goalIconName(goal: { category?: string; icon?: string }): string {
  const cat = GOAL_CATEGORIES.find((c) => c.id === goal.category);
  const base = cat?.icon || goal.icon || 'trophy';
  return base.endsWith('-outline') ? base : `${base}-outline`;
}

const BANK_SHORT: Record<string, string> = {
  'state bank of india': 'SBI',
  'bank of baroda': 'BoB',
  'bank of india': 'BOI',
  'bank of maharashtra': 'BoM',
  'punjab national bank': 'PNB',
  'union bank of india': 'Union Bank',
  'central bank of india': 'Central Bank',
  'indian overseas bank': 'IOB',
};

/** "HDFC", "SBI", "BoB" — a bank name short enough for a ticket stub. */
export function shortBankName(name: string = ''): string {
  const n = name.trim();
  const known = BANK_SHORT[n.toLowerCase()];
  if (known) return known;
  const stripped = n.replace(/\s+(bank)(\s+(ltd|limited))?\.?$/i, '').trim();
  return stripped || n || 'Account';
}

/** "FEB 2027" — the month a goal is due, for the ticket's route line. */
export function goalArrivalLabel(targetDate: any): string {
  return formatFinishMonthDisplay(normalizeTargetYearMonth(targetDate)).toUpperCase();
}

/** Short status for a goal, in the tone the ticket stub shows it. */
export function goalStatusLabel(status: string, monthsDelta: number) {
  switch (status) {
    case 'completed':
      return { label: 'Reached', tone: 'gold' as const };
    case 'ahead':
      return { label: `${monthsDelta} mo early`, tone: 'green' as const };
    case 'on_pace':
      return { label: 'On track', tone: 'green' as const };
    case 'slightly_behind':
      return { label: 'A little behind', tone: 'amber' as const };
    case 'behind':
      return { label: 'Behind', tone: 'amber' as const };
    default:
      return { label: 'Not started', tone: 'grey' as const };
  }
}

export function toneColor(tone: 'green' | 'amber' | 'gold' | 'grey', isDark: boolean): string {
  if (tone === 'green') return isDark ? LIME : '#1F7A4A';
  if (tone === 'amber') return isDark ? '#FFB86B' : '#A3530A';
  if (tone === 'gold') return isDark ? '#F2CC60' : '#8A6A00';
  return isDark ? '#9FB0A7' : '#5B6B63';
}

/** "TODAY → FEB 2027" */
export const RouteLabel: React.FC<{ to: string; color: string }> = ({ to, color }) => (
  <View style={s.routeLabel}>
    <Text style={[s.routeText, { color }]}>TODAY</Text>
    <View style={[s.routeLine, { backgroundColor: color }]} />
    <Ionicons name="chevron-forward" size={10} color={color} style={{ marginLeft: -6 }} />
    <Text style={[s.routeText, { color }]} numberOfLines={1}>{to}</Text>
  </View>
);

/** Dashed tear line across a ticket, with round notches cut into both edges. */
export const Perforation: React.FC<{ notch: string; line: string }> = ({ notch, line }) => (
  <View style={s.perf}>
    <View style={[s.notch, { left: -9, backgroundColor: notch }]} />
    <View style={[s.perfLine, { borderColor: line }]} />
    <View style={[s.notch, { right: -9, backgroundColor: notch }]} />
  </View>
);

/** Front view of a metro train, for the rider on the milestone line. */
export const TrainIcon: React.FC<{ size?: number; color: string }> = ({ size = 16, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x={5} y={2.5} width={14} height={15} rx={4} stroke={color} strokeWidth={2} />
    <Path d="M8 6.5h8v4H8z" fill={color} />
    <Circle cx={9} cy={14} r={1.2} fill={color} />
    <Circle cx={15} cy={14} r={1.2} fill={color} />
    <Path d="M8.5 20.5l-1.5 2M15.5 20.5l1.5 2M7 22.5h10" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>
);

/**
 * The goal as a metro line: the stations (25%, 50%, 75%, the goal) sit on the route as labelled
 * stops, each with the day it was reached or the month it's due underneath, and the train rides
 * the route where the saved amount is. Still, no motion.
 */
export const MetroLine: React.FC<{
  pct: number;
  savedLabel: string;
  /** `late`: the month it really arrives at your pace, shown in red under the plan's month. */
  stops: Array<{ label: string; date: string; reached: boolean; late?: string }>;
  /** Route ahead, route travelled. */
  line: string;
  fill: string;
  /** Reached station: background and text. */
  stationOn: string;
  stationOnText: string;
  /** Station ahead: background (the card) and text. */
  stationOff: string;
  stationOffText: string;
  /** The train: its disc and the train drawn on it. */
  train: string;
  trainIcon: string;
  muted: string;
  good: string;
  bad: string;
}> = ({ pct, savedLabel, stops, line, fill, stationOn, stationOnText, stationOff, stationOffText, train, trainIcon, muted, good, bad }) => {
  const [w, setW] = useState(0);
  const DOT = 14;
  const TRAIN = 28;
  // Stations at 25/50/75/100% of the route, inset so the end labels fit
  const inset = 20;
  const lineW = Math.max(0, w - inset * 2);
  const at = (p: number) => inset + (lineW * Math.max(0, Math.min(100, p))) / 100;
  // The train never covers a station: next to one, it waits just past it (or just before it)
  const gap = DOT / 2 + TRAIN / 2 + 2;
  let trainX = at(pct);
  stops.forEach((_, i) => {
    const sx = at((i + 1) * 25);
    if (Math.abs(trainX - sx) < gap) trainX = pct >= (i + 1) * 25 ? sx + gap : sx - gap;
  });
  trainX = Math.max(TRAIN / 2, Math.min(w - TRAIN / 2, trainX));
  return (
    <View style={[s.metro, stops.some((x) => x.late) && { height: 90 }]} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityLabel={`${savedLabel} saved. ${stops.map((x) => `${x.label} ${x.reached ? 'reached' : 'due'} ${x.date}${x.late ? `, arriving late in ${x.late}` : ''}`).join('. ')}`}>
      {w > 0 && (
        <>
          <View style={[s.metroLine, { left: inset, width: lineW, backgroundColor: line }]} />
          <View style={[s.metroLine, { left: inset, width: Math.max(0, trainX - inset), backgroundColor: fill }]} />
          {stops.map((st, i) => {
            const x = at((i + 1) * 25);
            return (
              <View key={st.label} style={[s.metroStop, { left: x - 40 }]}>
                <Text style={[s.metroStationText, { color: st.reached ? stationOnText : stationOffText }]} numberOfLines={1}>
                  {st.label}
                </Text>
                <View style={[s.metroDot, st.reached ? { backgroundColor: stationOn, borderColor: stationOn } : { backgroundColor: stationOff, borderColor: line }]} />
                <Text style={[s.metroDate, { color: st.reached ? good : muted }]} numberOfLines={1}>
                  {st.date}
                </Text>
                {!!st.late && (
                  <Text style={[s.metroLate, { color: bad }]} numberOfLines={1}>
                    {st.late}
                  </Text>
                )}
              </View>
            );
          })}
          <View style={[s.metroTrain, { left: trainX - TRAIN / 2, width: TRAIN, height: TRAIN, borderRadius: TRAIN / 2, backgroundColor: train, borderColor: stationOff }]}>
            <TrainIcon size={15} color={trainIcon} />
          </View>
        </>
      )}
    </View>
  );
};

const s = StyleSheet.create({
  routeLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  routeText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6 },
  routeLine: { width: 22, height: 1.4 },

  perf: { height: 18, justifyContent: 'center' },
  notch: { position: 'absolute', top: 0, width: 18, height: 18, borderRadius: 9 },
  perfLine: { marginHorizontal: 18, borderTopWidth: 2, borderStyle: 'dashed' },

  metro: { height: 74, marginTop: 14 },
  metroLate: { fontSize: 11, fontWeight: '700', marginTop: 1 },
  metroLine: { position: 'absolute', top: 29, height: 6, borderRadius: 3 },
  metroStop: { position: 'absolute', top: 0, width: 80, alignItems: 'center' },
  metroStationText: { fontSize: 12, fontWeight: '800', height: 18 },
  metroDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, marginTop: 7 },
  metroDate: { fontSize: 11, fontWeight: '600', marginTop: 10 },
  metroTrain: { position: 'absolute', top: 18, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
});

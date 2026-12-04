// The list behind the "Where it went" stepper: this cycle and earlier ones, each with what was
// spent and a bar to compare at a glance. Tap one to look at it. Same sheet style as the
// person picker.

import React from 'react';
import { Modal, View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../store';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

export interface CycleListItem {
  offset: number;
  name: string;
  range: string;
  total: number;
  note?: string;
}

const inr = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;

type Props = {
  visible: boolean;
  title: string;
  items: CycleListItem[];
  selectedOffset: number;
  hidden?: boolean;
  onPick: (offset: number) => void;
  onMore?: () => void;
  onClose: () => void;
};

export const CycleListSheet: React.FC<Props> = ({ visible, title, items, selectedOffset, hidden, onPick, onMore, onClose }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const max = Math.max(1, ...items.map((i) => i.total));
  const ink = colors.text;
  const muted = colors.textSecondary;
  const line = isDark ? colors.border : '#E1E9E4';
  const accent = isDark ? LIME : FOREST;

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
          <View style={[s.grabber, { backgroundColor: line }]} />
          <View style={s.head}>
            <Text style={[s.title, { color: ink }]}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <Feather name="x" size={20} color={muted} />
            </Pressable>
          </View>
          <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ paddingHorizontal: 20 }}>
            {items.map((it, i) => {
              const on = it.offset === selectedOffset;
              return (
                <Pressable
                  key={it.offset}
                  onPress={() => onPick(it.offset)}
                  style={({ pressed }) => [
                    s.row,
                    i < items.length - 1 && { borderBottomColor: line, borderBottomWidth: StyleSheet.hairlineWidth },
                    pressed && { opacity: 0.6 },
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${it.name}, ${it.range}, ${hidden ? 'amount hidden' : inr(it.total)}`}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={s.nameRow}>
                      <Text style={[s.name, { color: ink }, on && { fontWeight: '800' }]}>{it.name}</Text>
                      <Text style={[s.range, { color: muted }]} numberOfLines={1}>{it.range}</Text>
                    </View>
                    <View style={[s.track, { backgroundColor: line }]}>
                      <View style={[s.bar, { width: `${Math.max(4, Math.round((it.total / max) * 100))}%`, backgroundColor: on ? accent : isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]} />
                    </View>
                    {!!it.note && <Text style={[s.note, { color: muted }]}>{it.note}</Text>}
                  </View>
                  <Text style={[s.total, { color: ink }]}>{hidden ? '₹ •••' : inr(it.total)}</Text>
                  {on ? <Feather name="check" size={18} color={accent} /> : <View style={{ width: 18 }} />}
                </Pressable>
              );
            })}
            {onMore ? (
              <Pressable onPress={onMore} style={s.more} accessibilityRole="button">
                <Text style={[s.moreText, { color: accent }]}>Show older cycles</Text>
                <Feather name="chevron-down" size={15} color={accent} />
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 8, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 10 },
  title: { fontSize: 17, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  name: { fontSize: 15, fontWeight: '600' },
  range: { fontSize: 12.5, flexShrink: 1 },
  track: { height: 6, borderRadius: 3, marginTop: 7, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
  note: { fontSize: 11.5, marginTop: 4 },
  total: { fontSize: 15, fontWeight: '700', minWidth: 74, textAlign: 'right', fontVariant: ['tabular-nums'] },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  moreText: { fontSize: 13.5, fontWeight: '700' },
});

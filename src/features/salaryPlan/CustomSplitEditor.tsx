// "Custom" split: Split by % or ₹, one input per part, and a line saying whether it adds up.

import React from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../store';
import { bucketColors } from './useSalaryPlan';
import { percentsFromAmounts, type Split } from './salaryPlanModel';

export interface EditorValue {
  mode: 'percent' | 'amount';
  /** Needs, wants, savings as typed. */
  texts: [string, string, string];
}

const inr = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
const num = (t: string) => Number(String(t).replace(/[^0-9.]/g, '')) || 0;

/** The editor as a split (percents) and whether it can be used. */
export function readEditor(
  v: EditorValue,
  salary: number
): { split: Split | null; ok: boolean; note: string; amounts?: Split } {
  const [a, b, c] = v.texts.map(num);
  if (v.mode === 'percent') {
    const parts = [a, b, c].map((x) => Math.round(x));
    const sum = parts[0] + parts[1] + parts[2];
    if (sum === 100) return { split: { needs: parts[0], wants: parts[1], savings: parts[2] }, ok: true, note: 'Adds up to 100%' };
    return { split: null, ok: false, note: sum < 100 ? `${100 - sum}% left` : `${sum - 100}% over` };
  }
  const sum = a + b + c;
  if (!(salary > 0)) return { split: null, ok: false, note: 'Add your salary first' };
  if (Math.abs(sum - salary) < 1) {
    const amounts = { needs: a, wants: b, savings: c };
    return { split: percentsFromAmounts(salary, amounts), ok: true, note: `All ${inr(salary)} planned`, amounts };
  }
  return { split: null, ok: false, note: sum < salary ? `${inr(salary - sum)} left to plan` : `${inr(sum - salary)} over` };
}

/** Editor text for a split, in either mode. `exact` = rupees the user typed before, shown as typed. */
export function editorFor(split: Split, mode: 'percent' | 'amount', salary: number, exact?: Split | null): EditorValue {
  if (mode === 'percent') return { mode, texts: [String(split.needs), String(split.wants), String(split.savings)] };
  if (exact) return { mode, texts: [String(exact.needs), String(exact.wants), String(exact.savings)] };
  const needs = Math.round((salary * split.needs) / 100);
  const wants = Math.round((salary * split.wants) / 100);
  return { mode, texts: [String(needs), String(wants), String(Math.max(0, Math.round(salary) - needs - wants))] };
}

type Props = {
  value: EditorValue;
  salary: number;
  onChange: (v: EditorValue) => void;
};

export const CustomSplitEditor: React.FC<Props> = ({ value, salary, onChange }) => {
  const { colors, isDark } = useTheme();
  const c = bucketColors(isDark);
  const ink = colors.text;
  const muted = colors.textSecondary;
  const line = isDark ? colors.border : '#E1E9E4';
  const fieldBg = isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4';
  const read = readEditor(value, salary);
  const amountMode = value.mode === 'amount';
  const parts: { name: string; color: string }[] = [
    { name: 'Needs', color: c.need },
    { name: 'Wants', color: c.want },
    { name: 'Savings', color: c.save },
  ];

  const switchMode = (mode: 'percent' | 'amount') => {
    if (mode === value.mode) return;
    // Keep the split the user was looking at, shown in the other unit
    const current = read.split ?? (value.mode === 'percent'
      ? { needs: num(value.texts[0]), wants: num(value.texts[1]), savings: num(value.texts[2]) }
      : percentsFromAmounts(salary, { needs: num(value.texts[0]), wants: num(value.texts[1]), savings: num(value.texts[2]) }));
    onChange(editorFor(current, mode, salary));
  };

  return (
    <View>
      <View style={s.modeRow}>
        <Text style={[s.modeLabel, { color: muted }]}>Split by</Text>
        <View style={[s.modeTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E9EFEB' }]} accessibilityRole="radiogroup">
          {(['percent', 'amount'] as const).map((m) => {
            const on = value.mode === m;
            return (
              <Pressable
                key={m}
                onPress={() => switchMode(m)}
                style={[s.modeBtn, on && { backgroundColor: colors.card }]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={m === 'percent' ? 'Split by percent' : 'Split by amount'}
              >
                <Text style={[s.modeText, { color: on ? ink : muted }, on && { fontWeight: '800' }]}>{m === 'percent' ? '%' : '₹'}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {parts.map((p, i) => {
        const typed = num(value.texts[i]);
        const pctNow = amountMode ? (salary > 0 ? Math.round((typed / salary) * 100) : 0) : Math.round(typed);
        const rupeesNow = amountMode ? typed : Math.round((salary * typed) / 100);
        return (
          <View key={p.name} style={[s.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line }]}>
            <View style={[s.dot, { backgroundColor: p.color }]} />
            <View style={{ flex: 1 }}>
              <Text style={[s.rowName, { color: ink }]}>{p.name}</Text>
              <Text style={[s.rowSub, { color: muted }]}>{amountMode ? `${pctNow}% of salary` : salary > 0 ? inr(rupeesNow) : ' '}</Text>
            </View>
            <View style={[s.inputBox, { backgroundColor: fieldBg, borderColor: line, width: amountMode ? 116 : 84 }]}>
              {amountMode && <Text style={[s.unit, { color: muted }]}>₹</Text>}
              <TextInput
                value={value.texts[i]}
                onChangeText={(t) => {
                  const texts = [...value.texts] as EditorValue['texts'];
                  texts[i] = t.replace(/[^0-9]/g, '').slice(0, amountMode ? 9 : 3);
                  onChange({ ...value, texts });
                }}
                keyboardType="number-pad"
                style={[s.input, { color: ink }]}
                accessibilityLabel={`${p.name} ${amountMode ? 'amount' : 'percent'}`}
              />
              {!amountMode && <Text style={[s.unit, { color: muted }]}>%</Text>}
            </View>
          </View>
        );
      })}

      <View style={s.check}>
        <Feather name={read.ok ? 'check' : 'alert-circle'} size={14} color={read.ok ? (isDark ? '#B8F36B' : '#16A34A') : muted} />
        <Text style={[s.checkText, { color: read.ok ? (isDark ? '#B8F36B' : '#16A34A') : muted }]}>{read.note}</Text>
      </View>
    </View>
  );
};

const s = StyleSheet.create({
  modeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 },
  modeLabel: { fontSize: 13, fontWeight: '700' },
  modeTrack: { flexDirection: 'row', padding: 3, borderRadius: 12 },
  modeBtn: { width: 44, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  modeText: { fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  rowName: { fontSize: 14.5, fontWeight: '700' },
  rowSub: { fontSize: 12.5, marginTop: 1 },
  inputBox: { height: 44, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 3, paddingHorizontal: 12 },
  unit: { fontSize: 15, fontWeight: '700' },
  input: { flex: 1, textAlign: 'right', fontSize: 16, fontWeight: '800', paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  check: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6 },
  checkText: { fontSize: 13, fontWeight: '700' },
});

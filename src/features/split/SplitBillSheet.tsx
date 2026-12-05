// "Split this bill": the user's share counts as spending; each friend's share goes to Borrow &
// Lend as money they owe. Equally by default (the user keeps the odd paisa), or by amount.
// Same sheet style as PersonPickerSheet / LinkSimilarSheet.

import React, { useMemo, useState } from 'react';
import { Modal, View, Text, Pressable, TextInput, ScrollView, StyleSheet, Platform } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, usePeerStore } from '../../store';
import { Avatar, PersonPickerSheet } from '../../components/PersonPickerSheet';
import { createCounterparty } from '../../services/counterpartyService';
import { equalSplit, splitProblem } from './splitModel';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const inr = (paise: number) => `₹${(Math.max(0, paise) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const toPaise = (s: string) => Math.round((parseFloat(s) || 0) * 100);

export interface SplitShare {
  contactId: string;
  /** Paise. */
  amount: number;
}

type Props = {
  visible: boolean;
  /** The bill, in rupees. */
  amount: number;
  /** "Food & Dining": where the user's share is counted. */
  categoryLabel: string;
  /** Shares already saved (editing a split). */
  initial?: SplitShare[];
  onSave: (shares: SplitShare[]) => void;
  onRemove?: () => void;
  onClose: () => void;
};

type Row = { contactId: string; amountText: string };

export const SplitBillSheet: React.FC<Props> = ({ visible, amount, categoryLabel, initial, onSave, onRemove, onClose }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const contacts = usePeerStore((s) => s.contacts);
  const totalPaise = Math.round(Math.abs(amount) * 100);

  // Mounted fresh each time it opens (callers render it only while open)
  const startsEqual = !initial?.length || (() => {
    const { each } = equalSplit(totalPaise, initial.length);
    return initial.every((s) => s.amount === each);
  })();
  const [mode, setMode] = useState<'equal' | 'amount'>(startsEqual ? 'equal' : 'amount');
  const [rows, setRows] = useState<Row[]>(() => (initial || []).map((s) => ({ contactId: s.contactId, amountText: String(s.amount / 100) })));
  const [picking, setPicking] = useState(false);

  const nameOf = (id: string) => contacts.find((c) => c.id === id)?.displayName || 'Friend';
  const kindOf = (id: string) => contacts.find((c) => c.id === id)?.kind;

  const shares = useMemo(() => {
    if (mode === 'equal') {
      const { mine, each } = equalSplit(totalPaise, rows.length);
      return { mine: rows.length ? mine : totalPaise, friends: rows.map(() => each) };
    }
    const friends = rows.map((r) => toPaise(r.amountText));
    return { mine: totalPaise - friends.reduce((a, b) => a + b, 0), friends };
  }, [mode, rows, totalPaise]);
  const owed = shares.friends.reduce((a, b) => a + b, 0);
  const problem = splitProblem(totalPaise, shares.friends);

  const addFriend = (contactId: string) => {
    setPicking(false);
    if (rows.some((r) => r.contactId === contactId)) return;
    setRows((prev) => {
      const next = [...prev, { contactId, amountText: '' }];
      if (mode === 'amount') {
        // Start the new friend on an equal part of what's still the user's
        const { each } = equalSplit(totalPaise, next.length);
        next[next.length - 1].amountText = String(each / 100);
      }
      return next;
    });
  };

  const switchMode = (m: 'equal' | 'amount') => {
    if (m === mode) return;
    if (m === 'amount') {
      // Keep the numbers the user was looking at
      setRows((prev) => prev.map((r, i) => ({ ...r, amountText: String((shares.friends[i] || 0) / 100) })));
    }
    setMode(m);
  };

  const save = () => {
    if (problem) return;
    onSave(rows.map((r, i) => ({ contactId: r.contactId, amount: shares.friends[i] })));
  };

  const ink = colors.text;
  const muted = colors.textSecondary;
  const surface = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const field = isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4';
  const accent = isDark ? LIME : FOREST;
  const accentFg = isDark ? FOREST : LIME;
  const green = isDark ? LIME : '#0B6B3A';
  const mint = isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8';

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior="padding" style={{ width: '100%' }}>
          <View style={[s.sheet, { backgroundColor: surface, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
            <View style={[s.grabber, { backgroundColor: line }]} />
            <View style={s.head}>
              <View style={{ flex: 1 }}>
                <Text style={[s.title, { color: ink }]}>Split {inr(totalPaise)}</Text>
                <Text style={[s.sub, { color: muted }]}>Only your share counts as spending</Text>
              </View>
              <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
                <Feather name="x" size={20} color={muted} />
              </Pressable>
            </View>

            <View style={[s.seg, { backgroundColor: line }]}>
              {(['equal', 'amount'] as const).map((m) => {
                const on = mode === m;
                return (
                  <Pressable key={m} onPress={() => switchMode(m)} style={[s.segBtn, on && { backgroundColor: surface }]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                    <Text style={[s.segText, { color: on ? ink : muted }, on && { fontWeight: '700' }]}>{m === 'equal' ? 'Equally' : 'By amount'}</Text>
                  </Pressable>
                );
              })}
            </View>

            <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ paddingHorizontal: 20 }} keyboardShouldPersistTaps="handled">
              <View style={[s.row, { borderBottomColor: line }]}>
                <View style={[s.you, { backgroundColor: accent }]}>
                  <Text style={[s.youText, { color: accentFg }]}>You</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.name, { color: ink }]}>You</Text>
                  <Text style={[s.meta, { color: muted }]} numberOfLines={1}>Counts as {categoryLabel}</Text>
                </View>
                <View style={[s.amountBox, { backgroundColor: field }]}>
                  <Text style={[s.amountReadonly, { color: shares.mine < 0 ? '#C92A2A' : ink }]}>{shares.mine < 0 ? '−' : ''}{inr(Math.abs(shares.mine))}</Text>
                </View>
              </View>

              {rows.map((r, i) => (
                <View key={r.contactId} style={[s.row, { borderBottomColor: line }]}>
                  <Avatar name={nameOf(r.contactId)} size={40} kind={kindOf(r.contactId)} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[s.name, { color: ink }]} numberOfLines={1}>{nameOf(r.contactId)}</Text>
                    <Text style={[s.meta, { color: green, fontWeight: '600' }]}>Owes you</Text>
                  </View>
                  <View style={[s.amountBox, { backgroundColor: field }]}>
                    <Text style={[s.prefix, { color: muted }]}>₹</Text>
                    {mode === 'equal' ? (
                      <Text style={[s.amountReadonly, { color: ink }]}>{(shares.friends[i] / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</Text>
                    ) : (
                      <TextInput
                        value={r.amountText}
                        onChangeText={(v) => setRows((prev) => prev.map((x, j) => (j === i ? { ...x, amountText: v.replace(/[^0-9.]/g, '') } : x)))}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={muted}
                        style={[s.amountInput, { color: ink }]}
                        accessibilityLabel={`${nameOf(r.contactId)}'s share`}
                      />
                    )}
                  </View>
                  <Pressable onPress={() => setRows((prev) => prev.filter((_, j) => j !== i))} hitSlop={8} style={s.remove} accessibilityLabel={`Remove ${nameOf(r.contactId)}`}>
                    <Feather name="x" size={16} color={muted} />
                  </Pressable>
                </View>
              ))}

              <Pressable onPress={() => setPicking(true)} style={[s.add, { borderColor: line }]} accessibilityRole="button">
                <View style={[s.addIcon, { backgroundColor: accent }]}>
                  <Feather name="plus" size={18} color={accentFg} />
                </View>
                <Text style={[s.name, { color: ink }]}>Add a friend</Text>
              </Pressable>

              {rows.length > 0 && (
                <View style={[s.summary, { backgroundColor: mint }]}>
                  <View style={s.sumRow}>
                    <Text style={[s.sumText, { color: green }]}>Your spending</Text>
                    <Text style={[s.sumText, s.sumBold, { color: green }]}>{inr(shares.mine)}</Text>
                  </View>
                  <View style={s.sumRow}>
                    <Text style={[s.sumText, { color: green }]}>Friends owe you · in Borrow &amp; Lend</Text>
                    <Text style={[s.sumText, s.sumBold, { color: green }]}>{inr(owed)}</Text>
                  </View>
                  {!!problem && <Text style={[s.problem, { color: '#C92A2A' }]}>{problem}</Text>}
                </View>
              )}
            </ScrollView>

            <View style={s.actions}>
              {onRemove ? (
                <Pressable onPress={onRemove} style={[s.ghost, { borderColor: line }]} accessibilityRole="button">
                  <Text style={[s.ghostText, { color: '#C92A2A' }]}>Remove split</Text>
                </Pressable>
              ) : (
                <Pressable onPress={onClose} style={[s.ghost, { borderColor: line }]} accessibilityRole="button">
                  <Text style={[s.ghostText, { color: ink }]}>Cancel</Text>
                </Pressable>
              )}
              <Pressable
                onPress={save}
                disabled={!!problem}
                style={[s.primary, { backgroundColor: problem ? (isDark ? 'rgba(255,255,255,0.12)' : '#C9D4CE') : accent }]}
                accessibilityRole="button"
                accessibilityState={{ disabled: !!problem }}
              >
                <Text style={[s.primaryText, { color: problem ? muted : accentFg }]}>Split bill</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>

      <PersonPickerSheet
        visible={picking}
        onClose={() => setPicking(false)}
        title="Split with"
        excludeIds={rows.map((r) => r.contactId)}
        onPick={(c) => addFriend(c.id)}
        onCreate={(name, kind) => {
          try {
            addFriend(createCounterparty(name, kind).id);
          } catch {
            setPicking(false);
          }
        }}
      />
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 8, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 6 },
  head: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 20, paddingVertical: 10 },
  title: { fontSize: 17, fontWeight: '700' },
  sub: { fontSize: 12.5, marginTop: 3 },
  seg: { flexDirection: 'row', marginHorizontal: 20, marginTop: 4, marginBottom: 6, padding: 4, borderRadius: 999 },
  segBtn: { flex: 1, height: 38, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth },
  you: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  youText: { fontSize: 13, fontWeight: '800' },
  name: { fontSize: 15, fontWeight: '600' },
  meta: { fontSize: 12.5, marginTop: 2 },
  amountBox: { width: 104, height: 40, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: 12, gap: 4 },
  prefix: { fontSize: 14, fontWeight: '700' },
  amountReadonly: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  amountInput: { flex: 1, fontSize: 15, fontWeight: '700', textAlign: 'right', paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  remove: { width: 24, alignItems: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, padding: 10, borderWidth: 1, borderRadius: 18 },
  addIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  summary: { marginTop: 14, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, gap: 6 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  sumText: { fontSize: 13 },
  sumBold: { fontWeight: '700' },
  problem: { fontSize: 13, fontWeight: '600', marginTop: 4 },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 14 },
  ghost: { flex: 1, height: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 15, fontWeight: '700' },
  primary: { flex: 1.4, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '700' },
});

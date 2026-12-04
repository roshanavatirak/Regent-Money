// "Was this for a shared bill?": shown after tagging money in as Friend repaid when that
// friend has nothing open. Picking the bill splits it after the fact (the friend's share =
// this repayment), so only the user's part counts as spending and the repayment settles it.
// Same sheet style as LinkSimilarSheet.

import React, { useState } from 'react';
import { Modal, View, Text, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { useTheme } from '../../store';
import { Avatar } from '../../components/PersonPickerSheet';
import { getCategory } from '../../constants/categories';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const inr = (rupees: number) => `₹${Math.abs(rupees).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export interface ForgotBill {
  id: string;
  amount: number;
  timestamp: number;
  merchant?: string;
  category?: string;
}

type Props = {
  visible: boolean;
  friendName: string;
  /** The repayment, in rupees. */
  amount: number;
  bills: ForgotBill[];
  onPick: (bill: ForgotBill) => void;
  onSkip: () => void;
};

export const ForgotSplitSheet: React.FC<Props> = ({ visible, friendName, amount, bills, onPick, onSkip }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<string | null>(bills[0]?.id ?? null);
  const bill = bills.find((b) => b.id === picked);

  const ink = colors.text;
  const muted = colors.textSecondary;
  const line = isDark ? colors.border : '#E1E9E4';
  const accent = isDark ? LIME : FOREST;
  const accentFg = isDark ? FOREST : LIME;
  const first = friendName.trim().split(/\s+/)[0] || 'They';

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onSkip}>
      <View style={s.backdrop}>
        <View style={[s.sheet, { backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
          <View style={[s.grabber, { backgroundColor: line }]} />
          <View style={s.head}>
            <Avatar name={friendName} size={44} />
            <View style={{ flex: 1 }}>
              <Text style={[s.title, { color: ink }]}>Was this for a shared bill?</Text>
              <Text style={[s.sub, { color: muted }]}>
                {first} has nothing open with you. Pick the bill this {inr(amount)} was their share of, and only your part counts as spending.
              </Text>
            </View>
          </View>

          <View style={{ paddingHorizontal: 20 }}>
            {bills.map((b, i) => {
              const on = b.id === picked;
              return (
                <Pressable
                  key={b.id}
                  onPress={() => setPicked(b.id)}
                  style={[s.row, i < bills.length - 1 && { borderBottomColor: line, borderBottomWidth: StyleSheet.hairlineWidth }]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <View style={[s.radio, { borderColor: on ? accent : isDark ? 'rgba(255,255,255,0.3)' : '#CBD5CF' }]}>
                    {on && <View style={[s.radioDot, { backgroundColor: accent }]} />}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[s.rowTitle, { color: ink }]} numberOfLines={1}>{b.merchant || 'Payment'}</Text>
                    <Text style={[s.rowSub, { color: muted }]} numberOfLines={1}>
                      {format(new Date(b.timestamp), 'd MMM')} · {getCategory(b.category || 'miscellaneous').label}
                    </Text>
                  </View>
                  <Text style={[s.rowAmt, { color: ink }]}>−{inr(b.amount)}</Text>
                </Pressable>
              );
            })}
            {bill ? (
              <View style={[s.note, { backgroundColor: isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8' }]}>
                <Feather name="users" size={13} color={accent} />
                <Text style={[s.noteText, { color: accent }]}>
                  {bill.merchant || 'This bill'} becomes: your share {inr(Math.abs(bill.amount) - amount)}, {first}’s {inr(amount)} paid back.
                </Text>
              </View>
            ) : null}
          </View>

          <View style={s.actions}>
            <Pressable onPress={onSkip} style={[s.ghost, { borderColor: line }]} accessibilityRole="button">
              <Text style={[s.ghostText, { color: ink }]}>Not a bill</Text>
            </Pressable>
            <Pressable
              onPress={() => bill && onPick(bill)}
              disabled={!bill}
              style={[s.primary, { backgroundColor: accent, opacity: bill ? 1 : 0.5 }]}
              accessibilityRole="button"
            >
              <Text style={[s.primaryText, { color: accentFg }]}>Use this bill</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 8, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center' },
  head: { flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12 },
  title: { fontSize: 17, fontWeight: '700' },
  sub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 12.5, marginTop: 1 },
  rowAmt: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  noteText: { flex: 1, fontSize: 12.5, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 14 },
  ghost: { flex: 1, height: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 15, fontWeight: '700' },
  primary: { flex: 1.4, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '700' },
});

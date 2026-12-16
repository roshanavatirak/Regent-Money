// Credit cards: what is owed on each card, its limit and when its bill is due.
// Opened from the Credit cards card on Money. Adding and changing cards uses CreditCardSheet.

import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Font from 'expo-font';
import { BankProfileType, useTheme } from '../../store';
import { BankIcon } from '../../components/BankIcon';
import { getBankCode } from '../../constants/bankBrand';
import { useCreditCardStore } from './creditCardService';
import { CreditCardSheet } from './CreditCardSheet';
import { cleanDueDay, dueInWords, limitUsedPercent, nextBill, nextDueDate, owedOn, totalLimit, totalOwed } from './creditCardLogic';

const CORAL_BG = '#FFE3D9';
const CORAL_INK = '#5E1D0B';
const CORAL_TEXT = '#8C2D12';
const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const dayMonth = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export function CreditCardsScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const cards = useCreditCardStore((s) => s.cards);
  const [sheet, setSheet] = useState<{ card: BankProfileType | null } | null>(null);

  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };
  const ink = colors.text;
  const muted = colors.textSecondary;
  const line = isDark ? colors.border : '#E1E9E4';
  const bg = isDark ? colors.background : '#F3F6F4';

  const sorted = useMemo(() => [...cards].sort((a, b) => owedOn(b) - owedOn(a)), [cards]);
  const owed = totalOwed(cards);
  const limit = totalLimit(cards);
  const used = limitUsedPercent(cards);
  const bill = nextBill(cards);

  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top }}>
      <View style={s.header}>
        <Pressable
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={[s.backBtn, { backgroundColor: colors.card, borderColor: line }]}
        >
          <Feather name="chevron-left" size={22} color={ink} />
        </Pressable>
        <Text style={[s.title, heading, { color: ink }]}>Credit cards</Text>
        <Pressable
          onPress={() => setSheet({ card: null })}
          accessibilityRole="button"
          accessibilityLabel="Add credit card"
          style={[s.addBtn, { backgroundColor: isDark ? LIME : FOREST }]}
        >
          <Feather name="plus" size={18} color={isDark ? FOREST : LIME} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }}>
        <View style={[s.hero, { backgroundColor: CORAL_BG }]}>
          <Text style={[s.heroLabel, { color: CORAL_TEXT }]}>YOU OWE ON CARDS</Text>
          <Text style={[s.heroAmount, heading, { color: CORAL_INK }]}>{inr(owed)}</Text>
          {used !== null ? (
            <>
              <View style={s.meter}>
                <View style={[s.meterFill, { width: `${Math.max(used, owed > 0 ? 2 : 0)}%` }]} />
              </View>
              <Text style={[s.heroMeta, { color: CORAL_TEXT }]}>
                {used}% of {inr(limit)} limit used · {inr(Math.max(0, limit - owed))} available
              </Text>
            </>
          ) : null}
          {bill ? (
            <View style={s.billRow}>
              <MaterialCommunityIcons name="calendar-alert" size={16} color={CORAL_TEXT} />
              <Text style={[s.billText, { color: CORAL_INK }]} numberOfLines={1}>
                {bill.card.bankName} bill {inr(bill.owed)} due {dueInWords(bill.days)}
              </Text>
            </View>
          ) : null}
        </View>

        {sorted.length === 0 ? (
          <View style={[s.empty, { backgroundColor: colors.card, borderColor: line }]}>
            <Text style={[s.emptyTitle, { color: ink }]}>No credit cards yet</Text>
            <Text style={[s.emptyText, { color: muted }]}>Add a card to see what you owe and when each bill is due.</Text>
            <Pressable onPress={() => setSheet({ card: null })} accessibilityRole="button" style={[s.emptyBtn, { backgroundColor: FOREST }]}>
              <Text style={[s.emptyBtnText, { color: LIME }]}>Add credit card</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[s.list, { backgroundColor: colors.card, borderColor: line }]}>
            {sorted.map((c, i) => {
              const day = cleanDueDay(c.billDueDay);
              const cardOwed = owedOn(c);
              const cardUsed = c.creditLimit ? Math.min(100, Math.round((cardOwed / Number(c.creditLimit)) * 100)) : null;
              const sub = [
                day ? `Due ${dayMonth(nextDueDate(day))}` : 'No due date',
                c.creditLimit ? `${cardUsed}% of ${inr(Number(c.creditLimit))}` : null,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <Pressable
                  key={c.id}
                  onPress={() => setSheet({ card: c })}
                  accessibilityRole="button"
                  accessibilityLabel={`${c.bankName} card, you owe ${inr(cardOwed)}. Edit`}
                  style={({ pressed }) => [s.row, i > 0 && { borderTopWidth: 1, borderTopColor: line }, pressed && { opacity: 0.7 }]}
                >
                  <BankIcon code={getBankCode(c.bankName)} name={c.bankName} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.rowTitle, { color: ink }]} numberOfLines={1}>
                      {c.bankName}
                      {c.accountNumberSuffix ? ` ••${c.accountNumberSuffix}` : ''}
                    </Text>
                    <Text style={[s.rowSub, { color: muted }]} numberOfLines={1}>{sub}</Text>
                  </View>
                  <Text style={[s.rowAmount, { color: ink }]}>{inr(cardOwed)}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      <CreditCardSheet visible={!!sheet} card={sheet?.card ?? null} onClose={() => setSheet(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  backBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 24, letterSpacing: -0.5 },
  addBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  hero: { borderRadius: 26, padding: 18, marginTop: 8 },
  heroLabel: { fontSize: 12.5, fontWeight: '800', letterSpacing: 0.6 },
  heroAmount: { fontSize: 34, letterSpacing: -0.8, marginTop: 4 },
  meter: { height: 10, borderRadius: 5, backgroundColor: 'rgba(140,45,18,0.14)', marginTop: 14, overflow: 'hidden' },
  meterFill: { height: 10, borderRadius: 5, backgroundColor: CORAL_TEXT },
  heroMeta: { fontSize: 12.5, fontWeight: '600', marginTop: 8 },
  billRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(140,45,18,0.14)' },
  billText: { flex: 1, fontSize: 13.5, fontWeight: '700' },
  list: { borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, marginTop: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10 },
  rowTitle: { fontSize: 15, fontWeight: '700' },
  rowSub: { fontSize: 12.5, fontWeight: '500', marginTop: 2 },
  rowAmount: { fontSize: 15, fontWeight: '800' },
  empty: { borderRadius: 20, borderWidth: 1, padding: 20, marginTop: 16, alignItems: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptyText: { fontSize: 13, fontWeight: '500', textAlign: 'center', marginTop: 6 },
  emptyBtn: { height: 48, borderRadius: 24, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  emptyBtnText: { fontSize: 15, fontWeight: '800' },
});

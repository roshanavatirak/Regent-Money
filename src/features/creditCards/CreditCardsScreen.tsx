// Credit cards: what is owed on each card, its limit and when its bill is due.
// Opened from the Credit cards card on Money. Each card is drawn like the real card (CreditCardFace);
// tapping one opens its transactions in the same sheet as a bank account (BankDetailsModal), whose
// options edit or remove it. Adding a card uses CreditCardSheet.

import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Font from 'expo-font';
import { BankProfileType, useTheme } from '../../store';
import { useCreditCardStore } from './creditCardService';
import { CreditCardSheet } from './CreditCardSheet';
import { CreditCardFace } from './CreditCardFace';
import { BankDetailsModal } from '../../navigation/BankDetailsModal';
import { cardMatches, owedOn, totalLimit, totalOwed } from './creditCardLogic';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

export function CreditCardsScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const cards = useCreditCardStore((s) => s.cards);
  const [sheet, setSheet] = useState<{ card: BankProfileType | null } | null>(null);
  /** The card whose transactions are open, as in Banks. */
  const [openId, setOpenId] = useState<string | null>(null);
  const openCard = openId ? cards.find((c) => c.id === openId) ?? null : null;
  /** The search field is open; `query` filters the cards. */
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');

  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };
  const ink = colors.text;
  const muted = colors.textSecondary;
  const line = isDark ? colors.border : '#E1E9E4';
  const bg = isDark ? colors.background : '#F3F6F4';

  const sorted = useMemo(() => [...cards].sort((a, b) => owedOn(b) - owedOn(a)), [cards]);
  const shown = useMemo(() => sorted.filter((c) => cardMatches(c, query)), [sorted, query]);
  const owed = totalOwed(cards);
  const limit = totalLimit(cards);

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
        {cards.length > 0 ? (
          <Pressable
            onPress={() => {
              if (searching) setQuery('');
              setSearching(!searching);
            }}
            accessibilityRole="button"
            accessibilityLabel={searching ? 'Close search' : 'Search cards'}
            style={({ pressed }) => [s.backBtn, { backgroundColor: colors.card, borderColor: line }, pressed && { transform: [{ scale: 0.94 }] }]}
          >
            <Feather name={searching ? 'x' : 'search'} size={18} color={ink} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => setSheet({ card: null })}
          accessibilityRole="button"
          accessibilityLabel="Add credit card"
          style={[s.addBtn, { backgroundColor: isDark ? LIME : FOREST }]}
        >
          <Feather name="plus" size={18} color={isDark ? FOREST : LIME} />
        </Pressable>
      </View>

      {searching ? (
        <View style={[s.search, { backgroundColor: colors.card, borderColor: line }]}>
          <Feather name="search" size={17} color={muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Card name, bank or last 4"
            placeholderTextColor={muted}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search cards"
            style={[s.searchInput, { color: ink }]}
          />
        </View>
      ) : null}

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }}>
        {sorted.length > 0 ? (
          <View style={s.totalRow}>
            <View style={{ flexShrink: 1 }}>
              <Text style={[s.totalLabel, { color: ink }]}>
                You owe <Text style={[s.totalCount, { color: muted }]}>({sorted.length} {sorted.length === 1 ? 'card' : 'cards'})</Text>
              </Text>
              <Text style={[s.totalAmount, heading, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit>
                {inr(owed)}
              </Text>
            </View>
            {limit > 0 ? (
              <View style={s.available}>
                <Text style={[s.availableLabel, { color: muted }]}>Available</Text>
                <Text style={[s.availableValue, { color: ink }]}>{inr(Math.max(0, limit - owed))}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {sorted.length === 0 ? (
          <View style={[s.empty, { backgroundColor: colors.card, borderColor: line }]}>
            <Text style={[s.emptyTitle, { color: ink }]}>No credit cards yet</Text>
            <Text style={[s.emptyText, { color: muted }]}>Add a card to see what you owe and when each bill is due.</Text>
            <Pressable onPress={() => setSheet({ card: null })} accessibilityRole="button" style={[s.emptyBtn, { backgroundColor: FOREST }]}>
              <Text style={[s.emptyBtnText, { color: LIME }]}>Add credit card</Text>
            </Pressable>
          </View>
        ) : (
          <View style={s.cards}>
            {shown.length === 0 ? (
              <Text style={[s.noMatch, { color: muted }]}>No card matches “{query.trim()}”</Text>
            ) : null}
            {shown.map((c, i) => (
              <Animated.View key={c.id} entering={FadeInDown.delay(80 + i * 80).duration(420)}>
                <CreditCardFace card={c} display={display} onPress={() => setOpenId(c.id)} />
              </Animated.View>
            ))}
            {query.trim() ? null : (
            <Pressable
              onPress={() => setSheet({ card: null })}
              accessibilityRole="button"
              style={({ pressed }) => [
                s.addCard,
                { borderColor: isDark ? '#2B4A3B' : '#9DB2A7' },
                pressed && { backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(11,61,44,0.04)' },
              ]}
            >
              <Feather name="plus" size={16} color={ink} />
              <Text style={[s.addCardText, { color: ink }]}>Add another card</Text>
            </Pressable>
            )}
          </View>
        )}
      </ScrollView>

      <CreditCardSheet visible={!!sheet} card={sheet?.card ?? null} onClose={() => setSheet(null)} />
      <BankDetailsModal visible={!!openCard} bank={openCard} onClose={() => setOpenId(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  backBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 24, letterSpacing: -0.5 },
  addBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  totalRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, paddingHorizontal: 4, paddingTop: 6 },
  totalLabel: { fontSize: 14, fontWeight: '600' },
  totalCount: { fontSize: 13, fontWeight: '500' },
  totalAmount: { fontSize: 40, letterSpacing: -1.4, marginTop: 4, fontVariant: ['tabular-nums'] },
  available: { alignItems: 'flex-end', paddingBottom: 8 },
  availableLabel: { fontSize: 12, fontWeight: '600' },
  availableValue: { fontSize: 16, fontWeight: '800', marginTop: 1 },
  cards: { gap: 16, marginTop: 20 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: 24, borderWidth: 1, paddingHorizontal: 14, marginHorizontal: 16, marginBottom: 6 },
  searchInput: { flex: 1, fontSize: 15, fontWeight: '600', paddingVertical: 0 },
  noMatch: { fontSize: 14, fontWeight: '600', textAlign: 'center', paddingVertical: 24 },
  addCard: { height: 56, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addCardText: { fontSize: 15, fontWeight: '600' },
  empty: { borderRadius: 20, borderWidth: 1, padding: 20, marginTop: 16, alignItems: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptyText: { fontSize: 13, fontWeight: '500', textAlign: 'center', marginTop: 6 },
  emptyBtn: { height: 48, borderRadius: 24, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  emptyBtnText: { fontSize: 15, fontWeight: '800' },
});

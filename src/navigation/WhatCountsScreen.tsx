// src/navigation/WhatCountsScreen.tsx
//
// Settings › What counts: which tags go into Money in / Money out and budgets. Only tags people
// genuinely disagree about can be switched off (Investments, EMI & loans, Cashback, Interest and
// their own tags); the rest are listed as never counted, with why. The user's own tags sit under
// Money out or Money in by the payments they're on, so each row says where it counts; a row
// switched off says "Not counted". The rule is isExcludedFromBudget.

import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { ToggleSquash } from '../components/ToggleSquash';
import { useBudgetStore, useIncomeStore, useTransactionStore } from '../store';
import { useMoneyCycleStore } from '../store/moneyCycleStore';
import { tagLearningService } from '../services/tagLearningService';
import {
  NEVER_COUNTED,
  SWITCHABLE_MONEY_IN,
  SWITCHABLE_MONEY_OUT,
  ownTags,
  paymentCount,
  placeOwnTags,
  type PlacedTag,
  type WhatCountsItem,
} from '../constants/whatCounts';
import { Row, Section, ff, useSettingsTheme, type Tone } from './SettingsScreen';

type FeatherName = keyof typeof Feather.glyphMap;

const ICONS: Record<string, FeatherName> = {
  investment: 'trending-up',
  emi_loans: 'calendar',
  cashback: 'gift',
  interest: 'percent',
  self_transfer: 'repeat',
  card_bill: 'credit-card',
  cash_withdrawals: 'dollar-sign',
  peer: 'users',
  refund: 'rotate-ccw',
};

export const WhatCountsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { p, font } = useSettingsTheme();
  const notCounted = useMoneyCycleStore((s) => s.notCountedTags);
  const setTagCounted = useMoneyCycleStore((s) => s.setTagCounted);
  const budgetCategories = useBudgetStore((s) => s.customCategories);

  const [customNames, setCustomNames] = useState<string[]>(() => tagLearningService.getCustomTags());
  useEffect(() => tagLearningService.onCustomTagsChanged(() => setCustomNames(tagLearningService.getCustomTags())), []);
  const transactions = useTransactionStore((s) => s.transactions);
  const incomeRecords = useIncomeStore((s) => s.incomeRecords);
  const yours = useMemo(
    () => {
      // The transaction list can hold a few credits too; income records are all credits
      const txs: any[] = transactions || [];
      const debits = txs.filter((t) => t?.type !== 'credit');
      const credits = [...(incomeRecords || []), ...txs.filter((t) => t?.type === 'credit')];
      return placeOwnTags(ownTags(customNames, budgetCategories || []), debits, credits);
    },
    [customNames, budgetCategories, transactions, incomeRecords],
  );

  const off = useMemo(() => new Set(notCounted), [notCounted]);

  /** Built-in tags first, then the user's own (with how many payments they're on). */
  const toggleRows = (builtIn: WhatCountsItem[], own: PlacedTag[], tone: Tone) => {
    const items: (WhatCountsItem & { own?: PlacedTag })[] = [...builtIn, ...own.map((t) => ({ ...t, own: t }))];
    return items.map((item, i) => {
      const on = !off.has(item.id);
      const used = item.own ? item.own.outCount + item.own.inCount : 0;
      const subtitle = !on
        ? 'Not counted'
        : item.own
          ? used > 0
            ? `Your tag · ${paymentCount(used)}`
            : 'Your tag · not on any payment yet'
          : item.subtitle;
      return (
        <Row
          key={item.id}
          icon={item.own ? 'tag' : (ICONS[item.id] ?? 'tag')}
          tone={on ? tone : 'neutral'}
          title={item.title}
          subtitle={subtitle}
          right={<ToggleSquash value={on} onValueChange={(next) => setTagCounted(item.id, next)} accessibilityLabel={item.title} />}
          isLast={i === items.length - 1}
        />
      );
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: p.page }]}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [
            styles.backBtn,
            { backgroundColor: p.card, borderColor: p.border, opacity: pressed ? 0.7 : 1 },
          ]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Feather name="arrow-left" size={18} color={p.backIcon} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: p.ink }, ff(font.display, '800')]}>What counts</Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 28 }]}
      >
        <Text style={[styles.intro, { color: p.muted }, ff(font.body, '500')]}>
          Switch a tag off and it’s left out of Money in, Money out and budgets.
        </Text>

        <Section title="Money out">{toggleRows(SWITCHABLE_MONEY_OUT, yours.out, 'blue')}</Section>
        <Section title="Money in">{toggleRows(SWITCHABLE_MONEY_IN, yours.in, 'mint')}</Section>
        {yours.unused.length > 0 ? <Section title="Not used yet">{toggleRows([], yours.unused, 'lilac')}</Section> : null}

        <Section title="Never counted">
          {NEVER_COUNTED.map((item, i) => (
            <Row
              key={item.id}
              icon={ICONS[item.id] ?? 'lock'}
              tone="neutral"
              title={item.title}
              subtitle={item.subtitle}
              right={<Feather name="lock" size={16} color={p.muted} accessibilityLabel="Can’t change" />}
              isLast={i === NEVER_COUNTED.length - 1}
            />
          ))}
        </Section>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 28, letterSpacing: -0.5 },
  scrollContent: { paddingHorizontal: 20, paddingTop: 4 },
  intro: { fontSize: 13.5, lineHeight: 19, marginTop: 6, marginHorizontal: 4 },
});

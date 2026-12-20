// Money tab: every place the user keeps money, as a wallet stack of cards (design "1 · Wallet
// stack", canvas "Money tab – 3 concepts"). Banks and Cash are always there; optional places
// (the EPFO account and credit cards) appear once added through "+". Each card opens that place's own
// screen: Banks opens the Banks screen unchanged.

import React, { useCallback, useMemo, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Font from 'expo-font';
import { useBankStore, useTheme } from '../../store';
import { RupeeRefreshScrollView } from '../../components/RupeeRefreshScrollView';
import { BankIcon } from '../../components/BankIcon';
import { ChangingWord } from '../../components/ChangingWord';
import { getBankCode } from '../../constants/bankBrand';
import { bankAccountsOnly, getCashProfile } from '../../services/cashService';
import { useSyncDb } from '../../services/useSyncDb';
import { PfLogo } from '../pf/PfLogo';
import { pfService, usePfStore } from '../pf/pfService';
import { inr as pfInr } from '../pf/pfLogic';
import { useCreditCardStore } from '../creditCards/creditCardService';
import { CreditCardSheet } from '../creditCards/CreditCardSheet';
import { cardLabel, dueInWords, limitUsedPercent, nextBill, totalOwed } from '../creditCards/creditCardLogic';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const MIST = '#B5CEC1';
/** Credit cards: money owed, so a warm card set apart from the places money is kept. */
const CORAL_BG = '#FFE3D9';
const CORAL_INK = '#5E1D0B';
const CORAL_TEXT = '#8C2D12';

/** What "+ Add ..." names in turn, one for each place not added yet. */
const ADD_WORDS = { pf: 'EPFO account', card: 'credit card' } as const;

/** Height of a card, and how much of it shows when another card sits on top. */
const CARD_H = 150;
const PEEK = 108;

const money = (n: number) => {
  const v = Number(n) || 0;
  const whole = Math.floor(Math.abs(v)).toLocaleString('en-IN');
  const paise = (Math.abs(v) % 1).toFixed(2).slice(1);
  return { whole: `${v < 0 ? '−' : ''}₹${whole}`, paise: paise === '.00' ? '' : paise };
};
const pct = (part: number, total: number) => (total > 0 ? `${Math.round((Math.max(0, part) / total) * 100)}%` : '0%');

export function MoneyScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const navigation = useNavigation<any>();
  const { sync } = useSyncDb();

  const profiles = useBankStore((s) => s.bankProfiles);
  const pfProfile = usePfStore((s) => s.profile);
  const pfAccount = usePfStore((s) => s.account);
  const creditCards = useCreditCardStore((s) => s.cards);

  const [refreshing, setRefreshing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [cardSheet, setCardSheet] = useState(false);

  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };
  const ink = colors.text;
  const muted = colors.textSecondary;
  const pageBg = isDark ? colors.background : '#F3F6F4';
  const line = isDark ? colors.border : '#E1E9E4';

  const banks = useMemo(
    () => [...bankAccountsOnly(profiles)].sort((a, b) => (Number(b.currentBalance) || 0) - (Number(a.currentBalance) || 0)),
    [profiles],
  );
  const cash = getCashProfile(profiles);
  const bankTotal = banks.reduce((s, b) => s + (Number(b.currentBalance) || 0), 0);
  const cashTotal = Number(cash?.currentBalance) || 0;
  const pfTotal = pfProfile ? Number(pfProfile.currentBalance) || 0 : 0;
  const total = bankTotal + cashTotal + pfTotal;
  const positive = Math.max(0, bankTotal) + Math.max(0, cashTotal) + Math.max(0, pfTotal);
  // Card dues are shown next to the total, not taken out of it: "All your money" stays what you hold
  const owed = totalOwed(creditCards);
  const limitUsed = limitUsedPercent(creditCards);
  const bill = nextBill(creditCards);

  // "+" offers the places not added yet: EPFO (one account) and the first credit card. More
  // cards are added on the Credit cards screen, like banks. One choice left: "+" goes straight to it.
  const addPf = () => navigation.navigate('PfAccount');
  const addCard = () => setCardSheet(true);
  const addChoices = [!pfProfile ? 'pf' : null, creditCards.length === 0 ? 'card' : null].filter(Boolean) as ('pf' | 'card')[];
  const onAdd = () => {
    if (addChoices.length > 1) setAddOpen(true);
    else if (addChoices[0] === 'pf') addPf();
    else if (addChoices[0] === 'card') addCard();
  };
  const addLabel = addChoices.length > 1 ? 'Add new' : addChoices[0] === 'pf' ? 'Add EPFO account' : 'Add credit card';

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([sync().catch(() => {}), pfProfile ? pfService.refresh().catch(() => {}) : Promise.resolve()]);
    } finally {
      setRefreshing(false);
    }
  }, [sync, pfProfile]);

  // Floating tab bar
  const tabOffset = Platform.OS === 'web' ? 18 : Math.max(insets.bottom + (Platform.OS === 'ios' ? 4 : 8), 16);
  const bottomSpace = tabOffset + (width < 380 ? 58 : 64) + 24;

  type Card = { key: string; node: React.ReactNode };
  const cards: Card[] = [];
  const all = money(total);

  const amountRow = (value: number, right: React.ReactNode, color: string, paiseColor: string) => {
    const m = money(value);
    return (
      <View style={styles.amountRow}>
        <Text style={[styles.cardAmount, heading, { color }]} numberOfLines={1}>
          {m.whole}
          {m.paise ? <Text style={[styles.cardPaise, { color: paiseColor }]}>{m.paise}</Text> : null}
        </Text>
        {right}
      </View>
    );
  };

  cards.push({
    key: 'banks',
    node: (
      <Pressable
        onPress={() => navigation.navigate('Banks')}
        style={({ pressed }) => [styles.card, { backgroundColor: FOREST }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Banks, ${money(bankTotal).whole}, open`}
      >
        <View style={styles.ring} />
        <View style={styles.headRow}>
          <Text style={[styles.tag, { color: LIME }]}>BANKS</Text>
          <Text style={[styles.meta, { color: MIST }]}>
            {banks.length} {banks.length === 1 ? 'account' : 'accounts'} · {pct(bankTotal, positive)}
          </Text>
        </View>
        {amountRow(
          bankTotal,
          <View style={styles.logos}>
            {banks.slice(0, 5).map((b, i) => (
              <View key={b.id} style={[styles.logo, { marginLeft: i === 0 ? 0 : -8 }]}>
                <BankIcon code={getBankCode(b.bankName)} name={b.bankName} size={26} />
              </View>
            ))}
          </View>,
          '#FFFFFF',
          MIST,
        )}
      </Pressable>
    ),
  });

  cards.push({
    key: 'cash',
    node: (
      <Pressable
        onPress={() => navigation.navigate('CashWallet')}
        style={({ pressed }) => [styles.card, { backgroundColor: LIME }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Cash, ${money(cashTotal).whole}, open`}
      >
        <View style={styles.headRow}>
          <Text style={[styles.tag, { color: FOREST }]}>CASH</Text>
          <Text style={[styles.meta, { color: '#2C5A3F' }]}>{cash ? `In hand · ${pct(cashTotal, positive)}` : 'Set up'}</Text>
        </View>
        {amountRow(cashTotal, <MaterialCommunityIcons name="cash" size={30} color={FOREST} />, FOREST, '#2C5A3F')}
      </Pressable>
    ),
  });

  if (pfProfile) {
    cards.push({
      key: 'epfo',
      node: (
        <Pressable
          onPress={() => navigation.navigate('PfAccount')}
          style={({ pressed }) => [styles.card, { backgroundColor: isDark ? colors.card : '#FFFFFF', borderWidth: 1, borderColor: line }, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`EPFO account, ${money(pfTotal).whole}, open`}
        >
          <View style={styles.headRow}>
            <Text style={[styles.tag, { color: isDark ? LIME : FOREST }]}>EPFO</Text>
            <Text style={[styles.meta, { color: muted }]}>Savings · {pct(pfTotal, positive)}</Text>
          </View>
          {amountRow(pfTotal, <PfLogo size={32} />, ink, muted)}
          {pfAccount?.totals?.pension ? (
            <View style={styles.footRow}>
              <Text style={[styles.meta, { color: muted }]}>Pension {pfInr(pfAccount.totals.pension)} · at 58</Text>
              <Feather name="chevron-right" size={18} color={muted} />
            </View>
          ) : null}
        </Pressable>
      ),
    });
  }

  if (creditCards.length > 0) {
    const n = creditCards.length;
    const dueBit = bill ? `Due ${bill.date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : null;
    const m = money(owed);
    cards.push({
      key: 'credit',
      node: (
        <Pressable
          onPress={() => navigation.navigate('CreditCards')}
          style={({ pressed }) => [styles.card, { backgroundColor: CORAL_BG }, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Credit cards, you owe ${m.whole}, open`}
        >
          <View style={styles.headRow}>
            <Text style={[styles.tag, { color: CORAL_TEXT }]}>CREDIT CARDS</Text>
            <Text style={[styles.meta, { color: CORAL_TEXT, fontWeight: '600' }]}>
              {n} {n === 1 ? 'card' : 'cards'}
              {dueBit ? ` · ${dueBit}` : ''}
            </Text>
          </View>
          <View style={[styles.amountRow, { marginTop: 14 }]}>
            <View style={{ flexShrink: 1 }}>
              <Text style={[styles.cardAmount, heading, { color: CORAL_INK }]} numberOfLines={1}>
                {m.whole}
                {m.paise ? <Text style={[styles.cardPaise, { color: CORAL_TEXT }]}>{m.paise}</Text> : null}
              </Text>
              <Text style={[styles.meta, { color: CORAL_TEXT, fontWeight: '600', marginTop: 2 }]} numberOfLines={1}>
                {owed > 0 ? 'to pay' : 'nothing to pay'}
                {limitUsed !== null ? ` · ${limitUsed}% of limit used` : ''}
              </Text>
            </View>
            <View style={styles.logos}>
              {creditCards.slice(0, 5).map((c, i) => (
                <View key={c.id} style={[styles.logo, { borderColor: CORAL_BG, marginLeft: i === 0 ? 0 : -8 }]}>
                  <BankIcon code={getBankCode(c.bankName)} name={c.bankName} size={26} />
                </View>
              ))}
            </View>
          </View>
        </Pressable>
      ),
    });
  }

  const stackHeight = (cards.length - 1) * PEEK + CARD_H;

  return (
    <View style={{ flex: 1, backgroundColor: pageBg }}>
      <RupeeRefreshScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: Math.max(insets.top, 16) + 8, paddingBottom: bottomSpace }}
        showsVerticalScrollIndicator={false}
        refreshing={refreshing}
        onRefresh={onRefresh}
        indicatorTop={insets.top}
      >
        <View style={styles.titleRow}>
          <Text style={[styles.pageTitle, { color: ink }, heading]}>Money</Text>
          {addChoices.length > 0 ? (
            <Pressable
              onPress={onAdd}
              style={({ pressed }) => [styles.plus, { backgroundColor: isDark ? LIME : FOREST }, pressed && { transform: [{ scale: 0.94 }] }]}
              accessibilityRole="button"
              accessibilityLabel={addLabel}
            >
              <Feather name="plus" size={18} color={isDark ? FOREST : LIME} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.totalWrap}>
          <Text style={[styles.totalLabel, { color: muted }]}>All your money</Text>
          <Text style={[styles.total, heading, { color: ink }]}>
            {all.whole}
            {all.paise ? <Text style={[styles.totalPaise, { color: muted }]}>{all.paise}</Text> : null}
          </Text>
          {owed > 0 ? (
            <View style={styles.duesRow}>
              <View style={[styles.duesDot, { backgroundColor: isDark ? '#FF9F87' : '#E0603F' }]} />
              <Text style={[styles.duesText, { color: muted }]} numberOfLines={1}>
                {money(owed).whole} on cards · {money(total - owed).whole} after dues
              </Text>
            </View>
          ) : null}
        </View>

        <View style={[styles.stack, { height: stackHeight }]}>
          {cards.map((c, i) => (
            <View
              key={c.key}
              style={[styles.slot, { top: i * PEEK, zIndex: i + 1, elevation: i + 1 }, i > 0 && styles.slotShadow]}
            >
              {c.node}
            </View>
          ))}
        </View>

        {bill ? (
          <Pressable
            onPress={() => navigation.navigate('CreditCards')}
            style={({ pressed }) => [styles.billRow, { backgroundColor: colors.card, borderColor: line }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={`${cardLabel(bill.card)} bill ${money(bill.owed).whole} due ${dueInWords(bill.days)}. Open credit cards`}
          >
            <View style={[styles.billIcon, { backgroundColor: CORAL_BG }]}>
              <MaterialCommunityIcons name="calendar-alert" size={18} color={CORAL_TEXT} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.billTitle, { color: ink }]} numberOfLines={1}>
                {cardLabel(bill.card)} bill due {dueInWords(bill.days)}
              </Text>
              <Text style={[styles.meta, { color: muted, marginTop: 1 }]} numberOfLines={1}>
                {money(bill.owed).whole} · {bill.date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={muted} />
          </Pressable>
        ) : null}

        {addChoices.length > 0 ? (
          <Pressable
            onPress={onAdd}
            style={({ pressed }) => [styles.addCard, { borderColor: isDark ? '#2B4A3B' : '#B9C8BF' }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={addLabel}
          >
            <Feather name="plus" size={16} color={ink} />
            {addChoices.length > 1 ? (
              <View style={styles.addWords}>
                <Text style={[styles.addText, { color: ink }]}>Add</Text>
                <ChangingWord
                  words={addChoices.map((c) => ADD_WORDS[c])}
                  still="new"
                  paused={addOpen}
                  style={[styles.addText, { color: ink }]}
                />
              </View>
            ) : (
              <Text style={[styles.addText, { color: ink }]}>{addLabel}</Text>
            )}
          </Pressable>
        ) : null}
      </RupeeRefreshScrollView>

      {/* + with more than one place left to add. Each shows only until it is added. */}
      <Modal visible={addOpen} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setAddOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setAddOpen(false)} accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={[styles.grabber, { backgroundColor: line }]} />
          <Text style={[styles.sheetTitle, heading, { color: ink }]}>Add new</Text>
          {addChoices.includes('pf') ? (
            <Pressable
              onPress={() => {
                setAddOpen(false);
                addPf();
              }}
              style={[styles.option, { borderBottomColor: addChoices.includes('card') ? line : 'transparent' }]}
              accessibilityRole="button"
            >
              <PfLogo size={44} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.optionTitle, { color: ink }]}>EPFO account</Text>
                <Text style={[styles.meta, { color: muted }]}>Your PF savings and pension</Text>
              </View>
              <Feather name="chevron-right" size={20} color={muted} />
            </Pressable>
          ) : null}
          {addChoices.includes('card') ? (
            <Pressable
              onPress={() => {
                setAddOpen(false);
                addCard();
              }}
              style={[styles.option, { borderBottomColor: 'transparent' }]}
              accessibilityRole="button"
            >
              <View style={[styles.optionIcon, { backgroundColor: isDark ? 'rgba(255,159,135,0.16)' : CORAL_BG }]}>
                <MaterialCommunityIcons name="credit-card-outline" size={22} color={isDark ? '#FF9F87' : CORAL_TEXT} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.optionTitle, { color: ink }]}>Credit card</Text>
                <Text style={[styles.meta, { color: muted }]}>Bills, limits and due dates</Text>
              </View>
              <Feather name="chevron-right" size={20} color={muted} />
            </Pressable>
          ) : null}
        </View>
      </Modal>

      <CreditCardSheet visible={cardSheet} onClose={() => setCardSheet(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 6 },
  pageTitle: { fontSize: 24, letterSpacing: -0.5 },
  plus: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  totalWrap: { paddingHorizontal: 16, marginTop: 10 },
  totalLabel: { fontSize: 13, fontWeight: '600' },
  total: { fontSize: 34, letterSpacing: -0.8, marginTop: 2 },
  totalPaise: { fontSize: 19 },
  stack: { marginHorizontal: 16, marginTop: 18 },
  slot: { position: 'absolute', left: 0, right: 0, height: CARD_H, borderRadius: 26 },
  slotShadow: { shadowColor: FOREST, shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: -4 } },
  card: { height: CARD_H, borderRadius: 26, paddingHorizontal: 18, paddingVertical: 16, overflow: 'hidden' },
  pressed: { transform: [{ scale: 0.985 }] },
  ring: { position: 'absolute', right: -40, top: -60, width: 170, height: 170, borderRadius: 85, borderWidth: 1, borderColor: 'rgba(184,243,107,0.18)' },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tag: { fontSize: 13, fontWeight: '800', letterSpacing: 0.6 },
  meta: { fontSize: 12, fontWeight: '500' },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  cardAmount: { fontSize: 26, letterSpacing: -0.5, flexShrink: 1 },
  cardPaise: { fontSize: 15 },
  logos: { flexDirection: 'row' },
  logo: { borderRadius: 15, borderWidth: 2, borderColor: FOREST, backgroundColor: '#FFFFFF' },
  footRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18 },
  addCard: {
    marginHorizontal: 16,
    marginTop: 16,
    height: 56,
    borderRadius: 20,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addWords: { flexDirection: 'row', gap: 4 },
  addText: { fontSize: 14, fontWeight: '700' },
  duesRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  duesDot: { width: 7, height: 7, borderRadius: 4 },
  duesText: { fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
  billRow: { marginHorizontal: 16, marginTop: 16, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  billIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  billTitle: { fontSize: 14, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(8,24,17,0.45)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 16 },
  sheetTitle: { fontSize: 22, letterSpacing: -0.3, marginBottom: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 72, borderBottomWidth: 1 },
  optionIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  optionTitle: { fontSize: 16, fontWeight: '700' },
});

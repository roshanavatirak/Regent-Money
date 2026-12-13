// Money tab: every place the user keeps money, as a wallet stack of cards (design "1 · Wallet
// stack", canvas "Money tab – 3 concepts"). Banks and Cash are always there; optional places
// (the EPFO account today) appear once added through "+". Each card opens that place's own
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
import { AddBankModal } from '../../navigation/AddBankModal';
import { getBankCode } from '../../constants/bankBrand';
import { bankAccountsOnly, getCashProfile } from '../../services/cashService';
import { useSyncDb } from '../../services/useSyncDb';
import { PfLogo } from '../pf/PfLogo';
import { pfService, usePfStore } from '../pf/pfService';
import { inr as pfInr } from '../pf/pfLogic';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const MIST = '#B5CEC1';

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

  const [addOpen, setAddOpen] = useState(false);
  const [addBankOpen, setAddBankOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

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
          <Pressable
            onPress={() => setAddOpen(true)}
            style={({ pressed }) => [styles.plus, { backgroundColor: isDark ? LIME : FOREST }, pressed && { transform: [{ scale: 0.94 }] }]}
            accessibilityRole="button"
            accessibilityLabel="Add to Money"
          >
            <Feather name="plus" size={18} color={isDark ? FOREST : LIME} />
          </Pressable>
        </View>

        <View style={styles.totalWrap}>
          <Text style={[styles.totalLabel, { color: muted }]}>All your money</Text>
          <Text style={[styles.total, heading, { color: ink }]}>
            {all.whole}
            {all.paise ? <Text style={[styles.totalPaise, { color: muted }]}>{all.paise}</Text> : null}
          </Text>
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

        <Pressable
          onPress={() => setAddOpen(true)}
          style={({ pressed }) => [styles.addCard, { borderColor: isDark ? '#2B4A3B' : '#B9C8BF' }, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
        >
          <Feather name="plus" size={16} color={ink} />
          <Text style={[styles.addText, { color: ink }]}>Add to Money</Text>
        </Pressable>
      </RupeeRefreshScrollView>

      {/* + : places to add. Optional ones only show until they are added. */}
      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setAddOpen(false)} accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={[styles.grabber, { backgroundColor: line }]} />
          <Text style={[styles.sheetTitle, heading, { color: ink }]}>Add to Money</Text>
          {!pfProfile ? (
            <Pressable
              onPress={() => {
                setAddOpen(false);
                navigation.navigate('PfAccount');
              }}
              style={[styles.option, { borderBottomColor: line }]}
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
          <Pressable
            onPress={() => {
              setAddOpen(false);
              setAddBankOpen(true);
            }}
            style={[styles.option, { borderBottomColor: 'transparent' }]}
            accessibilityRole="button"
          >
            <View style={[styles.optionIcon, { backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }]}>
              <MaterialCommunityIcons name="bank-outline" size={22} color={isDark ? LIME : FOREST} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.optionTitle, { color: ink }]}>Bank account</Text>
              <Text style={[styles.meta, { color: muted }]}>Savings or current</Text>
            </View>
            <Feather name="chevron-right" size={20} color={muted} />
          </Pressable>
        </View>
      </Modal>

      <AddBankModal visible={addBankOpen} onClose={() => setAddBankOpen(false)} onSuccess={() => setAddBankOpen(false)} />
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
  addText: { fontSize: 14, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(8,24,17,0.45)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 16 },
  sheetTitle: { fontSize: 22, letterSpacing: -0.3, marginBottom: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 72, borderBottomWidth: 1 },
  optionIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  optionTitle: { fontSize: 16, fontWeight: '700' },
});

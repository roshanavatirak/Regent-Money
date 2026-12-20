// Scan & pay, step 2: how much, the tag, and (optional) the account it is paid from. "Pay" opens
// the Pay with sheet, which picks the UPI app.

import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useTheme, type BankProfileType } from '../../store';
import { CategoryIcon } from '../../components/CategoryIcon';
import { TagPaymentModal } from '../../components/TagPaymentModal';
import { PaymentAppIcon } from '../../components/PaymentAppIcon';
import { getCategory } from '../../constants/categories';
import { cleanAmount, initials, type UpiPayee } from './upiQr';
import { useScanPayPrefs, type UpiApp } from './scanPayService';
import { FOREST, INK, LIME, LINE, MUTED, PAGE, PayeeBadge, accountDot, accountLabel, face, fonts, inr } from './scanPayUi';

const QUICK_TAGS = ['groceries', 'food', 'shopping', 'transport'];
const QUICK_ADD = [100, 500, 1000, 2000];
/** Account chips shown before "⋯". */
const CHIPS = 2;

export interface PayChoice {
  amount: number;
  category: string | null;
  note: string;
  bankId: string | null;
  app: UpiApp;
}

export function AmountStep({
  payee,
  accounts,
  apps,
  initial,
  onBack,
  onPay,
}: {
  payee: UpiPayee;
  accounts: BankProfileType[];
  apps: UpiApp[];
  initial?: Partial<PayChoice>;
  onBack: () => void;
  onPay: (c: PayChoice) => void;
}) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const f = fonts();
  const fixed = payee.fixedAmount;
  const [text, setText] = useState(fixed != null ? String(fixed) : initial?.amount ? String(initial.amount) : '');
  const [category, setCategory] = useState<string | null>(initial?.category ?? null);
  const [note, setNote] = useState(initial?.note ?? '');
  const [bankId, setBankId] = useState<string | null>(initial?.bankId ?? null);
  const [tagSheet, setTagSheet] = useState(false);
  const [accountSheet, setAccountSheet] = useState(false);
  const [payWith, setPayWith] = useState(false);

  const amount = cleanAmount(text);
  const bg = isDark ? colors.background : PAGE;
  const ink = isDark ? colors.text : INK;
  const muted = isDark ? colors.textSecondary : MUTED;
  const line = isDark ? colors.border : LINE;
  const surface = isDark ? colors.card : '#FFFFFF';
  const hero = isDark ? '#2A1D18' : '#FFEFEA';

  const tags = useMemo(() => (category && !QUICK_TAGS.includes(getCategory(category).id) ? [category, ...QUICK_TAGS] : QUICK_TAGS), [category]);
  const chips = useMemo(() => {
    const first = accounts.slice(0, CHIPS);
    const picked = accounts.find((a) => a.id === bankId);
    return picked && !first.includes(picked) ? [picked, ...first.slice(0, CHIPS - 1)] : first;
  }, [accounts, bankId]);

  const addQuick = (n: number) => setText(String(Math.round(((amount ?? 0) + n) * 100) / 100));
  const onChange = (t: string) => {
    const clean = t.replace(/[^0-9.]/g, '');
    const [whole, ...rest] = clean.split('.');
    setText(rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole);
  };

  return (
    <View style={{ flex: 1, backgroundColor: bg }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
          <View style={[s.hero, { backgroundColor: hero, paddingTop: insets.top + 8 }]}>
            <View style={s.heroTop}>
              <Pressable onPress={onBack} style={[s.round, { backgroundColor: surface }]} accessibilityRole="button" accessibilityLabel="Back">
                <Feather name="arrow-left" size={20} color={ink} />
              </Pressable>
              <Text style={[s.heroTitle, { color: ink }, face(f.bold, '700')]}>Pay</Text>
              <View style={{ width: 44 }} />
            </View>
            <View style={[s.payee, { backgroundColor: surface }]}>
              <PayeeBadge text={initials(payee.name)} />
              <View style={{ flexShrink: 1 }}>
                <Text style={[s.payeeName, { color: ink }, face(f.bold, '700')]} numberOfLines={1}>
                  {payee.name}
                </Text>
                <Text style={[s.payeeVpa, { color: muted }, face(f.body, '500')]} numberOfLines={1}>
                  {payee.vpa}
                </Text>
              </View>
            </View>
            <View style={s.amountRow}>
              <Text style={[s.rupee, { color: ink }, face(f.bold, '700')]}>₹</Text>
              <TextInput
                value={text}
                onChangeText={onChange}
                editable={fixed == null}
                autoFocus={fixed == null}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={isDark ? 'rgba(255,255,255,0.3)' : '#C9B5AC'}
                style={[s.amount, { color: ink }, face(f.display, '800')]}
                accessibilityLabel="Amount in rupees"
                maxLength={10}
                selectionColor={FOREST}
              />
            </View>
            {fixed == null ? (
              <View style={s.quickRow}>
                {QUICK_ADD.map((n) => (
                  <Pressable key={n} onPress={() => addQuick(n)} style={[s.quick, { backgroundColor: surface }]} accessibilityLabel={`Add ${n} rupees`}>
                    <Text style={[s.quickText, { color: ink }, face(f.semi, '600')]}>+{inr(n)}</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <Text style={[s.fixedNote, { color: muted }, face(f.semi, '600')]}>Amount set by the QR</Text>
            )}
          </View>

          <View style={s.sectionHead}>
            <Text style={[s.section, { color: ink }, face(f.bold, '700')]}>Tag</Text>
            <Pressable onPress={() => setTagSheet(true)} hitSlop={10} accessibilityRole="button">
              <Text style={[s.link, { color: isDark ? LIME : FOREST }, face(f.semi, '600')]}>All tags</Text>
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tagRow}>
            {tags.map((id) => {
              const cat = getCategory(id);
              const on = !!category && getCategory(category).id === cat.id;
              return (
                <Pressable
                  key={id}
                  onPress={() => setCategory(on ? null : id)}
                  style={s.tag}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={cat.label}
                >
                  <CategoryIcon category={id} size={52} variant="soft" selected={on} backgroundColor={bg} />
                  <Text style={[s.tagText, { color: on ? ink : muted }, face(on ? f.bold : f.semi, on ? '800' : '600')]} numberOfLines={1}>
                    {cat.label}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable onPress={() => setTagSheet(true)} style={s.tag} accessibilityLabel="More tags">
              <View style={[s.more, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]}>
                <Feather name="plus" size={20} color={muted} />
              </View>
              <Text style={[s.tagText, { color: muted }, face(f.semi, '600')]}>More</Text>
            </Pressable>
          </ScrollView>

          {accounts.length > 0 ? (
            <>
              <View style={s.sectionHead}>
                <Text style={[s.section, { color: ink }, face(f.bold, '700')]}>
                  Pay from <Text style={[{ color: muted }, face(f.body, '500')]}>· optional</Text>
                </Text>
              </View>
              <View style={s.chips}>
                {chips.map((a) => {
                  const on = a.id === bankId;
                  return (
                    <Pressable
                      key={a.id}
                      onPress={() => setBankId(on ? null : a.id)}
                      style={[s.chip, { backgroundColor: on ? FOREST : surface, borderColor: on ? FOREST : line }]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <View style={[s.dot, { backgroundColor: on ? LIME : accountDot(a) }]} />
                      <Text style={[s.chipText, { color: on ? LIME : ink }, face(f.bold, '700')]}>{accountLabel(a)}</Text>
                    </Pressable>
                  );
                })}
                {accounts.length > CHIPS ? (
                  <Pressable onPress={() => setAccountSheet(true)} style={[s.moreChip, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]} accessibilityLabel="Other account">
                    <Feather name="more-horizontal" size={18} color={ink} />
                  </Pressable>
                ) : null}
              </View>
            </>
          ) : null}

          <View style={[s.noteBox, { backgroundColor: surface, borderColor: line }]}>
            <Feather name="edit-3" size={16} color={muted} />
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a note"
              placeholderTextColor={muted}
              style={[s.noteInput, { color: ink }, face(f.body, '500')]}
              maxLength={50}
              accessibilityLabel="Note"
            />
          </View>
        </ScrollView>

        <View style={[s.footer, { paddingBottom: insets.bottom + 16, backgroundColor: bg }]}>
          <Pressable
            onPress={() => amount && setPayWith(true)}
            disabled={!amount}
            style={[s.payBtn, !amount && { opacity: 0.4 }]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !amount }}
          >
            <Text style={[s.payText, face(f.bold, '700')]}>{amount ? `Pay ${inr(amount)}` : 'Pay'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <TagPaymentModal
        visible={tagSheet}
        onClose={() => setTagSheet(false)}
        selectedTag={category ?? ''}
        onSelectTag={(tag) => setCategory(tag)}
        transactionType="debit"
        merchantName={payee.name}
        isDark={isDark}
        colors={colors}
      />

      <AccountSheet
        visible={accountSheet}
        accounts={accounts}
        selected={bankId}
        onClose={() => setAccountSheet(false)}
        onPick={(id) => {
          setBankId(id);
          setAccountSheet(false);
        }}
      />

      <PayWithSheet
        visible={payWith}
        apps={apps}
        accounts={accounts}
        amount={amount ?? 0}
        payee={payee.name}
        onClose={() => setPayWith(false)}
        onOpen={(app) => {
          setPayWith(false);
          onPay({ amount: amount!, category, note: note.trim(), bankId, app });
        }}
      />
    </View>
  );
}

export function AccountSheet({
  visible,
  accounts,
  selected,
  onClose,
  onPick,
  title = 'Pay from',
}: {
  visible: boolean;
  accounts: BankProfileType[];
  selected: string | null;
  onClose: () => void;
  onPick: (id: string) => void;
  title?: string;
}) {
  const f = fonts();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={s.sheet}>
        <View style={s.handle} />
        <Text style={[s.sheetTitle, face(f.display, '800')]}>{title}</Text>
        <ScrollView style={{ maxHeight: 380, marginTop: 8 }}>
          {accounts.map((a) => (
            <Pressable key={a.id} onPress={() => onPick(a.id)} style={s.appRow} accessibilityRole="radio" accessibilityState={{ selected: a.id === selected }}>
              <View style={[s.dot, { width: 12, height: 12, borderRadius: 6, backgroundColor: accountDot(a) }]} />
              <Text style={[s.appName, { flex: 1 }, face(f.bold, '700')]}>{accountLabel(a)}</Text>
              <Radio on={a.id === selected} />
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

function Radio({ on }: { on: boolean }) {
  return <View style={[s.radio, on && { alignItems: 'center', justifyContent: 'center' }]}>{on ? <View style={s.radioDot} /> : null}</View>;
}

function PayWithSheet({
  visible,
  apps,
  accounts,
  amount,
  payee,
  onClose,
  onOpen,
}: {
  visible: boolean;
  apps: UpiApp[];
  accounts: BankProfileType[];
  amount: number;
  payee: string;
  onClose: () => void;
  onOpen: (app: UpiApp) => void;
}) {
  const f = fonts();
  const { lastApp, accountByApp } = useScanPayPrefs();
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = apps.find((a) => a.packageName === (picked ?? lastApp)) ?? apps[0];
  const accountOf = (pkg: string) => {
    const a = accounts.find((b) => b.id === accountByApp[pkg]);
    return a ? accountLabel(a) : null;
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(180)} style={StyleSheet.absoluteFill}>
        <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <View style={s.sheet}>
        <View style={s.handle} />
        <Text style={[s.sheetTitle, face(f.display, '800')]}>Pay with</Text>
        <Text style={[s.sheetSub, face(f.body, '500')]} numberOfLines={1}>
          {inr(amount)} to {payee}
        </Text>
        {apps.length === 0 ? (
          <Text style={[s.sheetSub, { marginTop: 18 }, face(f.semi, '600')]}>No UPI app found on this phone.</Text>
        ) : (
          <ScrollView style={{ maxHeight: 340, marginTop: 10 }}>
            {apps.map((a, i) => {
              const on = a.packageName === chosen?.packageName;
              const acct = accountOf(a.packageName);
              const sub = a.packageName === lastApp ? `Last used${acct ? ` · ${acct}` : ''}` : acct;
              return (
                <Animated.View key={a.packageName} entering={FadeInDown.delay(40 * i).duration(220)}>
                  <Pressable onPress={() => setPicked(a.packageName)} style={s.appRow} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                    <View style={s.appLogo}>
                      <PaymentAppIcon
                        pkg={a.packageName}
                        size={32}
                        radius={8}
                        fallback={<Feather name="smartphone" size={20} color={FOREST} />}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.appName, face(f.bold, '700')]}>{a.name}</Text>
                      {sub ? <Text style={[s.appSub, face(f.body, '500')]}>{sub}</Text> : null}
                    </View>
                    <Radio on={on} />
                  </Pressable>
                </Animated.View>
              );
            })}
          </ScrollView>
        )}
        <Pressable
          onPress={() => chosen && onOpen(chosen)}
          disabled={!chosen}
          style={[s.openBtn, !chosen && { opacity: 0.4 }]}
          accessibilityRole="button"
        >
          <Text style={[s.payText, face(f.bold, '700')]}>{chosen ? `Open ${chosen.name}` : 'Open'}</Text>
          <Feather name="arrow-up-right" size={18} color={LIME} />
        </Pressable>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  hero: { borderBottomLeftRadius: 32, borderBottomRightRadius: 32, paddingHorizontal: 16, paddingBottom: 22 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontSize: 16 },
  payee: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    alignSelf: 'center',
    maxWidth: '92%',
    marginTop: 14,
    borderRadius: 999,
    paddingVertical: 5,
    paddingLeft: 5,
    paddingRight: 14,
  },
  payeeName: { fontSize: 14 },
  payeeVpa: { fontSize: 12 },
  amountRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', marginTop: 22 },
  rupee: { fontSize: 30, marginTop: 14, marginRight: 4 },
  amount: { fontSize: 64, letterSpacing: -2.5, minWidth: 60, padding: 0, textAlign: 'center' },
  quickRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  quick: { height: 36, paddingHorizontal: 12, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  quickText: { fontSize: 13 },
  fixedNote: { textAlign: 'center', fontSize: 13, marginTop: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 22, paddingBottom: 10 },
  section: { fontSize: 13 },
  link: { fontSize: 13 },
  tagRow: { paddingHorizontal: 10, gap: 2 },
  tag: { width: 72, alignItems: 'center', gap: 8 },
  tagText: { fontSize: 12 },
  more: { width: 52, height: 52, borderRadius: 17, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 40, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontSize: 13 },
  moreChip: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  noteBox: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, marginHorizontal: 16, marginTop: 20 },
  noteInput: { flex: 1, fontSize: 15, padding: 0 },
  footer: { paddingHorizontal: 16, paddingTop: 10 },
  payBtn: { height: 56, borderRadius: 28, backgroundColor: FOREST, alignItems: 'center', justifyContent: 'center' },
  payText: { color: LIME, fontSize: 16 },
  backdrop: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(7,17,13,0.55)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 34 },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: '#D5DED9', alignSelf: 'center' },
  sheetTitle: { color: INK, fontSize: 22, letterSpacing: -0.4, marginTop: 18 },
  sheetSub: { color: MUTED, fontSize: 14, marginTop: 4 },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: LINE },
  appLogo: { width: 44, height: 44, borderRadius: 13, borderWidth: 1, borderColor: LINE, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  appName: { color: INK, fontSize: 15 },
  appSub: { color: MUTED, fontSize: 12, marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: FOREST },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: FOREST },
  openBtn: { height: 56, borderRadius: 28, backgroundColor: FOREST, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
});

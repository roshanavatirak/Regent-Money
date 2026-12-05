// "Salary received" sheet, opened from the home card when salary is due but not seen.
// Adds the salary as a real income entry to the account it went into (so Money in, the
// balance and the new cycle are all right), or, for an account not in the app, just marks
// it received so the new cycle starts.

import React, { useEffect, useMemo, useState } from 'react';
import { Modal, View, Text, TextInput, Pressable, ScrollView, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { format, isSameDay } from 'date-fns';
import { useTheme } from '../../store';
import { BankIcon } from '../../components/BankIcon';
import { DateTimePickerSheet } from '../../components/DateTimePickerSheet';
import { isCashProfile } from '../../services/cashService';
import { addTransaction } from '../../services/addTransaction';
import { useSalaryAddedStore } from './salaryAddedStore';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const DAY_MS = 24 * 60 * 60 * 1000;

type When = 'today' | 'yesterday' | 'custom';

const inr = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const formatAmount = (raw: string) => {
  if (!raw) return '';
  const [int, dec] = raw.split('.');
  const grouped = Number(int || 0).toLocaleString('en-IN');
  return dec !== undefined ? `${grouped}.${dec}` : grouped;
};

const sanitizeAmount = (text: string) => {
  let t = text.replace(/[^0-9.]/g, '');
  const firstDot = t.indexOf('.');
  if (firstDot !== -1) {
    t = t.slice(0, firstDot + 1) + t.slice(firstDot + 1).replace(/\./g, '');
    const [i, d] = t.split('.');
    t = `${i.slice(0, 10)}.${d.slice(0, 2)}`;
  } else {
    t = t.slice(0, 10);
  }
  return t.replace(/^0+(?=\d)/, '');
};

const accountName = (b: any) => (isCashProfile(b) ? 'Cash' : b?.bankName || 'your account');

type Props = {
  visible: boolean;
  /** "Salary" or "Payout". */
  what: string;
  /** The usual amount: the profile's monthly income, or past salary credits; null when neither. */
  usualAmount: number | null;
  /** Where usualAmount came from, for the hint under the amount. */
  usualFrom?: 'profile' | 'history' | null;
  /** Bank accounts and the cash wallet. */
  accounts: any[];
  /** Account picked first: where salary usually lands. */
  defaultAccountId?: string | null;
  onClose: () => void;
  /** "An account not in Regent": only start the new cycle. */
  onMarkOnly: () => void;
  /** Takes the user to add a bank account. */
  onAddAccount: () => void;
};

export const SalaryReceivedSheet: React.FC<Props> = ({ visible, what, usualAmount, usualFrom, accounts, defaultAccountId, onClose, onMarkOnly, onAddAccount }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;

  const firstAccount = useMemo(
    () => accounts.find((a) => a.id === defaultAccountId) ?? accounts.find((a) => !isCashProfile(a)) ?? accounts[0] ?? null,
    [accounts, defaultAccountId]
  );

  const [step, setStep] = useState<'add' | 'notInApp'>('add');
  const [amountStr, setAmountStr] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [when, setWhen] = useState<When>('today');
  const [customDate, setCustomDate] = useState(new Date());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorText, setErrorText] = useState('');

  // Fresh each time it opens
  useEffect(() => {
    if (!visible) return;
    setStep(accounts.length === 0 ? 'notInApp' : 'add');
    setAmountStr(usualAmount && usualAmount > 0 ? String(Math.round(usualAmount)) : '');
    setAccountId(firstAccount?.id ?? null);
    setWhen('today');
    setCustomDate(new Date());
    setErrorText('');
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const ink = colors.text;
  const muted = colors.textSecondary;
  const line = isDark ? colors.border : '#E1E9E4';
  const soft = isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4';
  const chipBg = isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F2';
  const accent = isDark ? LIME : FOREST;

  const amount = parseFloat(amountStr) || 0;
  const isUsual = !!usualAmount && Math.round(amount) === Math.round(usualAmount);
  const word = what.toLowerCase();

  const timestamp = () => (when === 'custom' ? customDate.getTime() : when === 'yesterday' ? Date.now() - DAY_MS : Date.now());

  const submit = async () => {
    if (!(amount > 0)) {
      setErrorText('Enter an amount above ₹0.');
      return;
    }
    const acct = accounts.find((a) => a.id === accountId);
    if (!acct) {
      setErrorText('Pick the account it came into.');
      return;
    }
    setSaving(true);
    setErrorText('');
    try {
      const res = await addTransaction({ bankProfileId: acct.id, type: 'credit', amount, category: 'salary', note: what, timestamp: timestamp() });
      useSalaryAddedStore.getState().setAdded({ id: res.id, at: Date.now(), amount, bankProfileId: acct.id, accountName: accountName(acct) });
      onClose();
    } catch (e: any) {
      setErrorText(e?.message || `Could not add your ${word}. Try again.`);
    } finally {
      setSaving(false);
    }
  };

  const whenChips: { id: When; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: 'custom', label: when === 'custom' ? format(customDate, 'd MMM') : 'Pick date' },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={step === 'notInApp' && accounts.length > 0 ? () => setStep('add') : onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={s.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
          <View style={[s.sheet, { backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#D5DED9' }]} />

            {step === 'add' ? (
              <>
                <View style={s.headRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[s.title, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}>{what} received</Text>
                    <Text style={[s.sub, { color: muted }]}>Add it so Money in and your balance stay right.</Text>
                  </View>
                  <Pressable onPress={onClose} style={[s.roundBtn, { backgroundColor: chipBg }]} accessibilityRole="button" accessibilityLabel="Close">
                    <Feather name="x" size={16} color={ink} />
                  </Pressable>
                </View>

                <ScrollView style={{ maxHeight: 520 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  <View style={[s.amountBox, { backgroundColor: soft }]}>
                    <Text style={[s.label, { color: muted }]}>Amount</Text>
                    <View style={s.amountRow}>
                      <Text style={[s.rupee, { color: ink }]}>₹</Text>
                      <TextInput
                        value={formatAmount(amountStr)}
                        onChangeText={(t) => {
                          setAmountStr(sanitizeAmount(t));
                          setErrorText('');
                        }}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={muted}
                        style={[s.amountInput, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}
                        accessibilityLabel={`${what} amount`}
                      />
                      <Feather name="edit-2" size={14} color={muted} />
                    </View>
                    {usualAmount ? (
                      isUsual ? (
                        <Text style={[s.hint, { color: muted }]}>
                          {usualFrom === 'profile' ? `Your monthly ${word}, from your profile` : `Your usual ${word}, from past cycles`}
                        </Text>
                      ) : (
                        <Pressable onPress={() => setAmountStr(String(Math.round(usualAmount)))} hitSlop={8} accessibilityRole="button">
                          <Text style={[s.hint, { color: accent, fontWeight: '700' }]}>Use your usual {inr(Math.round(usualAmount))}</Text>
                        </Pressable>
                      )
                    ) : null}
                  </View>

                  <Text style={[s.section, { color: ink }]}>Received in</Text>
                  {accounts.map((b, i) => {
                    const on = b.id === accountId;
                    return (
                      <Pressable
                        key={b.id}
                        onPress={() => setAccountId(b.id)}
                        style={[s.bankRow, i < accounts.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                      >
                        <BankIcon name={b.bankName} code="" size={38} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[s.bankName, { color: ink }]} numberOfLines={1}>{isCashProfile(b) ? 'Cash in hand' : b.bankName}</Text>
                          <Text style={[s.bankSub, { color: muted }]}>
                            {isCashProfile(b) ? 'Cash wallet' : `${b.accountType || 'Savings'} ending ${b.accountNumberSuffix}`}
                          </Text>
                        </View>
                        <Text style={[s.bankBal, { color: ink }]}>{inr(Number(b.currentBalance) || 0)}</Text>
                        <View style={[s.radio, { borderColor: on ? accent : line }]}>{on && <View style={[s.radioDot, { backgroundColor: accent }]} />}</View>
                      </Pressable>
                    );
                  })}

                  <Pressable
                    onPress={() => setStep('notInApp')}
                    style={[s.dashedRow, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]}
                    accessibilityRole="button"
                  >
                    <View style={[s.smallIcon, { backgroundColor: chipBg }]}>
                      <Feather name="home" size={14} color={accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.dashedTitle, { color: ink }]}>An account not in Regent</Text>
                      <Text style={[s.bankSub, { color: muted }]}>Just start my new cycle</Text>
                    </View>
                    <Feather name="chevron-right" size={16} color={muted} />
                  </Pressable>

                  <Text style={[s.section, { color: ink }]}>When</Text>
                  <View style={s.whenRow}>
                    {whenChips.map((c) => {
                      const on = when === c.id;
                      return (
                        <Pressable
                          key={c.id}
                          onPress={() => (c.id === 'custom' ? setPickerOpen(true) : setWhen(c.id))}
                          style={[s.whenChip, { borderColor: on ? accent : line, backgroundColor: on ? accent : 'transparent' }]}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: on }}
                        >
                          {c.id === 'custom' && <Feather name="calendar" size={13} color={on ? (isDark ? FOREST : '#FFFFFF') : ink} />}
                          <Text style={[s.whenText, { color: on ? (isDark ? FOREST : '#FFFFFF') : ink }]}>{c.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {!!errorText && (
                    <View style={s.errorRow}>
                      <Feather name="alert-circle" size={14} color="#E03131" />
                      <Text style={s.errorText}>{errorText}</Text>
                    </View>
                  )}
                </ScrollView>

                <Pressable
                  onPress={submit}
                  disabled={saving}
                  style={({ pressed }) => [s.cta, { backgroundColor: FOREST, opacity: saving ? 0.7 : pressed ? 0.85 : 1 }]}
                  accessibilityRole="button"
                >
                  {saving ? (
                    <ActivityIndicator color={LIME} />
                  ) : (
                    <>
                      <Feather name="check" size={18} color={LIME} />
                      <Text style={[s.ctaText, { color: LIME }]}>{amount > 0 ? `Add ${inr(amount)} ${word}` : 'Enter an amount'}</Text>
                    </>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                <View style={[s.headRow, { alignItems: 'center' }]}>
                  {accounts.length > 0 && (
                    <Pressable onPress={() => setStep('add')} style={[s.roundBtn, { backgroundColor: chipBg }]} accessibilityRole="button" accessibilityLabel="Back">
                      <Feather name="arrow-left" size={16} color={ink} />
                    </Pressable>
                  )}
                  <Text style={[s.title, { flex: 1, marginTop: 0, color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}>Account not in Regent</Text>
                  {accounts.length === 0 && (
                    <Pressable onPress={onClose} style={[s.roundBtn, { backgroundColor: chipBg }]} accessibilityRole="button" accessibilityLabel="Close">
                      <Feather name="x" size={16} color={ink} />
                    </Pressable>
                  )}
                </View>

                <View style={s.explain}>
                  <View style={[s.bigIcon, { backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E9F7D6' }]}>
                    <Feather name="calendar" size={26} color={accent} />
                  </View>
                  <Text style={[s.explainTitle, { color: ink }]}>Start your new cycle today</Text>
                  <Text style={[s.explainText, { color: muted }]}>
                    Your cycle, budgets and safe-to-spend move to today. We can't see this account, so no balance changes.
                  </Text>
                </View>

                <View style={[s.factBox, { backgroundColor: soft }]}>
                  {[
                    { icon: 'check' as const, label: 'New cycle starts', value: format(new Date(), 'd MMM'), on: true },
                    { icon: 'check' as const, label: 'Budgets renew', value: 'Yes', on: true },
                    { icon: 'minus' as const, label: 'Money in and balances', value: 'No change', on: false },
                  ].map((f, i) => (
                    <View key={f.label} style={[s.factRow, i < 2 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}>
                      <Feather name={f.icon} size={15} color={f.on ? accent : muted} />
                      <Text style={[s.factLabel, { color: f.on ? ink : muted }]}>{f.label}</Text>
                      <Text style={[s.factValue, { color: f.on ? ink : muted }]}>{f.value}</Text>
                    </View>
                  ))}
                </View>

                <Pressable
                  onPress={onAddAccount}
                  style={[s.addAccount, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]}
                  accessibilityRole="button"
                >
                  <Feather name="plus" size={15} color={accent} />
                  <Text style={[s.addAccountText, { color: accent }]}>Add this account instead</Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    onMarkOnly();
                    onClose();
                  }}
                  style={({ pressed }) => [s.cta, { backgroundColor: FOREST, opacity: pressed ? 0.85 : 1 }]}
                  accessibilityRole="button"
                >
                  <Text style={[s.ctaText, { color: LIME }]}>Mark {word} received</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      <DateTimePickerSheet
        visible={pickerOpen}
        mode="date"
        title={`When did your ${word} come?`}
        value={customDate}
        maximumDate={new Date()}
        onClose={() => setPickerOpen(false)}
        onConfirm={(d) => {
          const now = new Date();
          if (isSameDay(d, now)) setWhen('today');
          else if (isSameDay(d, new Date(now.getTime() - DAY_MS))) setWhen('yesterday');
          else {
            // Noon, so the day doesn't shift across time zones
            setCustomDate(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12));
            setWhen('custom');
          }
          setPickerOpen(false);
        }}
      />
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 18 },
  title: { fontSize: 22, letterSpacing: -0.4 },
  sub: { fontSize: 14, marginTop: 4 },
  roundBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },

  amountBox: { marginTop: 18, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 16 },
  label: { fontSize: 12, fontWeight: '700' },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  rupee: { fontSize: 26, fontWeight: '700' },
  amountInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 40,
    letterSpacing: -1.5,
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  hint: { fontSize: 12, marginTop: 2 },

  section: { fontSize: 13, fontWeight: '700', marginTop: 20, marginBottom: 2 },
  bankRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  bankName: { fontSize: 15, fontWeight: '600' },
  bankSub: { fontSize: 12, marginTop: 2 },
  bankBal: { fontSize: 14, fontWeight: '700' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },

  dashedRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed' },
  smallIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dashedTitle: { fontSize: 14, fontWeight: '600' },

  whenRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  whenChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 16, borderRadius: 19, borderWidth: 1 },
  whenText: { fontSize: 13, fontWeight: '600' },

  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  errorText: { fontSize: 13, fontWeight: '600', color: '#E03131', flex: 1 },

  cta: { height: 56, borderRadius: 28, marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctaText: { fontSize: 16, fontWeight: '700' },

  explain: { alignItems: 'center', paddingHorizontal: 12, marginTop: 20 },
  bigIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  explainTitle: { fontSize: 18, fontWeight: '700', marginTop: 14, textAlign: 'center' },
  explainText: { fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: 'center' },
  factBox: { marginTop: 20, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 4 },
  factRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  factLabel: { flex: 1, fontSize: 14 },
  factValue: { fontSize: 13, fontWeight: '700' },
  addAccount: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 48, marginTop: 16, borderRadius: 24, borderWidth: 1.5, borderStyle: 'dashed' },
  addAccountText: { fontSize: 14, fontWeight: '600' },
});

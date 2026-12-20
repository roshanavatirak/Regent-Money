// src/features/subscriptions/SubscriptionEditScreen.tsx
//
// Add a subscription by hand, or edit one (route param `id`): name, amount, how often it's
// billed, next renewal, the account it's paid from, and its reminder.
// Layout: logo, name and a large amount up top; the rest is one list card whose rows open sheets.

import React, { useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable, TextInput, Platform, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Feather } from '@expo/vector-icons';
import { useBankStore } from '../../store';
import { useSubscriptionStore } from '../../store/subscriptionStore';
import { DateTimePickerSheet } from '../../components/DateTimePickerSheet';
import { BankIcon } from '../../components/BankIcon';
import { ToggleSquash } from '../../components/ToggleSquash';
import { getBankCode } from '../../constants/bankBrand';
import { isCashProfile } from '../../services/cashService';
import { AccountPickerSheet } from '../globalScan/AccountPickerSheet';
import {
  CYCLES,
  DEFAULT_REMINDER,
  addCycles,
  fromDateString,
  reminderLabel,
  shortDate,
  timeLabel,
  toDateString,
  type BillingCycle,
  type Reminder,
} from './subscriptionModel';
import { accountLabel } from './subscriptionReminders';
import { isKnownName, suggestSubscriptionNames } from './subscriptionSuggestions';
import { Header, ReminderEditor, ServiceLogo, Sheet, SheetOption, useSubTheme, s } from './subscriptionUi';

const EVERY: Record<BillingCycle, string> = {
  weekly: 'every week',
  monthly: 'every month',
  quarterly: 'every 3 months',
  yearly: 'every year',
};

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export const SubscriptionEditScreen: React.FC<{ navigation: any; route: any }> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const t = useSubTheme();
  const existing = useSubscriptionStore((st) => st.subscriptions.find((x) => x.id === route.params?.id));
  const bankProfiles: any[] = useBankStore((st: any) => st.bankProfiles) || [];
  const today = toDateString(new Date());

  const [name, setName] = useState(existing?.name ?? '');
  const [amount, setAmount] = useState(existing ? String(existing.amount) : '');
  const [cycle, setCycle] = useState<BillingCycle>(existing?.cycle ?? 'monthly');
  const [nextRenewal, setNextRenewal] = useState(existing?.nextRenewal ?? addCycles(today, 'monthly'));
  const [bankProfileId, setBankProfileId] = useState<string | null>(existing?.bankProfileId ?? null);
  const [reminder, setReminder] = useState<Reminder>(existing?.reminder ?? DEFAULT_REMINDER);
  const [nameFocused, setNameFocused] = useState(false);
  const amountRef = useRef<TextInput>(null);
  const [sheet, setSheet] = useState<null | 'date' | 'cycle' | 'account' | 'reminder'>(null);

  const value = Number(amount.replace(/,/g, ''));
  const ready = name.trim().length > 0 && value > 0;
  const perMonth = CYCLES.find((c) => c.id === cycle)?.perMonth ?? 1;
  const yearly = value > 0 ? value * perMonth * 12 : 0;
  const bank = bankProfiles.find((b) => b.id === bankProfileId);
  const typed = name.trim();
  const suggestions = nameFocused && typed ? suggestSubscriptionNames(typed) : [];
  const showCustom = nameFocused && !!typed && !isKnownName(typed);
  const pickName = (n: string) => {
    setName(n);
    amountRef.current?.focus();
  };
  const noOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null;

  const save = () => {
    if (!ready) return;
    const data = { name: name.trim().replace(/\s+/g, ' ').slice(0, 60), amount: Math.round(value * 100) / 100, cycle, nextRenewal, bankProfileId, reminder };
    const store = useSubscriptionStore.getState();
    if (existing) store.update(existing.id, data);
    else store.add({ ...data, source: 'manual' });
    navigation.goBack();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.pageBg, paddingTop: insets.top }}>
      <Header title={existing ? 'Edit subscription' : 'New subscription'} onBack={() => navigation.goBack()} backIcon="x" center />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
          <View style={st.top}>
            <ServiceLogo name={name} variant="solid" size={72} />
            <TextInput
              value={name}
              onChangeText={(x) => setName(x.slice(0, 60))}
              placeholder="Name"
              placeholderTextColor={t.muted}
              autoCapitalize="words"
              style={[st.name, { color: t.ink }, noOutline]}
              accessibilityLabel="Name"
              onFocus={() => setNameFocused(true)}
              onBlur={() => setNameFocused(false)}
              returnKeyType="next"
              onSubmitEditing={() => amountRef.current?.focus()}
            />
            {suggestions.length > 0 || showCustom ? (
              <View style={[st.suggest, { backgroundColor: t.surface }]}>
                {showCustom ? (
                  <Pressable
                    onPress={() => pickName(typed)}
                    style={[st.suggestRow, suggestions.length > 0 && { borderBottomWidth: 1, borderBottomColor: t.divider }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Use ${typed}`}
                  >
                    <View style={[st.customIcon, { backgroundColor: t.field }]}>
                      <Feather name="edit-2" size={15} color={t.accent} />
                    </View>
                    <Text style={[st.suggestText, { color: t.ink }]} numberOfLines={1}>
                      Use “{typed}”
                    </Text>
                  </Pressable>
                ) : null}
                {suggestions.map((n, i) => (
                  <Pressable
                    key={n}
                    onPress={() => pickName(n)}
                    style={[st.suggestRow, i < suggestions.length - 1 && { borderBottomWidth: 1, borderBottomColor: t.divider }]}
                    accessibilityRole="button"
                  >
                    <ServiceLogo name={n} size={32} />
                    <Text style={[st.suggestText, { color: t.ink }]} numberOfLines={1}>
                      {n}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={st.amountRow}>
              <Text style={[st.rupee, { color: t.muted }, t.heading]}>₹</Text>
              <TextInput
                ref={amountRef}
                value={amount}
                onChangeText={(x) => setAmount(x.replace(/[^0-9.,]/g, '').slice(0, 10))}
                placeholder="0"
                placeholderTextColor={t.muted}
                keyboardType="decimal-pad"
                style={[st.amount, { color: t.ink }, t.heading, noOutline]}
                accessibilityLabel="Amount"
              />
            </View>
            <Pressable
              onPress={() => setSheet('cycle')}
              style={[st.cyclePill, { backgroundColor: t.chip, borderColor: t.line }]}
              accessibilityRole="button"
              accessibilityLabel={`Billed ${EVERY[cycle]}`}
            >
              <Text style={[st.cycleText, { color: t.ink }]}>{EVERY[cycle]}</Text>
              <Feather name="chevron-down" size={16} color={t.muted} />
            </Pressable>
          </View>

          <View style={[s.card, { backgroundColor: t.surface, marginTop: 28 }]}>
            <Pressable onPress={() => setSheet('date')} style={[st.row, { borderBottomColor: t.divider }, st.rowLine]} accessibilityRole="button">
              <View style={{ flex: 1 }}>
                <Text style={[st.rowLabel, { color: t.muted }]}>Renews on</Text>
                <Text style={[st.rowValue, { color: t.ink }]}>{shortDate(nextRenewal)}</Text>
              </View>
              <Feather name="chevron-right" size={16} color={t.muted} />
            </Pressable>

            <Pressable onPress={() => setSheet('account')} style={[st.row, { borderBottomColor: t.divider }, st.rowLine]} accessibilityRole="button">
              {bank ? (
                <BankIcon code={isCashProfile(bank) ? 'CASH' : getBankCode(bank.bankName)} name={bank.bankName} size={36} />
              ) : (
                <View style={[st.emptyIcon, { backgroundColor: t.field }]}>
                  <Feather name="credit-card" size={16} color={t.muted} />
                </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[st.rowLabel, { color: t.muted }]}>Paid from</Text>
                <Text style={[st.rowValue, { color: t.ink }]} numberOfLines={1}>
                  {bank ? (isCashProfile(bank) ? 'Cash' : accountLabel(bank.id) ?? 'Account') : 'Not set'}
                </Text>
              </View>
              <Feather name="chevron-right" size={16} color={t.muted} />
            </Pressable>

            <View style={st.row}>
              <View style={{ flex: 1 }}>
                <Text style={[st.rowValue, { color: t.ink }]}>Remind me</Text>
                {reminder.on ? (
                  <Pressable onPress={() => setSheet('reminder')} accessibilityRole="button" accessibilityLabel="Change reminder" hitSlop={8}>
                    <Text style={[st.reminderLink, { color: t.accent }]}>
                      {reminderLabel(reminder)} · {timeLabel(reminder.time)}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <ToggleSquash value={reminder.on} onValueChange={(on) => setReminder({ ...reminder, on })} accessibilityLabel="Reminder" />
            </View>
          </View>

          {yearly > 0 ? (
            <View style={st.yearRow}>
              <Text style={[st.yearLabel, { color: t.muted }]}>Costs you a year</Text>
              <Text style={[st.yearValue, { color: t.ink }]}>{inr(yearly)}</Text>
            </View>
          ) : null}
        </ScrollView>

        <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 16 }}>
          <Pressable
            onPress={save}
            disabled={!ready}
            style={[s.bigButton, st.save, { backgroundColor: ready ? t.accent : t.line }]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready }}
          >
            <Text style={[st.saveText, { color: ready ? t.onAccent : t.muted }]}>{existing ? 'Save changes' : 'Save subscription'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <Sheet visible={sheet === 'cycle'} title="Billed" onClose={() => setSheet(null)}>
        {CYCLES.map((c, i) => (
          <SheetOption
            key={c.id}
            label={c.label}
            on={cycle === c.id}
            last={i === CYCLES.length - 1}
            onPress={() => {
              setCycle(c.id);
              setSheet(null);
            }}
          />
        ))}
      </Sheet>

      <Sheet visible={sheet === 'reminder'} title="Reminder" onClose={() => setSheet(null)}>
        <View style={{ marginHorizontal: -16 }}>
          <ReminderEditor value={reminder} onChange={setReminder} />
        </View>
        <Pressable onPress={() => setSheet(null)} style={[s.bigButton, { backgroundColor: t.accent, marginTop: 8 }]} accessibilityRole="button">
          <Text style={[s.bigButtonText, { color: t.onAccent }]}>Done</Text>
        </Pressable>
      </Sheet>

      <AccountPickerSheet
        visible={sheet === 'account'}
        title="Paid from"
        subtitle="The account this renews from"
        accounts={bankProfiles}
        selectedId={bankProfileId}
        onPick={(id) => {
          setBankProfileId(id);
          setSheet(null);
        }}
        onClear={() => {
          setBankProfileId(null);
          setSheet(null);
        }}
        clearLabel="Not set"
        onClose={() => setSheet(null)}
      />

      <DateTimePickerSheet
        visible={sheet === 'date'}
        mode="date"
        title="Renews on"
        confirmLabel="Done"
        value={fromDateString(nextRenewal)}
        minimumDate={fromDateString(today)}
        onClose={() => setSheet(null)}
        onConfirm={(d) => {
          setNextRenewal(toDateString(d));
          setSheet(null);
        }}
      />
    </View>
  );
};

const st = StyleSheet.create({
  top: { alignItems: 'center', paddingTop: 22, paddingHorizontal: 8 },
  // Hugs its text (not full width): on Android a full-width centred input puts the caret at the far right
  name: { marginTop: 14, alignSelf: 'center', minWidth: 80, maxWidth: '100%', textAlign: 'center', fontSize: 20, fontWeight: '700', paddingVertical: 4, paddingHorizontal: 8 },
  suggest: { alignSelf: 'stretch', marginTop: 10, borderRadius: 18, paddingHorizontal: 14 },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  suggestText: { flex: 1, fontSize: 15, fontWeight: '600' },
  customIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: 14 },
  rupee: { fontSize: 32 },
  amount: { fontSize: 64, letterSpacing: -2, minWidth: 48, paddingVertical: 0 },
  cyclePill: { marginTop: 14, height: 36, paddingLeft: 16, paddingRight: 12, borderRadius: 999, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  cycleText: { fontSize: 13.5, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68 },
  rowLine: { borderBottomWidth: 1 },
  rowLabel: { fontSize: 12.5, fontWeight: '600' },
  rowValue: { fontSize: 15, fontWeight: '700', marginTop: 2 },
  reminderLink: { fontSize: 13, fontWeight: '600', marginTop: 3, textDecorationLine: 'underline' },
  emptyIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  yearRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, marginHorizontal: 4 },
  yearLabel: { fontSize: 13, fontWeight: '600' },
  yearValue: { fontSize: 13, fontWeight: '800' },
  save: { height: 56 },
  saveText: { fontSize: 16, fontWeight: '800' },
});

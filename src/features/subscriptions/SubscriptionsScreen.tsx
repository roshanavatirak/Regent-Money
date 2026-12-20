// src/features/subscriptions/SubscriptionsScreen.tsx
//
// Subscriptions: what they cost a month, ones found in past payments (Add / Not a
// subscription), the next renewals with each one's reminder, and the ones stopped.

import React, { useMemo } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useTransactionStore } from '../../store';
import { useSubscriptionStore } from '../../store/subscriptionStore';
import {
  DEFAULT_REMINDER,
  daysUntil,
  findSubscriptions,
  inDays,
  niceServiceName,
  reminderLabel,
  shortDate,
  subscriptionTotals,
  toDateString,
  upcomingRenewal,
  isActive,
  type FoundSubscription,
} from './subscriptionModel';
import { Header, RoundButton, LetterTile, SectionTitle, useSubTheme, s, LIME } from './subscriptionUi';

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const dayMonth = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const CYCLE_WORD = { weekly: 'weekly', monthly: 'monthly', quarterly: 'every 3 months', yearly: 'yearly' } as const;

export const SubscriptionsScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const t = useSubTheme();
  const transactions = useTransactionStore((st) => st.transactions);
  const subscriptions = useSubscriptionStore((st) => st.subscriptions);
  const dismissed = useSubscriptionStore((st) => st.dismissed);
  const today = toDateString(new Date());

  const found = useMemo(() => findSubscriptions(transactions || [], subscriptions, dismissed), [transactions, subscriptions, dismissed]);
  const totals = useMemo(() => subscriptionTotals(subscriptions), [subscriptions]);
  const upcoming = useMemo(
    () =>
      subscriptions
        .filter(isActive)
        .map((sub) => ({ sub, renewal: upcomingRenewal(sub, today) }))
        .sort((a, b) => (a.renewal < b.renewal ? -1 : a.renewal > b.renewal ? 1 : 0)),
    [subscriptions, today],
  );
  const stopped = subscriptions.filter((x) => !isActive(x));
  const next = upcoming[0];

  const addFound = (f: FoundSubscription) =>
    useSubscriptionStore.getState().add({
      name: niceServiceName(f.name),
      amount: f.amount,
      cycle: 'monthly',
      nextRenewal: f.nextRenewal,
      bankProfileId: f.bankProfileId,
      reminder: DEFAULT_REMINDER,
      source: 'auto',
      matchKey: f.key,
    });

  const empty = subscriptions.length === 0 && found.length === 0;

  return (
    <View style={{ flex: 1, backgroundColor: t.pageBg, paddingTop: insets.top }}>
      <Header
        title="Subscriptions"
        onBack={() => navigation.goBack()}
        right={<RoundButton icon="plus" label="Add a subscription" filled onPress={() => navigation.navigate('SubscriptionEdit')} />}
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }}>
        <View style={s.hero}>
          <View style={s.heroRing} />
          <Text style={s.heroLabel}>Every month</Text>
          <Text style={[s.heroAmount, t.heading]}>{rupees(totals.monthly)}</Text>
          <Text style={s.heroSub}>
            {rupees(totals.yearly)} a year · {totals.count} subscription{totals.count === 1 ? '' : 's'}
          </Text>
          {next ? (
            <View style={{ marginTop: 16, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Feather name="bell" size={17} color={LIME} />
              <Text style={{ flex: 1, color: '#FFFFFF', fontSize: 13.5 }}>
                <Text style={{ fontWeight: '700' }}>{next.sub.name}</Text> renews {inDays(daysUntil(next.renewal, today))} · {rupees(next.sub.amount)}
              </Text>
            </View>
          ) : null}
        </View>

        {found.length > 0 ? (
          <>
            <SectionTitle title="Found in your payments" right={`${found.length} new`} />
            <View style={[s.card, { backgroundColor: t.surface, paddingVertical: 4 }]}>
              {found.map((f, i) => (
                <View key={f.key} style={{ paddingVertical: 14, borderBottomWidth: i < found.length - 1 ? 1 : 0, borderBottomColor: t.divider }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <LetterTile name={f.name} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[s.rowTitle, { color: t.ink }]} numberOfLines={1}>
                        {niceServiceName(f.name)}
                      </Text>
                      <Text style={[s.rowSub, { color: t.muted }]} numberOfLines={1}>
                        Paid {f.paidOn.map(dayMonth).join(', ')}
                      </Text>
                    </View>
                    <Text style={[s.amount, { color: t.ink }]}>{rupees(f.amount)}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, paddingLeft: 52 }}>
                    <Pressable onPress={() => addFound(f)} style={[s.smallButton, { backgroundColor: t.accent }]} accessibilityRole="button" accessibilityLabel={`Add ${f.name}`}>
                      <Text style={[s.smallButtonText, { color: t.onAccent }]}>Add</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => useSubscriptionStore.getState().dismiss(f.key)}
                      style={[s.smallButton, { borderWidth: 1, borderColor: t.line }]}
                      accessibilityRole="button"
                    >
                      <Text style={[s.smallButtonText, { color: t.ink }]}>Not a subscription</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {upcoming.length > 0 ? (
          <>
            <SectionTitle title="Next renewals" />
            <View style={[s.card, { backgroundColor: t.surface }]}>
              {upcoming.map(({ sub, renewal }, i) => {
                const days = daysUntil(renewal, today);
                const soon = days <= 3;
                return (
                  <Pressable
                    key={sub.id}
                    onPress={() => navigation.navigate('SubscriptionDetail', { id: sub.id })}
                    style={({ pressed }) => [s.row, { borderBottomWidth: i < upcoming.length - 1 ? 1 : 0, borderBottomColor: t.divider }, pressed && { opacity: 0.7 }]}
                    accessibilityRole="button"
                  >
                    <LetterTile name={sub.name} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[s.rowTitle, { color: t.ink }]} numberOfLines={1}>
                        {sub.name}
                      </Text>
                      <Text style={[s.rowSub, { color: soon ? t.soon : t.muted, fontWeight: soon ? '700' : '500' }]} numberOfLines={1}>
                        {shortDate(renewal)} · {soon ? inDays(days) : CYCLE_WORD[sub.cycle]}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[s.amount, { color: t.ink }]}>{rupees(sub.amount)}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                        <Feather name={sub.reminder.on ? 'bell' : 'bell-off'} size={11} color={sub.reminder.on ? t.accent : t.muted} />
                        <Text style={{ fontSize: 12, color: t.muted }}>{reminderLabel(sub.reminder)}</Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}

        {stopped.length > 0 ? (
          <>
            <SectionTitle title="Stopped" />
            <View style={[s.card, { backgroundColor: t.surface }]}>
              {stopped.map((sub, i) => (
                <Pressable
                  key={sub.id}
                  onPress={() => navigation.navigate('SubscriptionDetail', { id: sub.id })}
                  style={({ pressed }) => [s.row, { minHeight: 64, borderBottomWidth: i < stopped.length - 1 ? 1 : 0, borderBottomColor: t.divider }, pressed && { opacity: 0.7 }]}
                  accessibilityRole="button"
                >
                  <LetterTile name={sub.name} dim />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[s.rowTitle, { color: t.muted, fontWeight: '600' }]} numberOfLines={1}>
                      {sub.name}
                    </Text>
                    <Text style={[s.rowSub, { color: t.muted }]}>Stopped {dayMonth(sub.stoppedAt as number)}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        {empty ? (
          <View style={{ alignItems: 'center', paddingTop: 40, gap: 16 }}>
            <Text style={{ color: t.muted, fontSize: 14, textAlign: 'center' }}>No subscriptions yet.</Text>
            <Pressable onPress={() => navigation.navigate('SubscriptionEdit')} style={[s.bigButton, { backgroundColor: t.accent, paddingHorizontal: 28 }]} accessibilityRole="button">
              <Text style={[s.bigButtonText, { color: t.onAccent }]}>Add a subscription</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
};

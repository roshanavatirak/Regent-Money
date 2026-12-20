// src/features/subscriptions/SubscriptionDetailScreen.tsx
//
// One subscription: what it costs, when it renews, its reminder (changes save at once), its
// details and past payments (the same rows as All transactions; a tap opens the payment), and "I stopped this subscription" / "Remove from list".

import React, { useMemo } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { showGlobalConfirm } from '../../store';
import { useActivityFeed } from '../../hooks/useActivityFeed';
import { ActivityRow, type ActivityFonts } from '../../components/ActivityFeed';
import { getCategory } from '../../constants/categories';
import { useSubscriptionStore } from '../../store/subscriptionStore';
import {
  CYCLES,
  daysUntil,
  inDays,
  monthlyAmount,
  nextReminderAt,
  paymentsOf,
  shortDate,
  timeLabel,
  toDateString,
  upcomingRenewal,
  isActive,
  type Reminder,
} from './subscriptionModel';
import { accountLabel } from './subscriptionReminders';
import { Header, RoundButton, ReminderEditor, SectionTitle, useSubTheme, s, LIME, FOREST } from './subscriptionUi';

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const PER = { weekly: '/ week', monthly: '/ month', quarterly: '/ 3 months', yearly: '/ year' } as const;

export const SubscriptionDetailScreen: React.FC<{ navigation: any; route: any }> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const t = useSubTheme();
  const sub = useSubscriptionStore((st) => st.subscriptions.find((x) => x.id === route.params?.id));
  // Bank and cash payments as All transactions shows them, so the rows look and open the same
  const { items, banks } = useActivityFeed();
  const bankById = useMemo(() => new Map(banks.map((b) => [b.id, b])), [banks]);
  const payments = useMemo(() => (sub ? paymentsOf(sub, items as any[]).slice(0, 12) : []), [sub, items]);
  const font: ActivityFonts = {
    body: Font.isLoaded('Figtree_500Medium') ? 'Figtree_500Medium' : undefined,
    bodySemi: Font.isLoaded('Figtree_600SemiBold') ? 'Figtree_600SemiBold' : undefined,
    bodyBold: Font.isLoaded('Figtree_700Bold') ? 'Figtree_700Bold' : undefined,
    displayBold: Font.isLoaded('BricolageGrotesque_700Bold') ? 'BricolageGrotesque_700Bold' : undefined,
  };

  if (!sub) {
    return (
      <View style={{ flex: 1, backgroundColor: t.pageBg, paddingTop: insets.top }}>
        <Header title="Subscription" onBack={() => navigation.goBack()} />
      </View>
    );
  }

  const today = toDateString(new Date());
  const renewal = upcomingRenewal(sub, today);
  const active = isActive(sub);
  const account = accountLabel(sub.bankProfileId);
  const setReminder = (reminder: Reminder) => useSubscriptionStore.getState().update(sub.id, { reminder });
  const at = nextReminderAt(sub, new Date());
  const preview = at ? `You’ll get it on ${shortDate(toDateString(at))} at ${timeLabel(sub.reminder.time)}` : undefined;
  const detailRows: [string, string][] = [
    ['Billed', CYCLES.find((c) => c.id === sub.cycle)?.label ?? 'Monthly'],
    ['Paid from', account ?? 'Not set'],
    ['Added', sub.source === 'auto' ? 'Found in your payments' : 'By you'],
  ];

  return (
    <View style={{ flex: 1, backgroundColor: t.pageBg, paddingTop: insets.top }}>
      <Header
        title={sub.name}
        onBack={() => navigation.goBack()}
        right={<RoundButton icon="edit-2" label="Edit" onPress={() => navigation.navigate('SubscriptionEdit', { id: sub.id })} />}
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }}>
        <View style={s.hero}>
          <View style={s.heroRing} />
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text style={[s.heroAmount, t.heading]}>{rupees(sub.amount)}</Text>
            <Text style={{ color: '#B5CEC1', fontSize: 15, fontWeight: '600' }}>{PER[sub.cycle]}</Text>
          </View>
          {active ? (
            <View style={{ alignSelf: 'flex-start', marginTop: 10, height: 30, paddingHorizontal: 12, borderRadius: 999, backgroundColor: LIME, justifyContent: 'center' }}>
              <Text style={{ color: FOREST, fontSize: 13, fontWeight: '700' }}>
                Renews {shortDate(renewal)} · {inDays(daysUntil(renewal, today))}
              </Text>
            </View>
          ) : (
            <Text style={[s.heroSub, { marginTop: 10 }]}>Stopped</Text>
          )}
          <Text style={[s.heroSub, { marginTop: 12 }]}>
            {account ? `From ${account} · ` : ''}
            {rupees(monthlyAmount(sub) * 12)} a year
          </Text>
        </View>

        {active ? (
          <>
            <SectionTitle title="Reminder" />
            <ReminderEditor value={sub.reminder} onChange={setReminder} preview={preview} />
          </>
        ) : null}

        <SectionTitle title="Details" />
        <View style={[s.card, { backgroundColor: t.surface }]}>
          {detailRows.map(([k, v], i) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 52, borderBottomWidth: i < detailRows.length - 1 ? 1 : 0, borderBottomColor: t.divider }}>
              <Text style={{ fontSize: 14, color: t.muted }}>{k}</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>{v}</Text>
            </View>
          ))}
        </View>

        {payments.length > 0 ? (
          <>
            <SectionTitle title="Payments" />
            <View style={[s.card, { backgroundColor: t.surface }]}>
              {payments.map((p: any, i) => (
                <ActivityRow
                  key={p.id ?? i}
                  tx={p}
                  bank={p.bankProfileId ? bankById.get(p.bankProfileId) : undefined}
                  divider={i < payments.length - 1}
                  font={font}
                  meta={`${getCategory(p.category || 'miscellaneous').label} · ${new Date(Number(p.timestamp)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}
                  onPress={(tx) => navigation.navigate('TransactionDetail', { transaction: tx })}
                />
              ))}
            </View>
          </>
        ) : null}

        <View style={{ marginTop: 20, gap: 10 }}>
          <Pressable
            onPress={() => useSubscriptionStore.getState().update(sub.id, { stoppedAt: active ? Date.now() : undefined })}
            style={[s.bigButton, { borderWidth: 1, borderColor: t.line, backgroundColor: t.surface }]}
            accessibilityRole="button"
          >
            <Text style={[s.bigButtonText, { color: t.ink }]}>{active ? 'I stopped this subscription' : 'I’m paying for it again'}</Text>
          </Pressable>
          <Pressable
            onPress={() =>
              showGlobalConfirm({
                title: `Remove ${sub.name}?`,
                message: 'It leaves your list and its reminder stops. Your payments stay.',
                confirmText: 'Remove',
                cancelText: 'Cancel',
                isDestructive: true,
                icon: 'trash-2',
                onConfirm: () => {
                  useSubscriptionStore.getState().remove(sub.id);
                  navigation.goBack();
                },
              })
            }
            style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button"
          >
            <Text style={{ fontSize: 14, fontWeight: '700', color: t.isDark ? '#FF8A80' : '#B42318' }}>Remove from list</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
};

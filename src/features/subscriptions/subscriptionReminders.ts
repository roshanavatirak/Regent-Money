// src/features/subscriptions/subscriptionReminders.ts
//
// Each subscription's next reminder, scheduled on the phone ("Netflix renews in 3 days").
// Only the next one per subscription is scheduled; the app schedules the one after each time
// it opens or the list changes, so a reminder is never more than one renewal ahead.

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useBankStore } from '../../store';
import { useSubscriptionStore } from '../../store/subscriptionStore';
import { notificationService, NOTIFICATION_CHANNELS } from '../../services/notificationService';
import { nextReminderAt, reminderText, type Subscription } from './subscriptionModel';

const PREFIX = 'sub_reminder_';

/** "HDFC ••4821" for the account a subscription is paid from, or undefined. */
export function accountLabel(bankProfileId?: string | null): string | undefined {
  if (!bankProfileId) return undefined;
  const p: any = (useBankStore.getState().bankProfiles || []).find((b: any) => b.id === bankProfileId);
  if (!p) return undefined;
  const suffix = String(p.accountNumberSuffix ?? '').trim();
  return [p.bankName, suffix ? `••${suffix}` : ''].filter(Boolean).join(' ') || undefined;
}

let running: Promise<void> = Promise.resolve();

/** Cancels every subscription reminder and schedules each one's next. One at a time. */
export function syncSubscriptionReminders(subs: Subscription[] = useSubscriptionStore.getState().subscriptions): Promise<void> {
  running = running.then(() => doSync(subs)).catch(() => {});
  return running;
}

async function doSync(subs: Subscription[]): Promise<void> {
  if (Platform.OS === 'web') return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of scheduled) {
    if (n.identifier.startsWith(PREFIX)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  const now = new Date();
  for (const sub of subs) {
    const at = nextReminderAt(sub, now);
    if (!at) continue;
    const { title, body } = reminderText(sub, at, accountLabel(sub.bankProfileId));
    await notificationService.postNotification({
      title,
      body,
      identifier: `${PREFIX}${sub.id}`,
      data: { type: 'subscription_reminder', subscriptionId: sub.id },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: NOTIFICATION_CHANNELS.DAILY_ALERTS },
    });
  }
}

let started = false;

/** Call once when the app starts: schedules now, and again whenever the list changes. */
export function startSubscriptionReminders(): void {
  if (started) return;
  started = true;
  syncSubscriptionReminders();
  useSubscriptionStore.subscribe((state, prev) => {
    if (state.subscriptions !== prev.subscriptions) syncSubscriptionReminders(state.subscriptions);
  });
}

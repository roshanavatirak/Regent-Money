// Home's part of onboarding: starts the welcome tour when Home is ready, and picks the one
// "Start here" card a new user sees (or the SMS re-ask once they've typed a few payments).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { mmkvStorage } from '../../db/mmkv';
import { useBudgetStore } from '../../store';
import { useMoneyCycleStore } from '../../store/moneyCycleStore';
import { hasTourRecord, seenSteps, useTourStore } from './tourStore';
import { pickSteps, type TourContext } from './tourSchema';

/** Accounts this new get the tour and the Start here card by themselves. */
const NEW_ACCOUNT_DAYS = 30;
const TYPED_KEY = 'typed_payments_count_v1';
const SMS_ASKS_KEY = 'sms_reask_count_v1';
const SMS_ASK_AFTER = 3;
const SMS_ASK_MAX = 2;
const dismissKey = (userId: string, kind: string) => `start_here_dismissed_v1_${userId}_${kind}`;

const inr = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
const ts = (v: unknown) => (typeof v === 'number' ? v : new Date(v as any).getTime());

/** Call after a payment the user typed (not from SMS) is saved. */
export function countTypedPayment() {
  try {
    mmkvStorage.setNumber(TYPED_KEY, (mmkvStorage.getNumber(TYPED_KEY) || 0) + 1);
  } catch {}
}

export interface StartHereCard {
  kind: 'sms' | 'payment' | 'budget';
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
  onPress: () => void;
  onDismiss: () => void;
}

export function useHomeTour(input: {
  userId?: string;
  createdAt?: number;
  firstName?: string;
  ready: boolean;
  bankCount: number;
  smsOn: boolean;
  hasSpending: boolean;
  netWorth: number;
  spent: number;
  onAddPayment: () => void;
  onPlanBudget: () => void;
  onTurnOnSms: () => void;
}) {
  const { userId, createdAt, ready, bankCount, smsOn, hasSpending } = input;
  const config = useTourStore((s) => s.config);
  const replayRequested = useTourStore((s) => s.replayRequested);
  const planOn = useMoneyCycleStore((s) => !!s.salaryPlan?.active);
  const budgets = useBudgetStore((s) => s.budgets);
  const [dismissTick, setDismissTick] = useState(0);

  const isNewAccount = !!createdAt && Date.now() - Number(createdAt) < NEW_ACCOUNT_DAYS * 86_400_000;

  const ctx: TourContext = useMemo(
    () => ({ bankCount, smsOn, planOn, hasSpending, android: Platform.OS === 'android' }),
    [bankCount, smsOn, planOn, hasSpending],
  );

  const values = useMemo(
    () => ({
      netWorth: inr(input.netWorth),
      spent: inr(input.spent),
      bankCount: String(bankCount),
      firstName: input.firstName || '',
    }),
    [input.netWorth, input.spent, bankCount, input.firstName],
  );

  // Fresh steps from the server, once per launch
  useEffect(() => {
    useTourStore.getState().fetchConfig();
  }, []);

  // Start the tour when Home is on screen and ready: on request (Replay), or by itself for a
  // new account (or anyone who had it before, to see steps a new version added)
  useFocusEffect(
    useCallback(() => {
      if (!ready || !userId) return;
      const store = useTourStore.getState();
      const replay = store.replayRequested;
      if (!replay && !isNewAccount && !hasTourRecord(userId)) return;
      const steps = pickSteps(config.steps, ctx, seenSteps(userId), replay);
      if (steps.length === 0) {
        if (replay) store.clearReplay();
        return;
      }
      const id = setTimeout(() => {
        useTourStore.getState().clearReplay();
        useTourStore.getState().start(userId, steps);
      }, 900);
      return () => clearTimeout(id);
    }, [ready, userId, isNewAccount, config, ctx, replayRequested]),
  );

  // The one next step on Home
  const startHere: StartHereCard | null = useMemo(() => {
    if (!userId || !ready) return null;
    const dismissed = (kind: string) => {
      try {
        return !!mmkvStorage.getBoolean(dismissKey(userId, kind));
      } catch {
        return false;
      }
    };
    const dismiss = (kind: string) => () => {
      try {
        mmkvStorage.setBoolean(dismissKey(userId, kind), true);
        if (kind === 'sms') mmkvStorage.setNumber(SMS_ASKS_KEY, (mmkvStorage.getNumber(SMS_ASKS_KEY) || 0) + 1);
      } catch {}
      setDismissTick((t) => t + 1);
    };

    // Typed a few payments by hand: offer to let SMS do it (at most twice, ever)
    let typed = 0;
    let asks = 0;
    try {
      typed = mmkvStorage.getNumber(TYPED_KEY) || 0;
      asks = mmkvStorage.getNumber(SMS_ASKS_KEY) || 0;
    } catch {}
    if (Platform.OS === 'android' && !smsOn && typed >= SMS_ASK_AFTER && asks < SMS_ASK_MAX && !dismissed('sms')) {
      return {
        kind: 'sms',
        eyebrow: 'SAVE TIME',
        title: `You've added ${typed} payments by hand`,
        body: 'Want Regent to do it for you? Only bank alerts are read, on this phone.',
        cta: 'Turn on SMS',
        onPress: input.onTurnOnSms,
        onDismiss: dismiss('sms'),
      };
    }
    if (!isNewAccount) return null;

    if (!hasSpending) {
      if (dismissed('payment')) return null;
      return {
        kind: 'payment',
        eyebrow: 'START HERE · 1 MINUTE',
        title: 'Add your first payment',
        body: 'Type it, or hold Regent and just say it, like "200 on lunch".',
        cta: 'Add a payment',
        onPress: input.onAddPayment,
        onDismiss: dismiss('payment'),
      };
    }

    const now = Date.now();
    const hasMonthBudget = budgets.some(
      (b) => b.isOverall && (!b.periodType || b.periodType === 'monthly') && b.startDate != null && b.endDate != null && now >= ts(b.startDate) && now <= ts(b.endDate),
    );
    if (hasMonthBudget || dismissed('budget')) return null;
    const month = new Date().toLocaleDateString('en-IN', { month: 'long' });
    return {
      kind: 'budget',
      eyebrow: 'START HERE · 1 MINUTE',
      title: `Plan your ${month}`,
      body: `You've spent ${inr(input.spent)} so far. Pick how much you want to spend this month.`,
      cta: 'Set my budget',
      onPress: input.onPlanBudget,
      onDismiss: dismiss('budget'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, ready, smsOn, hasSpending, isNewAccount, budgets, input.spent, dismissTick]);

  return { startHere, values };
}

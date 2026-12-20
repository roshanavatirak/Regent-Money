// src/features/subscriptions/subscriptionModel.ts
//
// Subscriptions the user pays for (Netflix, gym, newspaper): what they cost a month, when each
// renews next, when to remind, and which past payments look like new ones ("Found in your
// payments"). Pure functions, so they're cheap to test; the store and screens use them.
//
// Dates are 'YYYY-MM-DD' calendar days in local time. Amounts are rupees.

import { detectRecurringBills, normalizeMerchant, type BillTx } from '../../utils/recurringBills';

export type BillingCycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface Reminder {
  on: boolean;
  /** 0 = on the renewal day. */
  daysBefore: number;
  /** 24-hour 'HH:MM'. */
  time: string;
}

export interface Subscription {
  id: string;
  name: string;
  amount: number;
  cycle: BillingCycle;
  /** The next day it renews. Moved on by a cycle once that day has passed. */
  nextRenewal: string;
  bankProfileId?: string | null;
  reminder: Reminder;
  /** 'auto': added from "Found in your payments"; 'manual': the user typed it. */
  source: 'auto' | 'manual';
  /** Normalised merchant its payments carry ("netflix com"), for its payment history. */
  matchKey?: string;
  /** When the user said they stopped it. Stopped ones leave the totals and get no reminder. */
  stoppedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_REMINDER: Reminder = { on: true, daysBefore: 1, time: '09:00' };
export const DAY_PRESETS = [0, 1, 3, 7];
export const TIME_PRESETS = ['09:00', '13:00', '19:00'];
export const CYCLES: { id: BillingCycle; label: string; perMonth: number }[] = [
  { id: 'weekly', label: 'Weekly', perMonth: 52 / 12 },
  { id: 'monthly', label: 'Monthly', perMonth: 1 },
  { id: 'quarterly', label: 'Every 3 months', perMonth: 1 / 3 },
  { id: 'yearly', label: 'Yearly', perMonth: 1 / 12 },
];

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

export const toDateString = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromDateString = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

/** The date `n` cycles after `date`. A monthly one on the 31st renews on the last day of short months. */
export function addCycles(date: string, cycle: BillingCycle, n = 1): string {
  const d = fromDateString(date);
  if (cycle === 'weekly') return toDateString(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * n));
  const months = cycle === 'monthly' ? n : cycle === 'quarterly' ? 3 * n : 12 * n;
  const day = fromDateString(date).getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return toDateString(new Date(target.getFullYear(), target.getMonth(), Math.min(day, last)));
}

/** The renewal on or after `today`: a date that has passed moves on by whole cycles. */
export function upcomingRenewal(sub: Pick<Subscription, 'nextRenewal' | 'cycle'>, today: string): string {
  let next = sub.nextRenewal;
  for (let i = 0; i < 1000 && next < today; i++) next = addCycles(sub.nextRenewal, sub.cycle, i + 1);
  return next;
}

export const isActive = (s: Subscription) => !s.stoppedAt;

export const monthlyAmount = (s: Pick<Subscription, 'amount' | 'cycle'>) =>
  s.amount * (CYCLES.find((c) => c.id === s.cycle)?.perMonth ?? 1);

/** What the active ones cost: a month, a year, and how many. */
export function subscriptionTotals(subs: Subscription[]): { monthly: number; yearly: number; count: number } {
  const active = subs.filter(isActive);
  const monthly = active.reduce((sum, s) => sum + monthlyAmount(s), 0);
  return { monthly: Math.round(monthly), yearly: Math.round(monthly * 12), count: active.length };
}

/** Days from `today` to `date` (0 = today). */
export const daysUntil = (date: string, today: string) =>
  Math.round((fromDateString(date).getTime() - fromDateString(today).getTime()) / DAY_MS);

/** "Tue, 22 Dec". */
export const shortDate = (date: string) =>
  fromDateString(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

/** "today" / "tomorrow" / "in 3 days". */
export function inDays(n: number): string {
  if (n <= 0) return 'today';
  if (n === 1) return 'tomorrow';
  return `in ${n} days`;
}

/** '09:00' → '9:00 AM'. */
export function timeLabel(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const hour = ((h + 11) % 12) + 1;
  return `${hour}:${pad(m || 0)} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "3 days before" / "1 day before" / "On the day" / "Off". */
export function reminderLabel(r: Reminder): string {
  if (!r.on) return 'Off';
  if (r.daysBefore === 0) return 'On the day';
  return `${r.daysBefore} day${r.daysBefore === 1 ? '' : 's'} before`;
}

/**
 * When the next reminder goes off: `daysBefore` the upcoming renewal at `time`. One already
 * past (the renewal is closer than daysBefore) moves to the renewal after. Null when off or stopped.
 */
export function nextReminderAt(sub: Subscription, now: Date): Date | null {
  if (!sub.reminder.on || !isActive(sub)) return null;
  const [h, m] = sub.reminder.time.split(':').map(Number);
  let renewal = upcomingRenewal(sub, toDateString(now));
  for (let i = 0; i < 3; i++) {
    const day = fromDateString(renewal);
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate() - sub.reminder.daysBefore, h || 0, m || 0);
    if (at.getTime() > now.getTime()) return at;
    renewal = addCycles(renewal, sub.cycle);
  }
  return null;
}

/** The reminder's words: "Netflix renews in 3 days" / "₹649 from HDFC ••4821 on Tue, 22 Dec". */
export function reminderText(sub: Subscription, at: Date, accountLabel?: string): { title: string; body: string } {
  const renewal = upcomingRenewal(sub, toDateString(at));
  const when = inDays(daysUntil(renewal, toDateString(at)));
  const money = `₹${Math.round(sub.amount).toLocaleString('en-IN')}`;
  return {
    title: `${sub.name} renews ${when}`,
    body: `${money}${accountLabel ? ` from ${accountLabel}` : ''} on ${shortDate(renewal)}`,
  };
}

export interface FoundSubscription {
  key: string;
  name: string;
  amount: number;
  /** Months it was paid in, newest last: "Paid 14 Oct, 14 Nov, 14 Dec". */
  paidOn: number[];
  nextRenewal: string;
  bankProfileId: string | null;
}

const SUBSCRIPTION_TAG = /^(subscriptions?|ott|streaming)$/;

/**
 * Subscriptions in past payments the user hasn't added or turned down: the same merchant
 * about once a month, either tagged Subscriptions or a known service (Netflix, Spotify…).
 */
export function findSubscriptions(
  txs: BillTx[],
  subs: Subscription[],
  dismissed: string[],
  now: number = Date.now(),
): FoundSubscription[] {
  const known = new Set([...dismissed, ...subs.map((s) => s.matchKey || normalizeMerchant(s.name))]);
  const out: FoundSubscription[] = [];
  for (const bill of detectRecurringBills(txs, now)) {
    if (bill.kind !== 'subscription' && !SUBSCRIPTION_TAG.test(bill.category)) continue;
    if (known.has(bill.key)) continue;
    const paidOn = txs
      .filter((t) => !t.isDeleted && (!t.type || t.type === 'debit') && normalizeMerchant(t.merchant || '') === bill.key)
      .map((t) => Number(t.timestamp))
      .filter((ts) => ts <= now)
      .sort((a, b) => a - b)
      .slice(-3);
    const last = new Date(bill.lastPaidAt);
    out.push({
      key: bill.key,
      name: bill.merchant,
      amount: bill.amount,
      paidOn,
      nextRenewal: upcomingRenewal({ nextRenewal: toDateString(last), cycle: 'monthly' }, toDateString(new Date(now + DAY_MS))),
      bankProfileId: bill.bankProfileId,
    });
  }
  return out;
}

/** Past payments of a subscription, newest first: by its merchant, else by its name. */
export function paymentsOf<T extends BillTx>(sub: Subscription, txs: T[]): T[] {
  const key = sub.matchKey || normalizeMerchant(sub.name);
  if (key.length < 3) return [];
  return txs
    .filter((t) => {
      if (!t || t.isDeleted || (t.type && t.type !== 'debit')) return false;
      const m = normalizeMerchant(t.merchant || '');
      return sub.matchKey ? m === key : m === key || m.split(' ').includes(key) || m.startsWith(`${key} `);
    })
    .sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
}

/** "Netflix" from "NETFLIX COM": a tidier name for one found in payments. */
export function niceServiceName(merchant: string): string {
  const t = merchant.trim().replace(/[.\s](com|in|net)\b/gi, '').replace(/\s+/g, ' ').trim();
  if (t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

// The user's subscriptions (Netflix, gym…) with their reminder settings, and the merchants
// they said aren't subscriptions. Stored as bounded JSON text on core.users.subscriptions_data
// so the list follows the user to a new phone. The phone schedules the reminders itself.

export interface SubscriptionData {
  id: string;
  name: string;
  amount: number;
  cycle: 'weekly' | 'monthly' | 'quarterly' | 'yearly';
  /** 'YYYY-MM-DD'. */
  nextRenewal: string;
  bankProfileId: string | null;
  reminder: { on: boolean; daysBefore: number; time: string };
  source: 'auto' | 'manual';
  matchKey?: string;
  stoppedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface SubscriptionsData {
  subscriptions: SubscriptionData[];
  dismissed: string[];
  updatedAt: number;
}

const MAX_SUBS = 100;
const MAX_DISMISSED = 200;
const CYCLES = new Set(['weekly', 'monthly', 'quarterly', 'yearly']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const text = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';
const num = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? v : NaN;
const time = (v: unknown) => {
  const n = num(v);
  return n > 0 ? Math.round(n) : 0;
};

function cleanSubscription(v: unknown): SubscriptionData | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = text(o.id, 80);
  const name = text(o.name, 60);
  const amount = num(o.amount);
  const nextRenewal = text(o.nextRenewal, 10);
  if (
    !id ||
    !name ||
    !(amount > 0) ||
    amount > 10_000_000 ||
    !DATE.test(nextRenewal)
  )
    return null;
  const cycle = CYCLES.has(o.cycle as string)
    ? (o.cycle as SubscriptionData['cycle'])
    : 'monthly';
  const r = (
    o.reminder && typeof o.reminder === 'object' ? o.reminder : {}
  ) as Record<string, unknown>;
  const days = num(r.daysBefore);
  const out: SubscriptionData = {
    id,
    name,
    amount: Math.round(amount * 100) / 100,
    cycle,
    nextRenewal,
    bankProfileId: text(o.bankProfileId, 80) || null,
    reminder: {
      on: r.on !== false,
      daysBefore: days >= 0 && days <= 30 ? Math.round(days) : 1,
      time: TIME.test(text(r.time, 5)) ? text(r.time, 5) : '09:00',
    },
    source: o.source === 'auto' ? 'auto' : 'manual',
    createdAt: time(o.createdAt),
    updatedAt: time(o.updatedAt),
  };
  const matchKey = text(o.matchKey, 80);
  if (matchKey) out.matchKey = matchKey;
  const stoppedAt = time(o.stoppedAt);
  if (stoppedAt) out.stoppedAt = stoppedAt;
  return out;
}

/** The phone's copy, checked and bounded; null when it isn't one. */
export function cleanSubscriptionsData(
  input: unknown,
): SubscriptionsData | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  const updatedAt = time(o.updatedAt);
  if (!updatedAt || !Array.isArray(o.subscriptions)) return null;
  const seen = new Set<string>();
  const subscriptions: SubscriptionData[] = [];
  for (const raw of o.subscriptions.slice(0, MAX_SUBS * 2)) {
    const sub = cleanSubscription(raw);
    if (!sub || seen.has(sub.id)) continue;
    seen.add(sub.id);
    subscriptions.push(sub);
    if (subscriptions.length >= MAX_SUBS) break;
  }
  const dismissed = Array.isArray(o.dismissed)
    ? [...new Set(o.dismissed.map((d) => text(d, 80)).filter(Boolean))].slice(
        0,
        MAX_DISMISSED,
      )
    : [];
  return { subscriptions, dismissed, updatedAt };
}

export function parseSubscriptionsData(
  stored: string | null | undefined,
): SubscriptionsData | null {
  if (!stored) return null;
  try {
    return cleanSubscriptionsData(JSON.parse(stored));
  } catch {
    return null;
  }
}

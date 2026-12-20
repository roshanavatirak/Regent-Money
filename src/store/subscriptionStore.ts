// src/store/subscriptionStore.ts
//
// The user's subscriptions and the ones they said aren't subscriptions ("Not a subscription"
// on Found in your payments). Kept on the phone in MMKV. Reminders follow every change
// (see features/subscriptions/subscriptionReminders). The list syncs with the profile on the
// server (hooks/useSubscriptionSync): the newer copy wins, by `updatedAt`.

import { create } from 'zustand';
import { mmkvStorage } from '../db/mmkv';
import type { Subscription } from '../features/subscriptions/subscriptionModel';

const SUBS_KEY = 'cache_subscriptions';
const DISMISSED_KEY = 'cache_subscriptions_dismissed';
const UPDATED_KEY = 'cache_subscriptions_updated_at';

const load = <T,>(key: string, fallback: T): T => {
  try {
    return mmkvStorage.getObject<T>(key) ?? fallback;
  } catch {
    return fallback;
  }
};

interface SubscriptionState {
  subscriptions: Subscription[];
  /** Merchant keys the user turned down: never offered again. */
  dismissed: string[];
  /** When this phone last changed the list (0 = never). */
  updatedAt: number;
  /** The server's copy, taken when it is newer than this phone's. */
  hydrate: (data: { subscriptions: Subscription[]; dismissed: string[]; updatedAt: number }) => void;
  add: (sub: Omit<Subscription, 'id' | 'createdAt' | 'updatedAt'>) => Subscription;
  update: (id: string, changes: Partial<Subscription>) => void;
  remove: (id: string) => void;
  dismiss: (key: string) => void;
  reset: () => void;
}

export const useSubscriptionStore = create<SubscriptionState>((set, get) => {
  const stamp = () => {
    const updatedAt = Math.max(Date.now(), get().updatedAt + 1);
    mmkvStorage.setNumber(UPDATED_KEY, updatedAt);
    return updatedAt;
  };
  const save = (subscriptions: Subscription[]) => {
    mmkvStorage.setObject(SUBS_KEY, subscriptions);
    set({ subscriptions, updatedAt: stamp() });
  };
  const subscriptions = load<Subscription[]>(SUBS_KEY, []);
  const dismissed = load<string[]>(DISMISSED_KEY, []);
  return {
    subscriptions,
    dismissed,
    // A list saved before syncing existed has no stamp: 1 sends it once, and any server copy beats it
    updatedAt: mmkvStorage.getNumber(UPDATED_KEY) || (subscriptions.length || dismissed.length ? 1 : 0),

    hydrate: (data) => {
      if (!data || data.updatedAt <= get().updatedAt) return;
      mmkvStorage.setObject(SUBS_KEY, data.subscriptions);
      mmkvStorage.setObject(DISMISSED_KEY, data.dismissed);
      mmkvStorage.setNumber(UPDATED_KEY, data.updatedAt);
      set({ subscriptions: data.subscriptions, dismissed: data.dismissed, updatedAt: data.updatedAt });
    },

    add: (data) => {
      const now = Date.now();
      const sub: Subscription = { ...data, id: `sub_${now}_${Math.random().toString(36).slice(2, 7)}`, createdAt: now, updatedAt: now };
      save([...get().subscriptions, sub]);
      return sub;
    },

    update: (id, changes) =>
      save(get().subscriptions.map((s) => (s.id === id ? { ...s, ...changes, updatedAt: Date.now() } : s))),

    remove: (id) => save(get().subscriptions.filter((s) => s.id !== id)),

    dismiss: (key) => {
      const dismissed = [...new Set([...get().dismissed, key])];
      mmkvStorage.setObject(DISMISSED_KEY, dismissed);
      set({ dismissed, updatedAt: stamp() });
    },

    reset: () => {
      mmkvStorage.setObject(SUBS_KEY, []);
      mmkvStorage.setObject(DISMISSED_KEY, []);
      mmkvStorage.setNumber(UPDATED_KEY, 0);
      set({ subscriptions: [], dismissed: [], updatedAt: 0 });
    },
  };
});

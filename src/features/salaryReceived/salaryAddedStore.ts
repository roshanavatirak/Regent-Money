// The salary added today from the home "Salary received? Add it" sheet, so the home card can
// say "Salary ₹57,000 added to Cash · Undo" until midnight. Kept on the phone (survives the app
// being closed); the income entry itself is a normal synced transaction.

import { create } from 'zustand';
import { mmkvStorage } from '../../db/mmkv';

const KEY = 'salary_added_today';

export interface SalaryAdded {
  /** Income entry id, used by Undo. */
  id: string;
  /** When it was added (not the entry's date, which may be yesterday). */
  at: number;
  amount: number;
  bankProfileId: string;
  accountName: string;
}

interface SalaryAddedState {
  added: SalaryAdded | null;
  setAdded: (a: SalaryAdded) => void;
  clear: () => void;
}

const load = (): SalaryAdded | null => {
  try {
    return mmkvStorage.getObject<SalaryAdded>(KEY) ?? null;
  } catch {
    return null;
  }
};

export const useSalaryAddedStore = create<SalaryAddedState>((set) => ({
  added: load(),
  setAdded: (a) => {
    try {
      mmkvStorage.setObject(KEY, a);
    } catch {}
    set({ added: a });
  },
  clear: () => {
    try {
      mmkvStorage.delete(KEY);
    } catch {}
    set({ added: null });
  },
}));

/** The salary added today, or null once the day is over. */
export function addedToday(a: SalaryAdded | null, now: number = Date.now()): SalaryAdded | null {
  if (!a) return null;
  return new Date(a.at).toDateString() === new Date(now).toDateString() ? a : null;
}

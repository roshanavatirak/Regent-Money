// How often the person picked each category for a merchant on the voice review screen:
// { "swiggy": { "food": 4, "groceries": 1 } }. The category engine's second source, after saved
// rules ("You picked Food for Swiggy before"). Kept on this phone only: a correction that should
// hold everywhere becomes a synced "Always tag" rule instead.

import { mmkvStorage } from '../db/mmkv';
import { merchantKey } from './categoryEngine';

const HISTORY_KEY = 'merchant_category_history_v1';
const MAX_MERCHANTS = 300;
/** Counts stop growing here, so a new habit can overtake an old one. */
const MAX_COUNT = 20;

type History = Record<string, Record<string, number>>;

const read = (): History => {
  try {
    return mmkvStorage.getObject<History>(HISTORY_KEY) || {};
  } catch {
    return {};
  }
};

/** Every merchant's counts. */
export const getCategoryHistory = (): History => read();

/** One more save of `category` for this merchant. The picked category's count grows, the others fade. */
export function recordCategoryChoice(merchant: string, category: string) {
  const k = merchantKey(merchant);
  if (!k || !category) return;
  const history = read();
  const counts = history[k] ?? {};
  for (const c of Object.keys(counts)) if (c !== category) counts[c] = Math.max(0, counts[c] - 1);
  counts[category] = Math.min(MAX_COUNT, (counts[category] ?? 0) + 1);
  for (const c of Object.keys(counts)) if (counts[c] === 0) delete counts[c];
  delete history[k];
  history[k] = counts;
  const entries = Object.entries(history);
  try {
    mmkvStorage.setObject(HISTORY_KEY, Object.fromEntries(entries.slice(Math.max(0, entries.length - MAX_MERCHANTS))));
  } catch {
    // Storage unavailable: nothing lost but this count
  }
}

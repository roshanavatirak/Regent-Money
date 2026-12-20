// src/features/subscriptions/subscriptionSuggestions.ts
//
// Names offered while the user types a subscription's name. Pure, so tests can run it.
// Logos come from constants/brandMatch through MerchantLogo, so a name here shows its brand's
// logo when that brand is known; any other gets a tag-style icon from serviceIconFor.

import type { CategoryIconName } from '../../constants/categories';

export const SUBSCRIPTION_NAMES = [
  'Netflix',
  'Spotify',
  'Amazon Prime',
  'JioHotstar',
  'YouTube Premium',
  'SonyLIV',
  'ZEE5',
  'Apple Music',
  'Apple iCloud+',
  'Google One',
  'Google Play Pass',
  'ChatGPT Plus',
  'Claude Pro',
  'Canva Pro',
  'LinkedIn Premium',
  'Microsoft 365',
  'Swiggy One',
  'Zomato Gold',
  'Jio recharge',
  'Airtel recharge',
  'Vi recharge',
  'Internet / Wi-Fi',
  'Gym',
  'Newspaper',
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Up to `limit` names for what was typed: names starting with it first, then names with a word
 * starting with it, then names containing it. Empty for an empty query.
 */
export function suggestSubscriptionNames(query: string, limit = 5, names: string[] = SUBSCRIPTION_NAMES): string[] {
  const q = norm(query);
  if (!q) return [];
  const rank = (name: string): number => {
    if (norm(name).startsWith(q)) return 0;
    if (name.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 1;
    if (norm(name).includes(q)) return 2;
    return -1;
  };
  return names
    .map((name, i) => ({ name, i, r: rank(name) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.name);
}

/** True when the typed text already is one of the names (so no "Use …" row is needed). */
export const isKnownName = (query: string, names: string[] = SUBSCRIPTION_NAMES) =>
  names.some((n) => n.toLowerCase() === query.trim().toLowerCase());

/** Tag colours and glyph for a subscription with no brand logo. */
export type ServiceIcon = { category: string; icon: CategoryIconName };

const SERVICE_ICONS: { words: RegExp; icon: ServiceIcon }[] = [
  { words: /wi-?fi|internet|broadband|fiber|fibre|act fibernet|hathway/i, icon: { category: 'bills', icon: 'wifi' } },
  { words: /gym|fitness|yoga|\bcult\b/i, icon: { category: 'fitness', icon: 'dumbbell' } },
  { words: /newspaper|\bnews|magazine|\btimes\b/i, icon: { category: 'bills', icon: 'newspaper-variant-outline' } },
  { words: /music|gaana|wynk|saavn/i, icon: { category: 'entertainment', icon: 'music-note' } },
  { words: /icloud|cloud|storage|drive|dropbox/i, icon: { category: 'subscriptions', icon: 'cloud-outline' } },
  { words: /dth|tata play|dish tv|cable|\btv\b/i, icon: { category: 'recharge', icon: 'television-classic' } },
  { words: /electric|\bpower\b|\bwater\b|\bgas\b/i, icon: { category: 'utilities', icon: 'lightning-bolt-outline' } },
  { words: /milk|dairy/i, icon: { category: 'groceries', icon: 'cup-outline' } },
  { words: /insurance|policy/i, icon: { category: 'insurance', icon: 'shield-check-outline' } },
  { words: /\brent\b|maintenance|society/i, icon: { category: 'rent', icon: 'home-outline' } },
];

/** The tag icon to show for a subscription name; the plain Subscriptions one when nothing fits. */
export function serviceIconFor(name: string): ServiceIcon {
  return SERVICE_ICONS.find((s) => s.words.test(name))?.icon ?? { category: 'subscriptions', icon: 'autorenew' };
}

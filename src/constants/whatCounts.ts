// What Settings › What counts lets the user switch off, and what it never does.
// Kept free of React Native imports so plain Node tests can load it.

import { getCategory } from './categories';

export interface WhatCountsItem {
  id: string;
  title: string;
  subtitle?: string;
}

/** Built-in tags people disagree about: each can be left out of Money in / Money out. */
export const SWITCHABLE_MONEY_OUT: WhatCountsItem[] = [
  { id: 'investment', title: 'Investments', subtitle: 'SIP, mutual funds, FD, stocks' },
  { id: 'emi_loans', title: 'EMI & loans', subtitle: 'Loan and card EMIs' },
];
export const SWITCHABLE_MONEY_IN: WhatCountsItem[] = [
  { id: 'cashback', title: 'Cashback', subtitle: 'Rewards from cards and apps' },
  { id: 'interest', title: 'Interest', subtitle: 'From savings and FDs' },
];

/** Always left out (or, for Refund, taken off Money out); shown locked with the reason. */
export const NEVER_COUNTED: WhatCountsItem[] = [
  { id: 'self_transfer', title: 'Self transfer', subtitle: 'Your own money moving' },
  { id: 'card_bill', title: 'Card bill', subtitle: 'Purchases were counted when you paid' },
  { id: 'cash_withdrawals', title: 'Cash withdrawal', subtitle: 'Counted when you spend the cash' },
  { id: 'peer', title: 'Borrow & Lend', subtitle: 'Tracked on its own screen' },
  { id: 'refund', title: 'Refund', subtitle: 'Takes the amount off Money out' },
];

export interface PlacedTag extends WhatCountsItem {
  /** Payments (money out) and credits (money in) tagged with it. */
  outCount: number;
  inCount: number;
}

/**
 * Where each of the user's own tags shows on What counts, from the payments it's on: Money out
 * when used mostly on money going out, Money in when mostly on money coming in, Not used yet
 * when on nothing. A tag on both goes where it's used more (a tie: Money out).
 */
export function placeOwnTags(
  tags: WhatCountsItem[],
  debits: { category?: string | null; isDeleted?: boolean }[],
  credits: { category?: string | null; isDeleted?: boolean }[],
): { out: PlacedTag[]; in: PlacedTag[]; unused: PlacedTag[] } {
  const ids = new Set(tags.map((t) => t.id));
  const tally = (rows: { category?: string | null; isDeleted?: boolean }[]) => {
    const m = new Map<string, number>();
    for (const r of rows) {
      if (!r || r.isDeleted || !r.category) continue;
      const id = getCategory(r.category).id;
      if (ids.has(id)) m.set(id, (m.get(id) ?? 0) + 1);
    }
    return m;
  };
  const outs = tally(debits);
  const ins = tally(credits);
  const placed = { out: [] as PlacedTag[], in: [] as PlacedTag[], unused: [] as PlacedTag[] };
  for (const t of tags) {
    const p: PlacedTag = { ...t, outCount: outs.get(t.id) ?? 0, inCount: ins.get(t.id) ?? 0 };
    if (p.outCount === 0 && p.inCount === 0) placed.unused.push(p);
    else if (p.inCount > p.outCount) placed.in.push(p);
    else placed.out.push(p);
  }
  return placed;
}

/** "3 payments", "1 payment" for a tag's row. */
export const paymentCount = (n: number): string => `${n} payment${n === 1 ? '' : 's'}`;

/**
 * The user's own tags (made when tagging a payment, or as a budget category), once each, by
 * the id payments are stored under. Names that are really built-in tags are left out.
 */
export function ownTags(
  customTagNames: string[],
  budgetCategories: { id: string; label: string }[] = [],
): WhatCountsItem[] {
  const seen = new Set<string>();
  const out: WhatCountsItem[] = [];
  const add = (key: string, label: string) => {
    const c = getCategory(key);
    if (!c.isCustom || !c.id || seen.has(c.id)) return;
    seen.add(c.id);
    out.push({ id: c.id, title: label.trim() || c.label });
  };
  customTagNames.forEach((name) => add(name, name));
  budgetCategories.forEach((b) => add(b.id, b.label));
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

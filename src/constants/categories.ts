// src/constants/categories.ts
//
// The ONE place that defines every transaction category in Regent Money:
// its label, icon, colour family and the old names it should also match.
// Use getCategory(anyKey) everywhere instead of hard-coding icons or colours.

// Type only (icon names), so this file loads in plain Node tests too
import type { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  CARD_BILL_ALIASES,
  CARD_BILL_ID,
  CASH_WITHDRAWAL_ALIASES,
  CASH_WITHDRAWAL_ID,
  REFUND_ALIASES,
  REFUND_ID,
} from './nonSpendingCategories';

export type CategoryIconName = keyof typeof MaterialCommunityIcons.glyphMap;

export type CategoryFamily =
  | 'dining'
  | 'lifestyle'
  | 'essentials'
  | 'mobility'
  | 'bills'
  | 'care'
  | 'money'
  | 'peer_lend'
  | 'peer_borrow'
  | 'other';

export type CategoryGroup = 'spending' | 'billsCare' | 'money' | 'other';

export interface FamilyStyle {
  /** Solid tile background */
  color: string;
  /** Glyph colour on the solid tile */
  glyph: string;
  /** Soft variant (list rows): tinted background + coloured glyph */
  softBgLight: string;
  softFgLight: string;
  softBgDark: string;
  softFgDark: string;
  /** Colour for charts, legends and progress bars */
  chart: string;
}

export const CATEGORY_FAMILIES: Record<CategoryFamily, FamilyStyle> = {
  dining: {
    color: '#E8590C', glyph: '#FFFFFF',
    softBgLight: '#FFE8D9', softFgLight: '#B23F00',
    softBgDark: 'rgba(232, 89, 12, 0.2)', softFgDark: '#FFA46B',
    chart: '#F76707',
  },
  lifestyle: {
    color: '#C2255C', glyph: '#FFFFFF',
    softBgLight: '#FCE4EE', softFgLight: '#A61E4D',
    softBgDark: 'rgba(194, 37, 92, 0.22)', softFgDark: '#F783AC',
    chart: '#D6336C',
  },
  essentials: {
    color: '#2B8A3E', glyph: '#FFFFFF',
    softBgLight: '#E1F5E6', softFgLight: '#1F6F31',
    softBgDark: 'rgba(43, 138, 62, 0.24)', softFgDark: '#8CE99A',
    chart: '#37B24D',
  },
  mobility: {
    color: '#1971C2', glyph: '#FFFFFF',
    softBgLight: '#E0EEFC', softFgLight: '#1864AB',
    softBgDark: 'rgba(25, 113, 194, 0.24)', softFgDark: '#74C0FC',
    chart: '#1C7ED6',
  },
  bills: {
    color: '#6741D9', glyph: '#FFFFFF',
    softBgLight: '#ECE6FF', softFgLight: '#5F3DC4',
    softBgDark: 'rgba(103, 65, 217, 0.26)', softFgDark: '#B197FC',
    chart: '#7048E8',
  },
  care: {
    color: '#E03131', glyph: '#FFFFFF',
    softBgLight: '#FFE3E3', softFgLight: '#C92A2A',
    softBgDark: 'rgba(224, 49, 49, 0.22)', softFgDark: '#FFA8A8',
    chart: '#F03E3E',
  },
  money: {
    color: '#0B3D2C', glyph: '#B8F36B',
    softBgLight: '#E3F2E8', softFgLight: '#0B3D2C',
    softBgDark: 'rgba(184, 243, 107, 0.14)', softFgDark: '#B8F36B',
    chart: '#16A34A',
  },
  peer_lend: {
    color: '#0891B2', glyph: '#FFFFFF',
    softBgLight: '#E0F7FA', softFgLight: '#0E7490',
    softBgDark: 'rgba(8, 145, 178, 0.22)', softFgDark: '#38BDF8',
    chart: '#0891B2',
  },
  peer_borrow: {
    color: '#EA580C', glyph: '#FFFFFF',
    softBgLight: '#FFF7ED', softFgLight: '#C2410C',
    softBgDark: 'rgba(234, 88, 12, 0.22)', softFgDark: '#FB923C',
    chart: '#EA580C',
  },
  other: {
    color: '#495057', glyph: '#FFFFFF',
    softBgLight: '#EEF0F2', softFgLight: '#343A40',
    softBgDark: 'rgba(255, 255, 255, 0.08)', softFgDark: '#CED4DA',
    chart: '#868E96',
  },
};

export interface CategoryDef {
  id: string;
  label: string;
  family: CategoryFamily;
  group: CategoryGroup;
  icon: CategoryIconName;
  /** Other names this category is stored under (old tags, bank SMS words, etc.) */
  aliases?: string[];
}

export const CATEGORIES: CategoryDef[] = [
  // Spending
  { id: 'food', label: 'Food', family: 'dining', group: 'spending', icon: 'silverware-fork-knife', aliases: ['dining', 'restaurant', 'restaurants', 'food_and_dining'] },
  { id: 'shopping', label: 'Shopping', family: 'lifestyle', group: 'spending', icon: 'shopping-outline', aliases: ['clothing', 'apparel'] },
  { id: 'entertainment', label: 'Entertainment', family: 'lifestyle', group: 'spending', icon: 'ticket-outline', aliases: ['movies'] },
  { id: 'personal', label: 'Personal', family: 'lifestyle', group: 'spending', icon: 'account-outline', aliases: ['personal_care', 'grooming'] },
  { id: 'groceries', label: 'Groceries', family: 'essentials', group: 'spending', icon: 'cart-outline', aliases: ['grocery', 'supermarket'] },
  { id: 'rent', label: 'Rent', family: 'essentials', group: 'spending', icon: 'home-outline', aliases: ['housing', 'home'] },
  { id: 'utilities', label: 'Utilities', family: 'essentials', group: 'spending', icon: 'lightning-bolt-outline', aliases: ['electricity', 'water', 'gas'] },
  { id: 'travel', label: 'Travel', family: 'mobility', group: 'spending', icon: 'airplane', aliases: ['flight', 'flights', 'hotel'] },
  { id: 'fuel', label: 'Fuel', family: 'mobility', group: 'spending', icon: 'gas-station-outline', aliases: ['petrol', 'diesel'] },
  { id: 'transport', label: 'Transport', family: 'mobility', group: 'spending', icon: 'car-outline', aliases: ['cab', 'taxi', 'metro', 'commute'] },
  { id: 'subscriptions', label: 'Subscriptions', family: 'lifestyle', group: 'spending', icon: 'autorenew', aliases: ['subscription', 'ott', 'streaming'] },
  { id: 'household_help', label: 'Household help', family: 'essentials', group: 'spending', icon: 'broom', aliases: ['maid', 'domestic_help', 'house_help', 'cook', 'driver'] },
  { id: 'fitness', label: 'Fitness', family: 'lifestyle', group: 'spending', icon: 'dumbbell', aliases: ['gym', 'sports', 'yoga'] },
  { id: 'festivals', label: 'Festivals', family: 'dining', group: 'spending', icon: 'star-four-points-outline', aliases: ['festival', 'festive'] },
  { id: 'business_expense', label: 'Business expense', family: 'mobility', group: 'spending', icon: 'store-outline', aliases: ['business', 'work_expense', 'office'] },

  // Bills and care
  { id: 'bills', label: 'Bills', family: 'bills', group: 'billsCare', icon: 'receipt-text-outline', aliases: ['bill_payments', 'bill_payment', 'bill'] },
  { id: 'recharge', label: 'Recharge', family: 'bills', group: 'billsCare', icon: 'cellphone', aliases: ['mobile', 'dth'] },
  { id: 'services', label: 'Services', family: 'bills', group: 'billsCare', icon: 'wrench-outline', aliases: ['service', 'repairs'] },
  { id: 'medical', label: 'Medical', family: 'care', group: 'billsCare', icon: 'medical-bag', aliases: ['health', 'pharmacy', 'hospital'] },
  { id: 'education', label: 'Education', family: 'care', group: 'billsCare', icon: 'school-outline', aliases: ['fees', 'courses'] },
  { id: 'donation', label: 'Donation', family: 'care', group: 'billsCare', icon: 'hand-heart-outline', aliases: ['charity'] },
  { id: 'gifts', label: 'Gifts', family: 'care', group: 'billsCare', icon: 'gift-outline', aliases: ['gift', 'shagun'] },
  { id: 'family_support', label: 'Family support', family: 'care', group: 'billsCare', icon: 'account-group-outline', aliases: ['family', 'parents'] },

  // Money
  { id: 'salary', label: 'Salary', family: 'money', group: 'money', icon: 'briefcase-outline', aliases: ['payroll', 'salaries'] },
  { id: 'money_received', label: 'Money in', family: 'money', group: 'money', icon: 'arrow-collapse-down', aliases: ['income', 'money', 'received', 'credit', 'inward', 'direct_credit', 'other_income'] },
  { id: 'money_transfer', label: 'Sent', family: 'money', group: 'money', icon: 'arrow-right', aliases: ['transfer', 'sent', 'p2p'] },
  { id: 'self_transfer', label: 'Self transfer', family: 'money', group: 'money', icon: 'swap-horizontal', aliases: ['own_account'] },
  { id: 'investment', label: 'Investment', family: 'money', group: 'money', icon: 'chart-line', aliases: ['investments', 'mutual_funds', 'stocks', 'sip'] },
  { id: 'interest', label: 'Interest', family: 'money', group: 'money', icon: 'percent-outline' },
  { id: 'cashback', label: 'Cashback', family: 'money', group: 'money', icon: 'gift-outline', aliases: ['rewards', 'reward'] },
  // A refund takes its amount off Money out instead of adding to Money in: see nonSpendingCategories.ts
  { id: REFUND_ID, label: 'Refund', family: 'money', group: 'money', icon: 'cash-refund', aliases: REFUND_ALIASES },
  { id: 'insurance', label: 'Insurance', family: 'money', group: 'money', icon: 'shield-check-outline' },
  { id: 'financial_services', label: 'Finance', family: 'money', group: 'money', icon: 'bank-outline', aliases: ['financial'] },
  // Cash withdrawal and Card bill are money moved, not spent: see nonSpendingCategories.ts
  { id: CASH_WITHDRAWAL_ID, label: 'Cash withdrawal', family: 'money', group: 'money', icon: 'atm', aliases: CASH_WITHDRAWAL_ALIASES },
  { id: 'emi_loans', label: 'EMI & loans', family: 'money', group: 'money', icon: 'calendar-sync-outline', aliases: ['emi', 'loan', 'loans', 'emi_and_loans'] },
  { id: CARD_BILL_ID, label: 'Card bill', family: 'money', group: 'money', icon: 'credit-card-outline', aliases: CARD_BILL_ALIASES },
  { id: 'tax', label: 'Tax', family: 'money', group: 'money', icon: 'file-percent-outline', aliases: ['taxes', 'income_tax', 'gst', 'property_tax'] },

  // Friends & Lending (Borrow & Lend)
  { id: 'peer_lent', label: 'Lent to friend', family: 'peer_lend', group: 'money', icon: 'hand-coin-outline', aliases: ['lent', 'lend', 'udhaar', 'udhaar_diya', 'gave_to_friend'] },
  { id: 'peer_lent_repaid', label: 'Friend repaid', family: 'peer_lend', group: 'money', icon: 'cash-check', aliases: ['lent_repaid', 'lent_back', 'received_back', 'udhaar_wapas'] },
  { id: 'peer_borrowed', label: 'Borrowed', family: 'peer_borrow', group: 'money', icon: 'hand-back-right-outline', aliases: ['borrow', 'borrowed', 'udhaar_liya', 'took_from_friend'] },
  { id: 'peer_borrow_repaid', label: 'Repaid friend', family: 'peer_borrow', group: 'money', icon: 'cash-refund', aliases: ['borrow_repaid', 'borrow_back', 'repaid_borrowed'] },

  // Other
  { id: 'miscellaneous', label: 'Misc', family: 'other', group: 'other', icon: 'dots-horizontal', aliases: ['misc', 'other', 'others', 'uncategorized'] },
];

export const CATEGORY_GROUPS: { id: CategoryGroup; label: string }[] = [
  { id: 'spending', label: 'Spending' },
  { id: 'billsCare', label: 'Bills and care' },
  { id: 'money', label: 'Money' },
];

const normalize = (key?: string) =>
  (key || '')
    .toLowerCase()
    .trim()
    .replace(/&/g, 'and')
    .replace(/[\s-]+/g, '_');

// Lookup table built once: id, aliases and labels all resolve to a category
const LOOKUP = new Map<string, CategoryDef>();
CATEGORIES.forEach((c) => {
  LOOKUP.set(c.id, c);
  LOOKUP.set(normalize(c.label), c);
  c.aliases?.forEach((a) => LOOKUP.set(normalize(a), c));
});

export interface ResolvedCategory extends CategoryDef {
  style: FamilyStyle;
  /** True for user-created tags that aren't in the registry */
  isCustom: boolean;
}

const titleCase = (s: string) =>
  s.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());

// Names of categories the user made in Budgets (ids like "custom_haircut_mhx2k9a1").
// The budget store keeps this up to date; see registerBudgetCategoryLabels.
const budgetCategoryLabels = new Map<string, string>();

/** Called by the budget store so payments tagged with a budget category show its real name. */
export const registerBudgetCategoryLabels = (cats: ({ id?: string; label?: string } | null | undefined)[]) => {
  cats.forEach((c) => {
    if (c?.id && c.label) budgetCategoryLabels.set(normalize(c.id), c.label);
  });
};

/** "custom_haircut_mhx2k9a1" → "Haircut" when the budget's own name isn't known on this phone. */
const budgetIdLabel = (norm: string) =>
  titleCase(norm.replace(/^custom_/, '').replace(/_(?=[a-z0-9]*\d)[a-z0-9]{6,10}$/, ''));

/** Resolve any stored category/tag string into a full category definition. */
export const getCategory = (key?: string): ResolvedCategory => {
  const norm = normalize(key);
  const found = LOOKUP.get(norm);
  if (found) {
    return { ...found, style: CATEGORY_FAMILIES[found.family], isCustom: false };
  }
  if (!norm) {
    const misc = LOOKUP.get('miscellaneous')!;
    return { ...misc, style: CATEGORY_FAMILIES.other, isCustom: false };
  }
  return {
    id: norm,
    label: norm.startsWith('custom_')
      ? budgetCategoryLabels.get(norm) ?? budgetIdLabel(norm)
      : titleCase((key || '').trim()),
    family: 'other',
    group: 'other',
    icon: 'tag-outline',
    style: CATEGORY_FAMILIES.other,
    isCustom: true,
  };
};

/** Colour to use for this category in charts and legends. */
export const getCategoryColor = (key?: string) => getCategory(key).style.chart;

/** Search helper for pickers: matches label, id and aliases. */
export const searchCategories = (query: string): CategoryDef[] => {
  const q = normalize(query);
  if (!q) return CATEGORIES;
  return CATEGORIES.filter(
    (c) =>
      c.id.includes(q) ||
      normalize(c.label).includes(q) ||
      c.aliases?.some((a) => normalize(a).includes(q))
  );
};
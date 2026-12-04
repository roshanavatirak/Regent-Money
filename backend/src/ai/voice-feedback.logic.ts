// The voice corrections the app may send: five fields, each yes or no. Pure, for tests.

export const VOICE_FIELDS = ['amount', 'account', 'note', 'category', 'type'] as const;
export type VoiceField = (typeof VOICE_FIELDS)[number];

/** What can pick a voice entry's category (category-engine.ts), and 'none' when nothing did. */
export const CATEGORY_SOURCES = [
  'rule', 'history', 'custom', 'said', 'brand', 'self', 'shared_rules', 'person', 'direction', 'ai', 'none',
] as const;
export const CATEGORY_BANDS = ['sure', 'check', 'choose'] as const;
export type CategoryFeedback = { source: (typeof CATEGORY_SOURCES)[number]; band: (typeof CATEGORY_BANDS)[number] };

/** The category's source and band, both from the known lists, or null. */
export const cleanCategoryFeedback = (raw: unknown): CategoryFeedback | null => {
  if (!raw || typeof raw !== 'object') return null;
  const { source, band } = raw as Record<string, unknown>;
  if (!(CATEGORY_SOURCES as readonly unknown[]).includes(source)) return null;
  if (!(CATEGORY_BANDS as readonly unknown[]).includes(band)) return null;
  return { source, band } as CategoryFeedback;
};

/** A source needing a look: more than 5% of its categories fixed, once it has 20 entries. */
export const FLAG_RATE = 5;
export const FLAG_MIN_ENTRIES = 20;

/** Only the known fields, as true/false. Anything else in the body is ignored. */
export const cleanCorrections = (raw: unknown): Record<VoiceField, boolean> | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out = {} as Record<VoiceField, boolean>;
  for (const f of VOICE_FIELDS) out[f] = r[f] === true;
  return out;
};


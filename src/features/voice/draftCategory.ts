// The category engine applied to one voice draft: the merchant in English, the category with how
// sure it is and why, and the other likely categories for the review screen's chips.
// Pure (no storage, no network) so it can be tested; voiceEntryService passes in the person's
// saved rules, tags and settings.

import {
  classifyCategory,
  type CategoryResult,
  type CategorySource,
  type CustomTag,
  type SavedRule,
} from '../../services/categoryEngine';

export interface CategoryHints {
  /** sure: set, with a reason. check: set, "Check category" + options. choose: no guess. */
  categoryBand?: CategoryResult['band'];
  /** Which evidence picked the category (null when no guess): counted for the admin accuracy view. */
  categorySource?: CategorySource | null;
  /** "Swiggy is Food", "You always tag Swiggy as Food". */
  categoryReason?: string;
  /** Other likely categories, best first (at most 3). */
  categoryOptions?: string[];
  /** The payee as it was said ("स्विग्गी"), when the name shown is its English form. */
  spokenMerchant?: string;
  /** The word the AI said its category was based on (from the server). */
  categoryEvidence?: string | null;
}

interface DraftLike {
  type: 'debit' | 'credit';
  merchant: string;
  category: string;
  categoryEvidence?: string | null;
}

export interface EngineContext {
  rules: SavedRule[];
  customTags: CustomTag[];
  /** The draft came from the AI: its category is one more (checked) source. */
  fromAi: boolean;
  /** Settings -> Voice -> Show names as said: keep the payee in the words it was said in. */
  namesAsSaid: boolean;
  /** Names the person gave payees before (merchantAliasService). */
  aliases?: Record<string, string>;
  /** Categories the person picked per merchant before (categoryHistory). */
  history?: Record<string, Record<string, number>>;
}

/** The draft with the engine's merchant, category and hints. Never throws. */
export function withEngineCategory<T extends DraftLike>(draft: T, transcript: string, ctx: EngineContext): T & CategoryHints {
  const result = classifyCategory({
    sentence: transcript,
    type: draft.type,
    merchant: draft.merchant,
    rules: ctx.rules,
    customTags: ctx.customTags,
    aliases: ctx.aliases,
    history: ctx.history,
    // An older server sends no evidence word: the payee it named stands in, and must have been said
    ai: ctx.fromAi && draft.category ? { category: draft.category, evidence: draft.categoryEvidence || draft.merchant } : null,
  });
  if (result.failed) return { ...draft };

  const english = result.merchant.display;
  // A name the person chose before always shows (even ""); otherwise English unless the setting says as said
  const merchant = result.merchant.fromAlias ? english : ctx.namesAsSaid || !english ? draft.merchant : english;
  const fallback = draft.type === 'credit' ? 'money_received' : 'miscellaneous';
  return {
    ...draft,
    merchant,
    category: result.category ?? fallback,
    categoryBand: result.band,
    categorySource: result.source,
    categoryReason: result.reason,
    categoryOptions: result.options,
    spokenMerchant: result.merchant.spoken && result.merchant.spoken !== merchant ? result.merchant.spoken : undefined,
  };
}

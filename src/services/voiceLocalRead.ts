// The phone deciding whether its own reading of a spoken sentence is enough, or the AI should
// read it. Phone only: the server always asks the AI and uses the rules as a check.

import { findNumbers, normalizeSpoken, readSentence, tokenize, type ReadingNotes, type VoiceDraft } from './voiceParser';

/** A draft plus how sure the rules are, so the app knows whether to ask the AI. */
export interface LocalVoiceRead {
  draft: VoiceDraft;
  /**
   * True when the rules alone are enough: exactly one clear amount, a name in English letters
   * or a known category, and no sign of a second transaction in the same sentence.
   */
  confident: boolean;
  /** What the rules were unsure about. */
  notes: ReadingNotes;
}

const DEVANAGARI = /[ऀ-ॿ]/;

export const readSpokenLocally = (raw: string, accounts: string[] = [], now = Date.now()): LocalVoiceRead => {
  const { draft, notes } = readSentence(raw, accounts, now);
  const text = normalizeSpoken(raw);
  const numbers = findNumbers(tokenize(text)).filter((n) => n.value > 0);
  const oneAmount = numbers.length === 1 || numbers.filter((n) => n.nearRupee).length === 1;
  const severalItems = numbers.length > 1 && / (aur|and|और|phir|then|plus) /.test(` ${text} `);
  const namedInEnglish = !!draft.merchant && !DEVANAGARI.test(draft.merchant);
  const knownCategory = draft.category !== 'miscellaneous' && draft.category !== 'money_received';
  // The payee is trustworthy when it's a known brand, a single word, or two words with a known category
  const cleanPayee = notes.brand || notes.payeeWords <= 1 || (notes.payeeWords <= 2 && knownCategory);
  // A bank was said but matched nothing (misheard "SBI"?): the AI reads names better.
  // Several accounts at the bank and no digits is different: the review screen asks, the AI can't know.
  const bankMisheard = notes.accountUnclear && notes.accountChoices.length === 0;
  const confident =
    draft.amount !== null &&
    oneAmount &&
    !severalItems &&
    !DEVANAGARI.test(draft.merchant) &&
    notes.leftover.length === 0 &&
    cleanPayee &&
    !bankMisheard &&
    (knownCategory || notes.brand || (namedInEnglish && draft.category === 'money_received'));
  return { draft, confident, notes };
};

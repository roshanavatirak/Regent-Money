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
  /**
   * The sentence itself is clear (one amount, one payment, no misheard bank), whatever the payee.
   * The category engine can then make the reading enough on its own.
   */
  structureOk: boolean;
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
  const structureOk = draft.amount !== null && oneAmount && !severalItems && !bankMisheard;
  const confident =
    structureOk &&
    !DEVANAGARI.test(draft.merchant) &&
    notes.leftover.length === 0 &&
    cleanPayee &&
    (knownCategory || notes.brand || (namedInEnglish && draft.category === 'money_received'));
  return { draft, confident, notes, structureOk };
};

/**
 * The phone's own reading of the amount needs no "Please check the amount" when it can't be
 * mistaken: the only number in the sentence, or one said with ₹ / rupees next to it. Any other
 * number (several said, none marked as money) is still flagged for the person to check.
 */
export const amountClearlySaid = (raw: string, amount: number | null): boolean => {
  if (amount === null) return false;
  const numbers = findNumbers(tokenize(normalizeSpoken(raw)));
  const same = (v: number) => Math.abs(v - amount) < 0.005;
  if (numbers.length === 1) return same(numbers[0].value);
  return numbers.some((n) => n.nearRupee && same(n.value));
};

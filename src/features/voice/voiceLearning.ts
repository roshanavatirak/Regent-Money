// Voice entry getting better with use, all on this phone:
//  - which words of the heard sentence became the amount, the account and the payee (highlighted
//    on the review screen, so it's clear where each field came from);
//  - a note the person corrected ("Movie Tickets Rahul" -> "Rahul") is used next time;
//  - a word they use for an account that the reader didn't know ("esbiai" -> their SBI) is
//    remembered once they pick the account for it.
// Nothing here stores what was said, only these small word -> choice pairs.

import { mmkvStorage } from '../../db/mmkv';
import { findNumbers, normalizeSpoken, tokenize, type VoiceDraft } from '../../services/voiceParser';
import { accountTokenPositions } from '../../services/bankMatch';

export type SaidKind = 'amount' | 'account' | 'payee' | null;

/**
 * The heard sentence as words, each marked with the field it became. Keeps the words exactly as
 * heard (spaces included), so the sentence reads the same with the marks on.
 */
export function highlightSentence(transcript: string, draft: Pick<VoiceDraft, 'amount' | 'merchant' | 'account'>, accounts: string[]): { text: string; kind: SaidKind }[] {
  const pieces = String(transcript || '').split(/(\s+)/);
  // Each word split the way the reader splits it, remembering which word every piece came from
  const flat: { t: string; word: number }[] = [];
  pieces.forEach((p, i) => {
    if (!p.trim()) return;
    for (const t of tokenize(normalizeSpoken(p))) flat.push({ t, word: i });
  });
  const tokens = flat.map((f) => f.t);
  const kinds = new Map<number, SaidKind>();
  const mark = (tokenIndex: number, kind: SaidKind) => {
    const w = flat[tokenIndex]?.word;
    if (w !== undefined && !kinds.has(w)) kinds.set(w, kind);
  };

  if (draft.amount !== null && draft.amount !== undefined) {
    const hit = findNumbers(tokens).find((n) => Math.abs(n.value - Number(draft.amount)) < 0.005);
    if (hit) for (let k = hit.start; k <= hit.end; k++) mark(k, 'amount');
  }
  if (draft.account) for (const k of accountTokenPositions(tokens, accounts)) mark(k, 'account');
  const payee = new Set(normalizeSpoken(draft.merchant || '').split(' ').filter((w) => w.length > 1));
  tokens.forEach((t, k) => {
    if (payee.has(t)) mark(k, 'payee');
  });

  return pieces.map((text, i) => ({ text, kind: kinds.get(i) ?? null })).filter((p) => p.text.length > 0);
}

/* ---- Notes the person corrected ---- */

const NOTES_KEY = 'voice_learned_notes_v1';
const MAX_NOTES = 200;
const noteKey = (s: string) => normalizeSpoken(s).replace(/[^a-z0-9ऀ-ॿ ]/g, '').trim();

function readMap(key: string): Record<string, string> {
  try {
    return mmkvStorage.getObject<Record<string, string>>(key) || {};
  } catch {
    return {};
  }
}
function writeMap(key: string, map: Record<string, string>, max: number) {
  try {
    const entries = Object.entries(map);
    mmkvStorage.setObject(key, Object.fromEntries(entries.slice(Math.max(0, entries.length - max))));
  } catch {}
}

/** The note this person wants for what the reader made of their words, if they corrected it before. */
export function learnedNote(readerNote: string): string | null {
  const k = noteKey(readerNote);
  return k ? readMap(NOTES_KEY)[k] ?? null : null;
}

/** Remember a corrected note. An emptied note is remembered too ("" = leave it blank). */
export function learnNote(readerNote: string, chosen: string) {
  const k = noteKey(readerNote);
  if (!k || noteKey(chosen) === k) return;
  const map = readMap(NOTES_KEY);
  delete map[k];
  map[k] = chosen.trim();
  writeMap(NOTES_KEY, map, MAX_NOTES);
}

/* ---- Words for an account the reader didn't know ---- */

const WORDS_KEY = 'voice_learned_account_words_v1';
const MAX_WORDS = 50;

/** An account id this person named with a word they taught it, if the sentence has one. */
export function learnedAccountFor(transcript: string): string | null {
  const map = readMap(WORDS_KEY);
  for (const t of tokenize(normalizeSpoken(transcript))) if (map[t]) return map[t];
  return null;
}

/** Remember that `word` means this account. Only plain words of 3+ letters, never numbers. */
export function learnAccountWord(word: string, accountId: string) {
  const w = normalizeSpoken(word).trim();
  if (!/^[a-zऀ-ॿ]{3,20}$/.test(w)) return;
  const map = readMap(WORDS_KEY);
  delete map[w];
  map[w] = accountId;
  writeMap(WORDS_KEY, map, MAX_WORDS);
}

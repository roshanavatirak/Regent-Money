// Names a user gave payees on the voice review screen ("स्विग्गी" -> "Swiggy Food"), so every
// device shows the same name next time. Stored like the "Always tag" rules (user_merchant_tags):
// a merchant key and a short name, nothing said around them. See src/services/merchantAliasService.ts.
import { merchantKey } from '../ai/category-engine';

export const MAX_ALIASES_PER_USER = 500;
export const MAX_ALIASES_PER_REQUEST = 200;
export const MAX_ALIAS_NAME = 50;
export const MAX_ALIAS_KEY = 80;

export interface AliasRow {
  spokenKey: string;
  name: string;
}

/**
 * The aliases in a request, checked: keys are re-made with the app's merchantKey (so a client
 * can't store an odd key), names trimmed to 50 characters ("" is allowed: leave the note blank),
 * one entry per key (the last wins), at most 200.
 */
export function cleanAliases(body: unknown): AliasRow[] {
  const list = Array.isArray((body as any)?.aliases) ? (body as any).aliases : [];
  const byKey = new Map<string, string>();
  for (const a of list.slice(0, MAX_ALIASES_PER_REQUEST * 2)) {
    if (!a || typeof a.spoken !== 'string' || typeof a.name !== 'string') continue;
    const key = merchantKey(a.spoken).slice(0, MAX_ALIAS_KEY);
    if (!key) continue;
    const name = a.name.replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_ALIAS_NAME);
    if (merchantKey(name) === key) continue; // same as said: nothing to remember
    byKey.delete(key);
    byKey.set(key, name);
  }
  return [...byKey.entries()].slice(-MAX_ALIASES_PER_REQUEST).map(([spokenKey, name]) => ({ spokenKey, name }));
}

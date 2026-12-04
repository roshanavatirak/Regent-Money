// Names the person gave payees: "स्विग्गी" -> "Swiggy Food", "movie tickets rahul" -> "Rahul".
// Saved when they rename a payee on the voice review screen, used by the category engine next
// time, and kept on the server so every device has them (GET/POST /sync/merchant-aliases).
// Only these word -> name pairs are stored, never what was said around them.

import { mmkvStorage } from '../db/mmkv';
import { apiFetch } from './apiClient';
import { authService } from './authService';
import { merchantKey } from './categoryEngine';

const ALIASES_KEY = 'merchant_aliases_v1';
/** Not yet on the server (saved offline, or moved over from the old phone-only notes). */
const PENDING_KEY = 'merchant_aliases_pending_v1';
/** The old phone-only voice notes (voiceLearning.ts, before this service) are moved over once. */
const OLD_NOTES_KEY = 'voice_learned_notes_v1';
const MOVED_KEY = 'merchant_aliases_moved_notes_v1';

export const MAX_ALIASES = 500;
export const MAX_ALIAS_NAME = 50;
const MAX_UPLOAD = 200;

const read = <T,>(key: string, fallback: T): T => {
  try {
    return (mmkvStorage.getObject<T>(key) as T) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: object) => {
  try {
    mmkvStorage.setObject(key, value);
  } catch {
    // Storage full or unavailable: the alias still works until the app restarts
  }
};

/** Keeps the newest `max` entries (insertion order is age order). */
const newest = (map: Record<string, string>, max: number) => {
  const entries = Object.entries(map);
  return Object.fromEntries(entries.slice(Math.max(0, entries.length - max)));
};

class MerchantAliasService {
  private map: Record<string, string> | null = null;

  private load(): Record<string, string> {
    if (this.map) return this.map;
    this.map = read<Record<string, string>>(ALIASES_KEY, {});
    this.moveOldNotes();
    return this.map;
  }

  /** One time: the phone-only notes become aliases, and are queued for the server. Idempotent. */
  private moveOldNotes() {
    try {
      if (mmkvStorage.getBoolean(MOVED_KEY)) return;
      const old = read<Record<string, string>>(OLD_NOTES_KEY, {});
      const pending = read<Record<string, string>>(PENDING_KEY, {});
      for (const [said, name] of Object.entries(old)) {
        const k = merchantKey(said);
        if (!k || typeof name !== 'string' || k in this.map!) continue;
        this.map![k] = name.trim().slice(0, MAX_ALIAS_NAME);
        pending[k] = this.map![k];
      }
      this.map = newest(this.map!, MAX_ALIASES);
      write(ALIASES_KEY, this.map);
      write(PENDING_KEY, newest(pending, MAX_ALIASES));
      mmkvStorage.setBoolean(MOVED_KEY, true);
    } catch {
      // Try again next launch
    }
  }

  /** Every alias: how it was said or read (merchantKey) -> the name to show. Read-only. */
  getAll(): Record<string, string> {
    return this.load();
  }

  /**
   * The person renamed a payee: next time any of `saidAs` (the words as said, the name read)
   * shows as `name`. An empty name is remembered too ("" = leave the note blank).
   */
  save(saidAs: string[], name: string) {
    const map = this.load();
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, MAX_ALIAS_NAME);
    const keys = [...new Set(saidAs.map(merchantKey).filter((k) => k && k !== merchantKey(clean)))];
    if (!keys.length) return;
    const pending = read<Record<string, string>>(PENDING_KEY, {});
    for (const k of keys) {
      delete map[k];
      map[k] = clean;
      delete pending[k];
      pending[k] = clean;
    }
    this.map = newest(map, MAX_ALIASES);
    write(ALIASES_KEY, this.map);
    write(PENDING_KEY, newest(pending, MAX_ALIASES));
    this.upload().catch(() => {});
  }

  /** Sends aliases the server doesn't have yet; they stay queued if it can't be reached. */
  private async upload(): Promise<void> {
    if (!authService.getAccessToken()) return;
    const pending = read<Record<string, string>>(PENDING_KEY, {});
    const batch = Object.entries(pending).slice(0, MAX_UPLOAD);
    if (!batch.length) return;
    const res = await apiFetch('/sync/merchant-aliases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aliases: batch.map(([spoken, name]) => ({ spoken, name })) }),
    });
    if (!res.ok) return;
    const left = read<Record<string, string>>(PENDING_KEY, {});
    for (const [k, v] of batch) if (left[k] === v) delete left[k];
    write(PENDING_KEY, left);
  }

  /** Uploads what is queued, then takes the server's list (newest wins per key). Never throws. */
  async syncWithBackend(): Promise<void> {
    try {
      if (!authService.getAccessToken()) return;
      await this.upload();
      const res = await apiFetch('/sync/merchant-aliases');
      if (!res.ok) return;
      const rows = await res.json();
      if (!Array.isArray(rows)) return;
      const map = this.load();
      const pending = read<Record<string, string>>(PENDING_KEY, {});
      for (const r of rows) {
        const k = typeof r?.spokenKey === 'string' ? r.spokenKey : '';
        if (!k || typeof r?.name !== 'string' || k in pending) continue;
        map[k] = r.name;
      }
      this.map = newest(map, MAX_ALIASES);
      write(ALIASES_KEY, this.map);
    } catch {
      // Offline: the aliases on this phone still work
    }
  }
}

export const merchantAliasService = new MerchantAliasService();

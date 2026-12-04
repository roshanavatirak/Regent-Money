import { mmkvStorage } from '../db/mmkv';
import { normalizeMerchantName } from '../constants/transactionTags';
import { authService } from './authService';
import { getBackendUrl } from '../config/api';
import { getCategory } from '../constants/categories';
import { cleanTagName, isCustomTagName, mergeTagNames } from './customTagNames';
import { categoryForTransaction, findSavedRule, prepareRules, type PreparedRule } from './categoryEngine';

const LEARNED_TAGS_STORAGE_KEY = 'user_merchant_tags_map';
const CUSTOM_TAGS_STORAGE_KEY = 'user_custom_transaction_tags';

/** True when the name already has a built-in tile (Food, Misc, …). */
const isBuiltIn = (name: string) => !getCategory(name).isCustom;

class TagLearningService {
  private learnedMap: Record<string, string> | null = null;
  /** learnedMap's rules ready for matching; cleared whenever a rule changes. */
  private prepared: PreparedRule[] | null = null;
  private customTags: string[] | null = null;
  private customTagListeners = new Set<(tags: string[]) => void>();

  /** Lets an open tag sheet refresh when tags arrive from another device. */
  onCustomTagsChanged(fn: (tags: string[]) => void): () => void {
    this.customTagListeners.add(fn);
    return () => {
      this.customTagListeners.delete(fn);
    };
  }

  private setCustomTags(next: string[]) {
    this.customTags = next;
    try {
      mmkvStorage.setObject(CUSTOM_TAGS_STORAGE_KEY, next);
    } catch (e) {
      console.warn('[TagLearningService] Failed to save custom tags:', e);
    }
    const copy = [...next];
    this.customTagListeners.forEach((fn) => fn(copy));
  }

  /** Sends tag names to the server so the user's other devices get them. Best effort. */
  private async pushCustomTags(names: string[]): Promise<boolean> {
    if (!names.length) return true;
    try {
      const token = authService.getAccessToken();
      if (!token) return false;
      const res = await fetch(`${getBackendUrl()}/sync/custom-tags`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ names }),
      });
      return res.ok;
    } catch (e) {
      console.warn('[TagLearningService] Failed to send custom tags:', e);
      return false;
    }
  }

  /**
   * Two-way merge of "Your tags": downloads the server's list, adds anything new here,
   * and uploads tags made on this phone that the server doesn't have yet (e.g. made offline).
   */
  private async syncCustomTags(token: string, backendUrl: string, ruleTags: string[]): Promise<void> {
    const res = await fetch(`${backendUrl}/sync/custom-tags`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return;
    const rows = await res.json();
    const serverNames: string[] = Array.isArray(rows) ? rows.map((r: any) => cleanTagName(r?.name)).filter(Boolean) : [];

    // Tags used in saved payee rules count too ("Always tag Das Mobi as Google Play Console")
    const { merged } = mergeTagNames(this.customTags!, [...serverNames, ...ruleTags], isBuiltIn);
    if (merged.length !== this.customTags!.length) this.setCustomTags(merged);

    const onServer = new Set(serverNames.map((n) => n.toLowerCase()));
    const missing = merged.filter((n) => !onServer.has(n.toLowerCase()));
    await this.pushCustomTags(missing);
  }

  /**
   * Initializes in-memory cache from MMKV
   */
  private ensureInitialized() {
    if (this.learnedMap === null) {
      try {
        const stored = mmkvStorage.getObject<Record<string, string>>(LEARNED_TAGS_STORAGE_KEY);
        this.learnedMap = stored || {};
      } catch {
        this.learnedMap = {};
      }
    }
    if (this.customTags === null) {
      try {
        const stored = mmkvStorage.getObject<string[]>(CUSTOM_TAGS_STORAGE_KEY);
        this.customTags = stored || [];
      } catch {
        this.customTags = [];
      }
    }
  }

  /**
   * Returns all learned merchant-tag mappings
   */
  getLearnedMap(): Record<string, string> {
    this.ensureInitialized();
    return { ...this.learnedMap! };
  }

  /**
   * Look up if the user has previously assigned a tag for this merchant.
   */
  getLearnedTag(merchant: string): string | null {
    if (!merchant) return null;
    this.ensureInitialized();
    const norm = normalizeMerchantName(merchant);
    if (!norm) return null;

    if (this.learnedMap![norm]) {
      return this.learnedMap![norm];
    }

    // Same sound, or every word of a saved name ("maharash sbin" in "maharash sbin ticket").
    // Never part of a word: a rule for "ola" must not tag "Coca Cola".
    return findSavedRule([merchant], this.rules())?.rule.category ?? null;
  }

  private rules(): PreparedRule[] {
    this.prepared ??= prepareRules(Object.entries(this.learnedMap!).map(([m, category]) => ({ merchant: m, category })));
    return this.prepared;
  }

  /**
   * Retrieves the primary/default tag for a merchant/payee.
   * Checks learned user map first, then falls back to semantic prediction.
   */
  getPrimaryTag(merchant: string, type: 'debit' | 'credit' = 'debit'): string {
    if (!merchant) return type === 'credit' ? 'money_received' : 'food';
    const learned = this.getLearnedTag(merchant);
    if (learned) return learned;
    return this.predict(merchant, undefined, type);
  }

  /**
   * Saves a user-chosen tag for a merchant.
   * Updates local MMKV immediately and syncs with backend database.
   */
  async saveLearnedTag(merchant: string, tag: string): Promise<void> {
    if (!merchant || !tag) return;
    this.ensureInitialized();
    const norm = normalizeMerchantName(merchant);
    if (!norm) return;

    // Update in-memory & MMKV
    this.learnedMap![norm] = tag;
    this.prepared = null;
    try {
      mmkvStorage.setObject(LEARNED_TAGS_STORAGE_KEY, this.learnedMap!);
    } catch (e) {
      console.warn('[TagLearningService] Failed to cache tag rule in MMKV:', e);
    }

    // A tag without a built-in tile (Food, Subscriptions, …) is also kept in "Your tags"
    if (!isBuiltIn(tag)) {
      this.addCustomTag(tag);
    }

    // Sync to backend user rules table asynchronously
    try {
      const token = authService.getAccessToken();
      if (token) {
        const BACKEND_URL = getBackendUrl();
        await fetch(`${BACKEND_URL}/sync/merchant-tag-rule`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            merchant: norm,
            tag,
          }),
        });
      }
    } catch (err) {
      // Backend sync failure is non-blocking because local MMKV is already saved
      console.warn('[TagLearningService] Background sync to server failed:', err);
    }
  }

  /**
   * Removes a saved tag rule for a merchant.
   */
  async removeLearnedTag(merchant: string): Promise<void> {
    if (!merchant) return;
    this.ensureInitialized();
    const norm = normalizeMerchantName(merchant);
    if (!norm) return;

    if (this.learnedMap && this.learnedMap[norm]) {
      delete this.learnedMap[norm];
      this.prepared = null;
      try {
        mmkvStorage.setObject(LEARNED_TAGS_STORAGE_KEY, this.learnedMap);
      } catch (e) {
        console.warn('[TagLearningService] Failed to update MMKV on rule removal:', e);
      }
    }

    try {
      const token = authService.getAccessToken();
      if (token) {
        const BACKEND_URL = getBackendUrl();
        await fetch(`${BACKEND_URL}/sync/merchant-tag-rule?merchant=${encodeURIComponent(norm)}`, {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });
      }
    } catch (err) {
      console.warn('[TagLearningService] Server rule deletion failed:', err);
    }
  }

  /**
   * Fetches user merchant tag rules from backend database and caches in MMKV
   */
  async syncWithBackend(): Promise<void> {
    try {
      const token = authService.getAccessToken();
      if (!token) return;
      this.ensureInitialized();
      const BACKEND_URL = getBackendUrl();
      const res = await fetch(`${BACKEND_URL}/sync/merchant-tag-rules`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const ruleTags: string[] = [];
      if (res.ok) {
        const rules = await res.json();
        if (Array.isArray(rules)) {
          let updated = false;
          rules.forEach((r: any) => {
            if (r.merchantNormalized && r.tag) {
              this.learnedMap![r.merchantNormalized] = r.tag;
              ruleTags.push(r.tag);
              updated = true;
            }
          });
          if (updated) {
            this.prepared = null;
            mmkvStorage.setObject(LEARNED_TAGS_STORAGE_KEY, this.learnedMap!);
          }
        }
      }
      await this.syncCustomTags(token, BACKEND_URL, ruleTags);
    } catch (e) {
      console.warn('[TagLearningService] Failed to sync rules from backend:', e);
    }
  }

  /**
   * Returns user-created custom tags
   */
  getCustomTags(): string[] {
    this.ensureInitialized();
    // Older versions could save a built-in name (e.g. "Misc") here; it already has its own tile
    return this.customTags!.filter((t) => isCustomTagName(t, isBuiltIn));
  }

  /**
   * Adds a new custom tag
   */
  addCustomTag(newTag: string): string[] {
    this.ensureInitialized();
    const clean = cleanTagName(newTag);
    // Built-in names (Food, Misc…) and budget category ids already have their own tiles
    if (!isCustomTagName(clean, isBuiltIn)) return this.getCustomTags();

    const { merged, added } = mergeTagNames(this.customTags!, [clean], isBuiltIn);
    if (added.length) {
      this.setCustomTags(merged);
      // Saved here first; if this fails (offline) the next sync uploads it
      void this.pushCustomTags(added);
    }
    return this.getCustomTags();
  }

  /**
   * A category for a name typed by hand ("Swiggy", "Sharma store"), with why, or null when
   * nothing points to one (then the screen keeps its default). Same engine as SMS and voice.
   */
  suggest(name: string, type: 'debit' | 'credit' = 'debit'): { category: string; reason: string } | null {
    if (!name.trim()) return null;
    this.ensureInitialized();
    const customTags = this.getCustomTags().map((label) => ({ id: getCategory(label).id, label }));
    const r = categoryForTransaction({ merchant: name, type, rules: this.rules(), customTags });
    return r.source ? { category: r.category, reason: r.reason } : null;
  }

  /**
   * Predicts tag for any transaction using:
   * 1. Saved rules
   * 2. What the SMS says
   * 3. The brand dictionary and the person's own tags (categoryForTransaction)
   */
  predict(
    merchant: string,
    body?: string,
    type: 'debit' | 'credit' = 'debit',
    isSalary: boolean = false,
    kind?: string
  ): string {
    this.ensureInitialized();
    const norm = normalizeMerchantName(merchant);
    if (norm && this.learnedMap![norm]) return this.learnedMap![norm];
    // Same engine as voice: saved rules, what the SMS says, brands, the person's own tags
    const customTags = this.getCustomTags().map((name) => ({ id: getCategory(name).id, label: name }));
    return categoryForTransaction({ merchant, body, type, isSalary, kind, rules: this.rules(), customTags }).category;
  }
}

export const tagLearningService = new TagLearningService();

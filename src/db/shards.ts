import { mmkvStorage } from './mmkv';

export const monthOf = (timestamp: number | string): string => {
  const ts = Number(timestamp) || Date.now();
  const d = new Date(ts);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

/*
 * Sync apply journal. A sync writes transactions, then (after other work) income, each as
 * many monthly keys. If the app is killed or the sync fails between those writes, the phone
 * would hold half old, half new data. So before applying, the current ledgers are copied to
 * one snapshot and a "pending" flag is set; the flag is cleared only when both are written.
 * A pending flag found later means the apply didn't finish: the snapshot is put back.
 * The snapshot also stays as the last good copy, for a manual rollback.
 */
const SNAP_TX = 'sync_prev_transactions';
const SNAP_INC = 'sync_prev_income';
const SNAP_AT = 'sync_prev_at';
const APPLY_PENDING = 'sync_apply_pending';

export const syncSnapshot = {
  /** Copy the current ledgers aside and mark an apply as in progress. */
  begin(): void {
    // A leftover pending flag means an earlier apply never finished: undo it first
    this.recoverIfInterrupted();
    mmkvStorage.setObject(SNAP_TX, readShards('tx:', 'cache_transactions'));
    mmkvStorage.setObject(SNAP_INC, readShards('inc:', 'cache_income_records'));
    mmkvStorage.setNumber(SNAP_AT, Date.now());
    mmkvStorage.setBoolean(APPLY_PENDING, true);
  },

  /** Both ledgers are written: the apply is complete. */
  commit(): void {
    mmkvStorage.delete(APPLY_PENDING);
  },

  isPending(): boolean {
    return mmkvStorage.getBoolean(APPLY_PENDING) === true;
  },

  /**
   * If an apply was left unfinished, put the snapshot back. Returns true when it did.
   * Safe to call any time; does nothing without a pending flag.
   */
  recoverIfInterrupted(): boolean {
    if (!this.isPending()) return false;
    const tx = mmkvStorage.getObject<any[]>(SNAP_TX);
    const inc = mmkvStorage.getObject<any[]>(SNAP_INC);
    if (Array.isArray(tx)) writeShards('tx:', tx);
    if (Array.isArray(inc)) writeShards('inc:', inc);
    mmkvStorage.delete(APPLY_PENDING);
    console.warn('[Shards] An unfinished sync was rolled back to the previous saved data.');
    return true;
  },

  /** The last good copy (taken before the most recent sync), for a manual restore. */
  previous(): { transactions: any[]; incomeRecords: any[]; at: number } | null {
    const tx = mmkvStorage.getObject<any[]>(SNAP_TX);
    const inc = mmkvStorage.getObject<any[]>(SNAP_INC);
    if (!Array.isArray(tx) || !Array.isArray(inc)) return null;
    return { transactions: tx, incomeRecords: inc, at: mmkvStorage.getNumber(SNAP_AT) || 0 };
  },
};

function readShards(prefix: 'tx:' | 'inc:', legacyKey: string): any[] {
  const shardKeys = mmkvStorage.getAllKeys().filter((k) => k.startsWith(prefix));
  if (shardKeys.length === 0) {
    const legacy = mmkvStorage.getObject<any[]>(legacyKey);
    return Array.isArray(legacy) ? legacy : [];
  }
  const all: any[] = [];
  for (const k of shardKeys) {
    const items = mmkvStorage.getObject<any[]>(k);
    if (Array.isArray(items)) all.push(...items);
  }
  return all.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
}

function writeShards(prefix: 'tx:' | 'inc:', rows: any[]): void {
  const grouped = new Map<string, any[]>();
  for (const row of rows) {
    if (!row) continue;
    const m = monthOf(row.timestamp);
    const list = grouped.get(m) ?? [];
    list.push(row);
    grouped.set(m, list);
  }
  const active = new Set<string>();
  for (const [m, list] of grouped.entries()) {
    const key = `${prefix}${m}`;
    active.add(key);
    mmkvStorage.setObject(key, list);
  }
  for (const k of mmkvStorage.getAllKeys()) {
    if (k.startsWith(prefix) && !active.has(k)) mmkvStorage.delete(k);
  }
}

export const txShards = {
  loadAll(): any[] {
    // An apply that never finished is undone before anything is read
    syncSnapshot.recoverIfInterrupted();
    const allKeys = mmkvStorage.getAllKeys();
    const shardKeys = allKeys.filter((k) => k.startsWith('tx:'));
    if (shardKeys.length === 0) {
      const legacy = mmkvStorage.getObject<any[]>('cache_transactions');
      if (Array.isArray(legacy) && legacy.length > 0) {
        return legacy;
      }
      return [];
    }

    const allTxs: any[] = [];
    for (const k of shardKeys) {
      const items = mmkvStorage.getObject<any[]>(k);
      if (Array.isArray(items)) {
        allTxs.push(...items);
      }
    }
    return allTxs.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
  },

  saveAll(transactions: any[]): void {
    const grouped = new Map<string, any[]>();
    for (const tx of transactions) {
      if (!tx) continue;
      const m = monthOf(tx.timestamp);
      const list = grouped.get(m) ?? [];
      list.push(tx);
      grouped.set(m, list);
    }

    const activeShardKeys = new Set<string>();
    for (const [m, list] of grouped.entries()) {
      const key = `tx:${m}`;
      activeShardKeys.add(key);
      mmkvStorage.setObject(key, list);
    }

    const allKeys = mmkvStorage.getAllKeys();
    for (const k of allKeys) {
      if (k.startsWith('tx:') && !activeShardKeys.has(k)) {
        mmkvStorage.delete(k);
      }
    }
  },

  upsert(tx: any): void {
    if (!tx || !tx.id) return;
    const m = monthOf(tx.timestamp);
    const key = `tx:${m}`;
    const shard = mmkvStorage.getObject<any[]>(key) || [];
    const idx = shard.findIndex((t) => t.id === tx.id);
    if (idx >= 0) {
      shard[idx] = { ...shard[idx], ...tx };
    } else {
      shard.unshift(tx);
    }
    mmkvStorage.setObject(key, shard);
  },

  remove(id: string, timestamp?: number): void {
    if (!id) return;
    if (timestamp) {
      const m = monthOf(timestamp);
      const key = `tx:${m}`;
      const shard = mmkvStorage.getObject<any[]>(key);
      if (Array.isArray(shard)) {
        const filtered = shard.filter((t) => t.id !== id);
        if (filtered.length > 0) {
          mmkvStorage.setObject(key, filtered);
        } else {
          mmkvStorage.delete(key);
        }
        return;
      }
    }

    const allKeys = mmkvStorage.getAllKeys();
    for (const k of allKeys) {
      if (k.startsWith('tx:')) {
        const shard = mmkvStorage.getObject<any[]>(k);
        if (Array.isArray(shard)) {
          const filtered = shard.filter((t) => t.id !== id);
          if (filtered.length !== shard.length) {
            if (filtered.length > 0) {
              mmkvStorage.setObject(k, filtered);
            } else {
              mmkvStorage.delete(k);
            }
          }
        }
      }
    }
  },
};

export const incShards = {
  loadAll(): any[] {
    syncSnapshot.recoverIfInterrupted();
    const allKeys = mmkvStorage.getAllKeys();
    const shardKeys = allKeys.filter((k) => k.startsWith('inc:'));
    if (shardKeys.length === 0) {
      const legacy = mmkvStorage.getObject<any[]>('cache_income_records');
      if (Array.isArray(legacy) && legacy.length > 0) {
        return legacy;
      }
      return [];
    }

    const allIncomes: any[] = [];
    for (const k of shardKeys) {
      const items = mmkvStorage.getObject<any[]>(k);
      if (Array.isArray(items)) {
        allIncomes.push(...items);
      }
    }
    return allIncomes.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
  },

  saveAll(incomeRecords: any[]): void {
    const grouped = new Map<string, any[]>();
    for (const inc of incomeRecords) {
      if (!inc) continue;
      const m = monthOf(inc.timestamp);
      const list = grouped.get(m) ?? [];
      list.push(inc);
      grouped.set(m, list);
    }

    const activeShardKeys = new Set<string>();
    for (const [m, list] of grouped.entries()) {
      const key = `inc:${m}`;
      activeShardKeys.add(key);
      mmkvStorage.setObject(key, list);
    }

    const allKeys = mmkvStorage.getAllKeys();
    for (const k of allKeys) {
      if (k.startsWith('inc:') && !activeShardKeys.has(k)) {
        mmkvStorage.delete(k);
      }
    }
  },

  upsert(inc: any): void {
    if (!inc || !inc.id) return;
    const m = monthOf(inc.timestamp);
    const key = `inc:${m}`;
    const shard = mmkvStorage.getObject<any[]>(key) || [];
    const idx = shard.findIndex((i) => i.id === inc.id);
    if (idx >= 0) {
      shard[idx] = { ...shard[idx], ...inc };
    } else {
      shard.unshift(inc);
    }
    mmkvStorage.setObject(key, shard);
  },

  remove(id: string, timestamp?: number): void {
    if (!id) return;
    if (timestamp) {
      const m = monthOf(timestamp);
      const key = `inc:${m}`;
      const shard = mmkvStorage.getObject<any[]>(key);
      if (Array.isArray(shard)) {
        const filtered = shard.filter((i) => i.id !== id);
        if (filtered.length > 0) {
          mmkvStorage.setObject(key, filtered);
        } else {
          mmkvStorage.delete(key);
        }
        return;
      }
    }

    const allKeys = mmkvStorage.getAllKeys();
    for (const k of allKeys) {
      if (k.startsWith('inc:')) {
        const shard = mmkvStorage.getObject<any[]>(k);
        if (Array.isArray(shard)) {
          const filtered = shard.filter((i) => i.id !== id);
          if (filtered.length !== shard.length) {
            if (filtered.length > 0) {
              mmkvStorage.setObject(k, filtered);
            } else {
              mmkvStorage.delete(k);
            }
          }
        }
      }
    }
  },
};

/**
 * One-time safe migration from single giant blobs to monthly partitioned shards.
 */
export const migrateBlobToShards = (): void => {
  const isMigrated = mmkvStorage.getBoolean('migration_shards_v1');
  if (isMigrated) return;

  try {
    const legacyTxs = mmkvStorage.getObject<any[]>('cache_transactions');
    if (Array.isArray(legacyTxs) && legacyTxs.length > 0) {
      txShards.saveAll(legacyTxs);
      mmkvStorage.delete('cache_transactions');
    }

    const legacyIncomes = mmkvStorage.getObject<any[]>('cache_income_records');
    if (Array.isArray(legacyIncomes) && legacyIncomes.length > 0) {
      incShards.saveAll(legacyIncomes);
      mmkvStorage.delete('cache_income_records');
    }

    mmkvStorage.setBoolean('migration_shards_v1', true);
  } catch (err: any) {
    console.warn('[Shards] Migration error:', err?.message || err);
  }
};


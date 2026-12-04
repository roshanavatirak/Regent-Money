// src/utils/syncManifest.ts
//
// Checks the proof that comes with a sync reply before the phone applies it: for transactions
// and for income, the row count, the sum of amounts in paise and a hash of the ids. If any of
// them differs from what actually arrived, the reply is cut off, garbled or zeroed, and the
// phone keeps what it has. Pure functions, no storage or network.
//
// Must match the server's backend/src/sync/sync-manifest.ts: the shared test vector in both
// test files checks that.

export interface LedgerManifest {
  count: number;
  paise: string;
  idsHash: string;
}

export interface SyncManifest {
  v: number;
  transactions: LedgerManifest;
  incomeRecords: LedgerManifest;
}

type Row = { id?: string | null; amount?: unknown };

/** Amount in whole paise, or null when it is not a real number. */
export function toPaise(amount: unknown): bigint | null {
  if (amount === null || amount === undefined || amount === '') return null;
  const n = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(n)) return null;
  return BigInt(Math.round(n * 100));
}

export function idsHash(ids: readonly string[]): string {
  const text = [...ids].sort().join('\n');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** What is wrong with one ledger of the reply against its manifest, or null when it matches. */
function ledgerProblem(name: string, rows: readonly Row[], m: LedgerManifest | undefined): string | null {
  if (!m || typeof m.count !== 'number' || typeof m.paise !== 'string' || typeof m.idsHash !== 'string') {
    return `${name}: manifest missing or malformed`;
  }
  if (rows.length !== m.count) return `${name}: ${rows.length} rows arrived, manifest says ${m.count}`;
  let paise = 0n;
  const ids: string[] = [];
  for (const r of rows) {
    if (!r || !r.id) return `${name}: a row has no id`;
    const p = toPaise(r.amount);
    if (p === null) return `${name}: row ${r.id} has no amount`;
    paise += p;
    ids.push(r.id);
  }
  if (paise.toString() !== m.paise) return `${name}: amounts add up to ${paise} paise, manifest says ${m.paise}`;
  if (idsHash(ids) !== m.idsHash) return `${name}: ids differ from the manifest`;
  return null;
}

/**
 * Problems with a sync reply, empty when it can be applied. A reply from an older server has
 * no manifest: it still may not carry rows without an amount (the 30 Nov failure).
 */
export function syncReplyProblems(data: any): string[] {
  const txs: Row[] = Array.isArray(data?.transactions) ? data.transactions : [];
  const inc: Row[] = Array.isArray(data?.incomeRecords) ? data.incomeRecords : [];
  const manifest: SyncManifest | undefined = data?.manifest;
  if (!manifest) {
    const blank = [...txs, ...inc].filter((r) => r && toPaise(r.amount) === null).length;
    return blank > 0 ? [`${blank} rows arrived without an amount`] : [];
  }
  return [
    ledgerProblem('transactions', txs, manifest.transactions),
    ledgerProblem('income', inc, manifest.incomeRecords),
  ].filter((p): p is string => p !== null);
}

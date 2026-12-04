// Proof that travels with every sync reply. For transactions and for income: how many rows,
// the sum of their amounts in paise, and a hash of their ids. The phone recomputes all three
// from what it received and applies the reply only if they match, so a cut-off, garbled or
// zeroed reply can never replace good data on the phone.
//
// The phone has its own copy of this logic (src/utils/syncManifest.ts). Both must stay the
// same: the shared test vector in each spec checks that.

export interface LedgerManifest {
  count: number;
  /** Sum of amounts in paise, as a decimal string (can exceed 2^53 in theory). */
  paise: string;
  /** FNV-1a 32-bit over the sorted ids joined by "\n", 8 hex digits. */
  idsHash: string;
}

export interface SyncManifest {
  v: 1;
  transactions: LedgerManifest;
  incomeRecords: LedgerManifest;
}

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

export function ledgerManifest(rows: ReadonlyArray<{ id: string; amount?: unknown }>): LedgerManifest {
  let paise = 0n;
  for (const r of rows) paise += toPaise(r.amount) ?? 0n;
  return { count: rows.length, paise: paise.toString(), idsHash: idsHash(rows.map((r) => r.id)) };
}

export function buildManifest(
  transactions: ReadonlyArray<{ id: string; amount?: unknown }>,
  incomeRecords: ReadonlyArray<{ id: string; amount?: unknown }>,
): SyncManifest {
  return { v: 1, transactions: ledgerManifest(transactions), incomeRecords: ledgerManifest(incomeRecords) };
}

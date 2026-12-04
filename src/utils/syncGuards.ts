// src/utils/syncGuards.ts
//
// Last check before a sync changes the phone: compares what the phone holds with what it is
// about to hold. A row disappearing is fine only when the server named it as deleted; a few
// unexplained drops are normal (a tombstone older than 30 days, a merge), but more than 5% (and
// at least 3 rows) means the reply is wrong, so it is refused and the phone keeps its data.
// The same goes for known amounts turning into 0. Pure functions, no storage or network.

type Row = { id?: string | null; amount?: unknown };

/** More than 5% of the phone's rows, and at least 3. */
export const GUARD_SHARE = 0.05;
export const GUARD_MIN_ROWS = 3;

export interface LedgerChange {
  /** Rows on the phone that are gone afterwards without an explicit delete. */
  unexplainedDrops: number;
  /** Rows whose amount was not 0 on the phone and is 0 afterwards. */
  zeroed: number;
  /** How many rows the phone held before. */
  before: number;
}

export function ledgerChange(
  before: readonly Row[] | null | undefined,
  after: readonly Row[] | null | undefined,
  deletedIds: readonly string[] | null | undefined,
): LedgerChange {
  const deleted = new Set((deletedIds || []).filter(Boolean));
  const afterById = new Map<string, Row>();
  for (const r of after || []) if (r && r.id) afterById.set(r.id, r);

  let unexplainedDrops = 0;
  let zeroed = 0;
  let count = 0;
  for (const r of before || []) {
    if (!r || !r.id) continue;
    count++;
    const next = afterById.get(r.id);
    if (!next) {
      if (!deleted.has(r.id)) unexplainedDrops++;
      continue;
    }
    const was = Number(r.amount);
    const now = Number(next.amount);
    if (Number.isFinite(was) && was !== 0 && now === 0) zeroed++;
  }
  return { unexplainedDrops, zeroed, before: count };
}

const tooMany = (n: number, of: number) => n >= GUARD_MIN_ROWS && n > of * GUARD_SHARE;

/** Why a change looks wrong, or null when it can be applied. */
export function ledgerChangeProblem(name: string, c: LedgerChange): string | null {
  if (tooMany(c.unexplainedDrops, c.before)) {
    return `${name}: ${c.unexplainedDrops} of ${c.before} rows would disappear without being deleted`;
  }
  if (tooMany(c.zeroed, c.before)) {
    return `${name}: ${c.zeroed} of ${c.before} amounts would turn into 0`;
  }
  return null;
}

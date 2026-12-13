// Where a goal's money is kept: one account, several, or none ("not linked").
//
// A goal lists its places in `keptIn` (account ids, plus NOT_LINKED). Each saving or withdrawal is
// in one of them (`bankId` on the entry). With a single place everything is there, whatever the
// entries say. An entry without a usable `bankId` (older entries, or an account taken off the
// goal) counts in the goal's first place.
//
// The rule: an account never holds more for goals than its balance. The server checks the same
// in backend/src/sync/goal-places.ts.

import type { Goal, SavingsEntry } from './services/goalPacingService';

export const NOT_LINKED = 'none';

type GoalLike = Pick<Goal, 'id' | 'entries'> & { keptIn?: string[] | null; linkedBankId?: string | null };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The goal's places in order. [] means not linked at all. */
export function placesOf(goal: Pick<GoalLike, 'keptIn' | 'linkedBankId'>): string[] {
  if (Array.isArray(goal.keptIn) && goal.keptIn.length) return Array.from(new Set(goal.keptIn));
  return goal.linkedBankId ? [goal.linkedBankId] : [];
}

/** The first real account (what older app versions read as the goal's one account). */
export function primaryAccount(places: string[]): string | undefined {
  return places.find((p) => p !== NOT_LINKED);
}

/** The real accounts among the places. */
export const accountsOf = (goal: Pick<GoalLike, 'keptIn' | 'linkedBankId'>): string[] => placesOf(goal).filter((p) => p !== NOT_LINKED);

/** Where an entry's money is. */
export function placeOfEntry(places: string[], entry: Pick<SavingsEntry, 'bankId'>): string {
  if (places.length === 0) return NOT_LINKED;
  if (places.length === 1) return places[0];
  const id = entry.bankId === null ? NOT_LINKED : entry.bankId;
  return id && places.includes(id) ? id : places[0];
}

const signed = (e: SavingsEntry) => (e.type === 'withdraw' ? -Number(e.amount) : Number(e.amount)) || 0;

/** What this goal keeps in each place (never below 0 per place). `skipTxnId`: leave out that payment's entry. */
export function heldByPlace(goal: GoalLike, places: string[] = placesOf(goal), skipTxnId?: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of places.length ? places : [NOT_LINKED]) out[p] = 0;
  for (const e of goal.entries || []) {
    if (skipTxnId && e.sourceTxnId === skipTxnId) continue;
    const p = placeOfEntry(places, e);
    out[p] = (out[p] || 0) + signed(e);
  }
  for (const p of Object.keys(out)) out[p] = Math.max(0, round2(out[p]));
  return out;
}

/** What this goal keeps in one place. */
export const heldIn = (goal: GoalLike, place: string): number => heldByPlace(goal)[place] || 0;

/** What all these goals keep in one account. */
export function heldInAccount(goals: GoalLike[], accountId: string, skipTxnId?: string | null): number {
  return round2(goals.reduce((n, g) => n + (heldByPlace(g, placesOf(g), skipTxnId)[accountId] || 0), 0));
}

/** Money in an account that goals don't hold yet (never below 0). */
export function freeInAccount(balance: number, goals: GoalLike[], accountId: string, skipTxnId?: string | null): number {
  return Math.max(0, round2((Number(balance) || 0) - heldInAccount(goals, accountId, skipTxnId)));
}

/** Goals that keep money in (or are set to use) this account. */
export const goalsInAccount = <G extends GoalLike>(goals: G[], accountId: string): G[] =>
  goals.filter((g) => placesOf(g).includes(accountId));

/**
 * Changing a goal's places can move its money (one place holds everything; an account taken off
 * passes its share to the first place). Per account that would hold more than now: how much more.
 * Each must fit in that account's free money.
 */
export function placeIncreases(goal: GoalLike, nextPlaces: string[]): Record<string, number> {
  const before = heldByPlace(goal);
  const after = heldByPlace(goal, nextPlaces);
  const up: Record<string, number> = {};
  for (const [p, v] of Object.entries(after)) {
    if (p === NOT_LINKED) continue;
    const more = round2(v - (before[p] || 0));
    if (more > 0) up[p] = more;
  }
  return up;
}

/** The places list to save: only "not linked" is the same as not linked at all. */
export const normalizePlaces = (places: string[]): string[] => {
  const list = Array.from(new Set(places));
  return list.length === 1 && list[0] === NOT_LINKED ? [] : list;
};

// Where a goal's money is kept: one account, several, or none ("not linked").
//
// A goal lists its places in `keptIn` (account ids, plus NOT_LINKED for money kept nowhere in
// particular). Each saving or withdrawal is in one of them (`bankId` on the entry). With a single
// place everything is there, whatever the entries say. An entry without a usable `bankId` (older
// entries, or an account taken off the goal) counts in the goal's first place.
//
// The rule: an account never holds more for goals than its balance. Pure helpers; SyncService
// does the reads and writes. The app has the same rules in src/features/goals/goalAccounts.ts.

import { savedFromEntries, freeBalance, type GoalEntryLike } from './goal-link';

export const NOT_LINKED = 'none';

export interface GoalPlacesLike {
  id: string;
  kept_in?: unknown;
  keptIn?: unknown;
  linked_bank_id?: string | null;
  linkedBankId?: string | null;
  entries?: unknown;
}

const ID = /^[A-Za-z0-9_.:-]{1,80}$/;

/** The goal's places in order. [] means not linked at all. */
export function placesOf(goal: GoalPlacesLike): string[] {
  const raw = goal.keptIn ?? goal.kept_in;
  if (Array.isArray(raw) && raw.length) {
    const list = raw.filter((x): x is string => typeof x === 'string' && ID.test(x));
    if (list.length) return Array.from(new Set(list));
  }
  const single = goal.linkedBankId ?? goal.linked_bank_id;
  return single ? [single] : [];
}

/** Cleans a keptIn list from a request. Returns an error message, or the list. */
export function parsePlaces(raw: unknown): string[] | string {
  if (!Array.isArray(raw)) return 'Choose where this money is kept.';
  const valid = raw.filter((x): x is string => typeof x === 'string' && ID.test(x));
  if (valid.length !== raw.length) return 'Choose where this money is kept.';
  const list = Array.from(new Set(valid));
  if (list.length > 10) return 'Choose up to 10 places for one goal.';
  // Only "not linked" is the same as not linked at all
  return list.length === 1 && list[0] === NOT_LINKED ? [] : list;
}

/** The account a goal reads as "linked" for older app versions: its first real account. */
export function primaryAccount(places: string[]): string | null {
  return places.find((p) => p !== NOT_LINKED) ?? null;
}

/** Where an entry's money is. */
export function placeOfEntry(places: string[], entry: { bankId?: string | null }): string {
  if (places.length === 0) return NOT_LINKED;
  if (places.length === 1) return places[0];
  const id = entry.bankId === null ? NOT_LINKED : entry.bankId;
  return id && places.includes(id) ? id : places[0];
}

const entriesOf = (goal: GoalPlacesLike): GoalEntryLike[] =>
  Array.isArray(goal.entries) ? (goal.entries as GoalEntryLike[]) : [];

/** What this goal keeps in each place (never below 0 per place). */
export function heldByPlace(goal: GoalPlacesLike, places: string[] = placesOf(goal)): Record<string, number> {
  const by: Record<string, GoalEntryLike[]> = {};
  for (const e of entriesOf(goal)) {
    const p = placeOfEntry(places, e as any);
    (by[p] ||= []).push(e);
  }
  const out: Record<string, number> = {};
  for (const p of places.length ? places : [NOT_LINKED]) out[p] = savedFromEntries(by[p] || []);
  return out;
}

/** What all these goals keep in one account. */
export function heldInAccount(goals: GoalPlacesLike[], accountId: string): number {
  return goals.reduce((n, g) => n + (heldByPlace(g)[accountId] || 0), 0);
}

/** Money in an account that goals don't hold yet. */
export function freeInAccount(balance: number, goals: GoalPlacesLike[], accountId: string): number {
  return freeBalance(balance, heldInAccount(goals, accountId));
}

/**
 * Changing a goal's places can move its money (a single place holds everything; an account taken
 * off passes its share to the first place). Returns, per account that would hold more than before,
 * how much more: each must fit in that account's free money.
 */
export function placeIncreases(goal: GoalPlacesLike, nextPlaces: string[]): Record<string, number> {
  const before = heldByPlace(goal);
  const after = heldByPlace(goal, nextPlaces);
  const up: Record<string, number> = {};
  for (const [p, v] of Object.entries(after)) {
    if (p === NOT_LINKED) continue;
    const more = Math.round((v - (before[p] || 0)) * 100) / 100;
    if (more > 0) up[p] = more;
  }
  return up;
}

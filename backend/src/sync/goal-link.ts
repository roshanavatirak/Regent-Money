// A payment tagged into a goal (docs/plans/payment-to-goal.md): the goal gets a 'save' entry
// (money in) or a 'withdraw' entry (money out) that remembers the payment it came from
// (sourceTxnId), so editing, re-tagging or deleting the payment changes the goal too.
//
// Pure helpers over a goal's `entries` array; SyncService does the reads and writes.

export type GoalLinkKind = 'transaction' | 'income';
export type GoalLinkType = 'save' | 'withdraw';

export interface GoalEntryLike {
  id: string;
  amount: number | string;
  at: string;
  type: string;
  note?: string;
  sourceTxnId?: string;
  sourceKind?: GoalLinkKind;
  bankId?: string | null;
}

/** Saved amount from the entries: everything added minus everything taken out, never below 0. */
export function savedFromEntries(
  entries: GoalEntryLike[] | null | undefined,
): number {
  const total = (entries || []).reduce((acc, e) => {
    const v = parseFloat(String(e?.amount ?? 0)) || 0;
    return acc + (e?.type === 'withdraw' ? -v : v);
  }, 0);
  return Math.max(0, Math.round(total * 100) / 100);
}

/** Money in an account not yet held by its goals (balance minus what they hold), never below 0. */
export function freeBalance(balance: number, held: number): number {
  const free = (Number(balance) || 0) - (Number(held) || 0);
  return Math.max(0, Math.round(free * 100) / 100);
}

/** The entries without the one(s) that came from this payment. */
export function withoutPayment<T extends GoalEntryLike>(
  entries: T[] | null | undefined,
  txnId: string,
): T[] {
  return (entries || []).filter((e) => !e || e.sourceTxnId !== txnId);
}

export function hasPayment(
  entries: GoalEntryLike[] | null | undefined,
  txnId: string,
): boolean {
  return (entries || []).some((e) => e && e.sourceTxnId === txnId);
}

/** 'achieved' once saved reaches the target, back to 'active' when it drops under it. */
export function statusFor(
  current: string | null | undefined,
  saved: number,
  target: number,
): string {
  const status = current || 'active';
  if (target > 0 && saved >= target && status === 'active') return 'achieved';
  if (saved < target && status === 'achieved') return 'active';
  return status;
}

export interface GoalLinkInput {
  txnId: string;
  kind: GoalLinkKind;
  goalId: string | null;
  amount?: number;
  type?: GoalLinkType;
  entryId?: string;
  note?: string;
  at?: string;
  /** The account the payment was tagged from: the goal's money lands there if the goal is kept in it. */
  bankId?: string;
}

const ID = /^[A-Za-z0-9_.:-]{1,80}$/;
const DAY = /^\d{4}-\d{2}-\d{2}/;

/** Checks the body of PUT /sync/goal-link. Returns an error message, or the cleaned input. */
export function parseGoalLink(raw: unknown): GoalLinkInput | string {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  const txnId = typeof body.txnId === 'string' ? body.txnId : '';
  if (!ID.test(txnId)) return 'Send the payment id.';
  const kind: GoalLinkKind | null =
    body.kind === 'transaction' || body.kind === 'income' ? body.kind : null;
  if (!kind) return 'Send the payment kind.';
  if (body.goalId === null || body.goalId === undefined || body.goalId === '') {
    return { txnId, kind, goalId: null };
  }
  const goalId =
    typeof body.goalId === 'string' && ID.test(body.goalId) ? body.goalId : '';
  if (!goalId) return 'Choose a goal.';
  const amountRaw =
    typeof body.amount === 'number' || typeof body.amount === 'string'
      ? body.amount
      : '';
  const amount = Math.round(parseFloat(String(amountRaw)) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e11)
    return 'Amount must be greater than 0.';
  const type: GoalLinkType = body.type === 'withdraw' ? 'withdraw' : 'save';
  const entryId =
    typeof body.entryId === 'string' && ID.test(body.entryId)
      ? body.entryId
      : undefined;
  const note =
    typeof body.note === 'string'
      ? body.note.trim().slice(0, 120) || undefined
      : undefined;
  const at =
    typeof body.at === 'string' && DAY.test(body.at)
      ? body.at.slice(0, 10)
      : undefined;
  const bankId =
    typeof body.bankId === 'string' && ID.test(body.bankId) ? body.bankId : undefined;
  return { txnId, kind, goalId, amount, type, entryId, note, at, bankId };
}

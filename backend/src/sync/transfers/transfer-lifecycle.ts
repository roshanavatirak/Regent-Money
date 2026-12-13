/**
 * Self transfers: what happens to the other side when the user changes one side
 * (docs/plans/self-transfer-linking.md, "Keeping both legs true"). Pure: no database.
 *
 * | Change on one side            | Other side                                                   |
 * |-------------------------------|--------------------------------------------------------------|
 * | Amount or date                | Added by the app (mirrored): follows. Seen (observed): unlink |
 * | Its own account               | Other side's counter account follows                         |
 * | Tag away from Self transfer   | Unlink. A mirrored side is deleted; a seen one re-tagged      |
 * | Delete, "Delete both sides"   | Deleted                                                       |
 * | Delete, "Only this side"      | Unlinked; a mirrored side is always deleted with it           |
 */
import type { TransferOrigin } from './transfer-rules';

export interface LegState {
  amount: number;
  timestamp: number;
  bankProfileId: string | null;
  category: string | null;
  isDeleted: boolean;
}

export type DeleteScope = 'both' | 'this';

export interface OtherLegPlan {
  /** keep: still linked; unlink: both sides leave the transfer; delete: the other side goes. */
  other: 'keep' | 'unlink' | 'delete';
  /** A mirrored side takes the new amount / date. */
  follow?: { amount?: number; timestamp?: number };
  /** The other side's counter account (this side moved to another account). */
  counterAccountId?: string;
  /** The other side, now on its own, gets a tag from the category engine. */
  retag?: boolean;
}

const sameAmount = (a: number, b: number) => Math.abs(Number(a) - Number(b)) < 0.01;

export function planOtherLeg(input: {
  before: LegState;
  after: LegState;
  otherOrigin: TransferOrigin | null;
  otherBankProfileId: string | null;
  deleteScope?: DeleteScope;
}): OtherLegPlan {
  const { before, after, otherBankProfileId } = input;
  const mirrored = input.otherOrigin === 'mirrored';
  const leave = (): OtherLegPlan => (mirrored ? { other: 'delete' } : { other: 'unlink' });

  if (after.isDeleted && !before.isDeleted) {
    return input.deleteScope === 'both' || mirrored ? { other: 'delete' } : { other: 'unlink' };
  }
  if (after.isDeleted) return { other: 'keep' }; // already deleted: nothing changed

  if (String(after.category || '') !== 'self_transfer') {
    return mirrored ? { other: 'delete' } : { other: 'unlink', retag: true };
  }

  const bankChanged = (before.bankProfileId ?? null) !== (after.bankProfileId ?? null);
  // Moved to no account, or to the other side's own account: no longer a transfer between two
  if (bankChanged && (!after.bankProfileId || after.bankProfileId === otherBankProfileId)) return leave();

  const plan: OtherLegPlan = { other: 'keep' };
  const amountChanged = !sameAmount(before.amount, after.amount);
  const timeChanged = Number(before.timestamp) !== Number(after.timestamp);
  if (amountChanged || timeChanged) {
    if (!mirrored) return { other: 'unlink' }; // two real entries that no longer match
    plan.follow = {};
    if (amountChanged) plan.follow.amount = after.amount;
    if (timeChanged) plan.follow.timestamp = after.timestamp;
  }
  if (bankChanged && after.bankProfileId) plan.counterAccountId = after.bankProfileId;
  return plan;
}

/** The tag a side gets when it leaves a transfer and the category engine only says "self transfer". */
export const fallbackTag = (kind: 'debit' | 'credit') => (kind === 'debit' ? 'miscellaneous' : 'money_received');

import type { Goal } from './goalPacingService';
import { freeInAccount, goalsInAccount, heldByPlace, heldInAccount, placesOf } from '../goalAccounts';
import type { BankProfileType } from '../../../store';
import { formatIndianFullRupees, formatIndianCompactRupees } from './goalNudgeTemplates';

export interface BankAllocationSummary {
  bankId: string;
  bankName: string;
  suffix: string;
  totalBalance: number;
  totalAllocated: number;
  unallocatedBalance: number;
  isOverallocated: boolean;
  deficitAmount: number;
  linkedGoalsCount: number;
}

/**
 * Calculates allocation summary for a specific bank account across all goals.
 */
export function getBankAllocationSummary(
  bank: BankProfileType,
  allGoals: Goal[]
): BankAllocationSummary {
  const linkedGoals = goalsInAccount(allGoals, bank.id);
  const totalAllocated = heldInAccount(allGoals, bank.id);
  const balance = Number(bank.currentBalance) || 0;
  const diff = balance - totalAllocated;

  return {
    bankId: bank.id,
    bankName: bank.bankName || 'Savings Account',
    suffix: bank.accountNumberSuffix || '',
    totalBalance: balance,
    totalAllocated,
    unallocatedBalance: Math.max(0, diff),
    isOverallocated: diff < 0,
    deficitAmount: diff < 0 ? Math.abs(diff) : 0,
    linkedGoalsCount: linkedGoals.length,
  };
}

/**
 * Can `amount` more go into this account for a goal? Goals never hold more in an account than its
 * balance, so it must fit in what's free (balance minus what every goal keeps there).
 */
export function validateBankDeposit(
  bank: BankProfileType,
  allGoals: Goal[],
  amount: number,
): { valid: boolean; maxAllowed: number; errorMessage?: string } {
  const maxAllowed = freeInAccount(Number(bank.currentBalance) || 0, allGoals, bank.id);
  if (amount <= maxAllowed) return { valid: true, maxAllowed };
  const bankTitle = `${bank.bankName || 'Bank'}${bank.accountNumberSuffix ? ` ••${bank.accountNumberSuffix}` : ''}`;
  return {
    valid: false,
    maxAllowed,
    errorMessage: `Only ${formatIndianFullRupees(maxAllowed)} is free in ${bankTitle}.`,
  };
}

/** What this goal keeps in this account. */
export const goalHeldInBank = (goal: Goal, bankId: string): number => heldByPlace(goal, placesOf(goal))[bankId] || 0;

/**
 * Human-friendly subtitle for a bank option in selector
 */
export function formatBankOptionSubtitle(summary: BankAllocationSummary): string {
  if (summary.isOverallocated) {
    return `Deficit: -${formatIndianCompactRupees(summary.deficitAmount)} · Balance: ${formatIndianCompactRupees(summary.totalBalance)}`;
  }
  return `${formatIndianCompactRupees(summary.unallocatedBalance)} unallocated · ${formatIndianCompactRupees(summary.totalBalance)} total`;
}

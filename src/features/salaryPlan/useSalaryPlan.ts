// Everything the salary plan screens need: the saved plan, the salary to plan with, this
// cycle's rupees per part, and what has gone to each part so far.

import { useMemo } from 'react';
import { useAuthStore, useBankStore, useBudgetStore, useGoalsStore, useIncomeStore, usePeerStore, useTransactionStore } from '../../store';
import { authService } from '../../services/authService';
import { useMoneyCycleStore } from '../../store/moneyCycleStore';
import { useMoneyCycle } from '../../hooks/useMoneyCycle';
import { salaryCreditsFrom } from '../../services/moneyCycleService';
import { isExcludedFromBudget, spendAmount } from '../../utils/budget';
import { bucketBudgetError, budgetLimit, bucketTotals, bucketCategorySpend, emptyPlan, movedBuckets, planAmounts, plannedSalary, type Bucket, type SalaryPlan } from './salaryPlanModel';

/** Bucket colours: dark green, amber, blue (lighter shades on dark backgrounds). */
export const bucketColors = (isDark: boolean) => ({
  need: isDark ? '#8FD14F' : '#1F6F31',
  want: isDark ? '#FFB547' : '#F08C00',
  save: isDark ? '#7DB8FF' : '#1450A3',
  needBg: isDark ? 'rgba(143,209,79,0.16)' : '#E1F5E6',
  wantBg: isDark ? 'rgba(255,181,71,0.16)' : '#FFF1D6',
  saveBg: isDark ? 'rgba(125,184,255,0.16)' : '#DCEBFF',
});

export function useSalaryPlan() {
  const plan = useMoneyCycleStore((s) => s.salaryPlan) ?? null;
  const { cycle } = useMoneyCycle();
  const incomes = useIncomeStore((s) => s.incomeRecords);
  const transactions = useTransactionStore((s) => s.transactions);
  const goals = useGoalsStore((s) => s.goals);
  const banks = useBankStore((s) => s.bankProfiles);
  // Split bills change how much of a payment counts
  const peerEntries = usePeerStore((s) => s.entries);

  // The salary lives on the profile ("Monthly income"): editing it here or there changes both
  const profileIncome = useAuthStore((s) => Number(s.user?.currentIncome) || 0);

  const working: SalaryPlan = plan ?? emptyPlan();
  const credits = useMemo(() => salaryCreditsFrom(incomes), [incomes]);
  // Profile first; a salary typed in an older version of the plan next; else the one seen in SMS
  const typedSalary = profileIncome > 0 ? profileIncome : working.salary;
  const salary = useMemo(() => plannedSalary({ salary: typedSalary }, credits, cycle.start), [typedSalary, credits, cycle.start]);

  // Where the salary was seen: "31 Oct · HDFC"
  const seenFrom = useMemo(() => {
    if (!salary?.seenAt) return null;
    const inc = incomes.find((i: any) => Number(i.timestamp) === salary.seenAt);
    const bank = inc ? banks.find((b) => b.id === inc.bankProfileId) : undefined;
    return { at: salary.seenAt, bank: bank ? String(bank.bankName || '').split(/\s+/)[0] : null };
  }, [salary, incomes, banks]);

  const amounts = salary ? planAmounts(working, salary.amount) : null;

  // Most the monthly budget can be (Needs + Wants with a plan on, else the salary)
  const limit = budgetLimit(plan, amounts, salary?.amount);

  // This month's overall budget: a new split must leave room for it in Needs + Wants
  const budgets = useBudgetStore((s) => s.budgets);
  const currentOverall = useMemo(() => {
    const now = Date.now();
    const t = (v: unknown) => (typeof v === 'number' ? v : new Date(v as any).getTime());
    return (
      budgets.find(
        (x) => x.isOverall && (!x.periodType || x.periodType === 'monthly') && x.startDate != null && x.endDate != null && now >= t(x.startDate) && now <= t(x.endDate),
      ) ?? null
    );
  }, [budgets]);
  const currentBudget = currentOverall ? Number(currentOverall.limitAmount) || 0 : null;
  // This month's category budgets: each Needs / Wants part must cover its own categories
  const currentCategoryBudgets = useMemo(() => {
    if (!currentOverall) return [];
    return budgets
      .filter((b) => {
        if (b.isOverall || (b.periodType && b.periodType !== 'monthly')) return false;
        return b.parentBudgetId ? b.parentBudgetId === currentOverall.id : b.period === currentOverall.period;
      })
      .map((b) => ({ id: b.id, category: b.category, amount: Number(b.limitAmount) || 0 }));
  }, [budgets, currentOverall]);

  const totals = useMemo(
    () =>
      bucketTotals({
        transactions,
        goalEntries: goals.flatMap((g: any) => (Array.isArray(g.entries) ? g.entries : [])),
        start: cycle.start,
        end: cycle.end,
        overrides: working.buckets,
        spend: spendAmount,
        excluded: (tx) => isExcludedFromBudget(tx),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [transactions, goals, cycle.start, cycle.end, working.buckets, peerEntries]
  );

  // The categories behind each part's spending, for a part with no category budgets
  const spentBy = useMemo(() => {
    const args = { transactions, start: cycle.start, end: cycle.end, overrides: working.buckets, spend: spendAmount, excluded: (tx: any) => isExcludedFromBudget(tx) };
    return { need: bucketCategorySpend({ ...args, side: 'need' }), want: bucketCategorySpend({ ...args, side: 'want' }) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, cycle.start, cycle.end, working.buckets, peerEntries]);

  const save = (next: SalaryPlan) => useMoneyCycleStore.getState().saveSalaryPlan(next);
  /** Save a salary the user typed to their profile (shown there as Monthly income). */
  const saveSalary = (amount: number) => {
    if (!(amount > 0) || Math.round(amount) === Math.round(profileIncome)) return;
    authService.updateProfile({ currentIncome: Math.round(amount) }).catch(() => {});
  };

  /**
   * Moves a category to Needs, Wants or Savings. Returns why it can't (the part it moves into
   * would have more category budgets than rupees), or null once saved.
   */
  const moveCategory = (category: string, side: Bucket): string | null => {
    const next = movedBuckets(working.buckets, category, side);
    if (plan?.active) {
      const overflow = bucketBudgetError(currentCategoryBudgets, amounts, next, side);
      if (overflow) return overflow;
    }
    save({ ...working, buckets: next });
    return null;
  };

  return { moveCategory, plan, working, cycle, salary, fromProfile: profileIncome > 0, seenFrom, amounts, totals, spentBy, goals, save, saveSalary, limit, currentBudget, currentBudgetId: currentOverall?.id ?? null, currentCategoryBudgets };
}

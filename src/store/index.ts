import { create } from 'zustand';
import { ChatMessage } from '../services/aiService';
import { mmkvStorage } from '../db/mmkv';
import { txShards, incShards, migrateBlobToShards } from '../db/shards';
import { useColorScheme } from 'react-native';
import { migrateGoalsV1toV2 } from '../features/goals/services/goalsMigration';
import type { Goal, SavingsEntry } from '../features/goals/services/goalPacingService';
import { applyPaymentLink } from '../features/goals/goalLink';
import { registerBudgetCategoryLabels } from '../constants/categories';
import { isPfProfile } from '../features/pf/pfLogic';
import { isCreditCardProfile } from '../features/creditCards/creditCardLogic';

// Ensure one-time partition of legacy single blobs into monthly shards
migrateBlobToShards();

function loadCached<T>(key: string, fallback: T): T {
  try {
    const data = mmkvStorage.getObject<T>(key);
    return data !== null && data !== undefined ? data : fallback;
  } catch {
    return fallback;
  }
}

// 1. Transaction Store
export interface TransactionState {
  transactions: any[];
  isLoading: boolean;
  filterCategory: string | null;
  setTransactions: (txs: any[]) => void;
  addTransactionState: (tx: any) => void;
  updateTransactionState: (id: string, updatedFields: any) => void;
  removeTransactionState: (id: string) => void;
  setLoading: (loading: boolean) => void;
  setFilterCategory: (category: string | null) => void;
}

export const useTransactionStore = create<TransactionState>((set) => ({
  transactions: txShards.loadAll(),
  isLoading: false,
  filterCategory: null,
  setTransactions: (transactions) => {
    const seen = new Set<string>();
    const deduplicated: any[] = [];
    for (const t of transactions) {
      if (!t) continue;
      // 1. Primary Key Deduplication: Ensure each transaction ID is added at most once
      if (t.id) {
        if (seen.has(`id:${t.id}`)) continue;
        seen.add(`id:${t.id}`);
      }

      // 2. User-confirmed duplicate review approvals MUST always be preserved
      const smsIdStr = String(t.smsId ?? t.sms_id ?? '');
      if (smsIdStr.startsWith('user_confirmed')) {
        deduplicated.push(t);
        continue;
      }

      // 3. Transactions with distinct database IDs are distinct records from PostgreSQL
      if (t.id) {
        deduplicated.push(t);
        continue;
      }

      // 4. Fallback signature deduplication ONLY for draft/unsaved items without a database ID
      const txDate = new Date(Number(t.timestamp) || 0);
      const dayKey = `${txDate.getFullYear()}-${txDate.getMonth()}-${txDate.getDate()}`;
      const normMerchant = (t.merchant || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const sig = `sig:${t.bankProfileId ?? t.bank_profile_id}_${Math.round(parseFloat(t.amount || 0) * 100)}_${normMerchant}_${dayKey}`;

      if (seen.has(sig)) continue;
      seen.add(sig);
      deduplicated.push(t);
    }
    txShards.saveAll(deduplicated);
    set({ transactions: deduplicated });
  },
  addTransactionState: (tx) =>
    set((state) => {
      const updated = [tx, ...state.transactions];
      txShards.upsert(tx);
      return { transactions: updated };
    }),
  updateTransactionState: (id, updatedFields) =>
    set((state) => {
      let targetTx: any = null;
      const updated = state.transactions.map((tx) => {
        if (tx.id === id) {
          targetTx = { ...tx, ...updatedFields };
          return targetTx;
        }
        return tx;
      });
      if (targetTx) {
        txShards.upsert(targetTx);
      }
      return { transactions: updated };
    }),
  removeTransactionState: (id) =>
    set((state) => {
      const target = state.transactions.find((tx) => tx.id === id);
      const updated = state.transactions.filter((tx) => tx.id !== id);
      txShards.remove(id, target?.timestamp);
      return { transactions: updated };
    }),
  setLoading: (isLoading) => set({ isLoading }),
  setFilterCategory: (filterCategory) => set({ filterCategory }),
}));

// 1b. Income Store (Persistent credits/income cache in MMKV)
export interface IncomeRecordType {
  id: string;
  amount: number;
  source: string;
  merchant?: string;
  category: string;
  timestamp: number;
  bankProfileId: string | null;
  updatedAt?: number;
  type: 'credit';
  /** From the bank SMS: "vpa:rohit.c@okaxis" / "acct:4821" (see services/counterpartyResolver.ts). */
  counterpartyKey?: string;
  /** The person or merchant the user linked this to. */
  counterpartyId?: string;
  /** Self transfer: shared with the debit in the other account. */
  transferGroupId?: string;
  /** Self transfer: the account of the other side (set by the server). */
  counterAccountId?: string;
  /** Self transfer: 'mirrored' when the app added this side itself, 'observed' when it was seen. */
  transferOrigin?: 'observed' | 'mirrored';
  /**
   * 'needs_review': a bank SMS credit the parser wasn't sure was money in (a card repayment,
   * a lender's message...). Left out of Money in until the user answers.
   */
  status?: 'needs_review' | 'needs_review_counted' | 'cleared' | null;
  /** Hash of the SMS wording (smsTemplateKey): an answer can be remembered for the next one. */
  templateKey?: string;
  /** SMS identity: matches the row to its message when older rows are re-checked. */
  smsId?: string;
  contentId?: string;
  /** How it reached the app (see utils/transactionSource.ts). */
  detectedFrom?: string;
}

export interface IncomeState {
  incomeRecords: IncomeRecordType[];
  isLoading: boolean;
  setIncomeRecords: (records: IncomeRecordType[]) => void;
  addIncomeRecordState: (record: IncomeRecordType) => void;
  updateIncomeRecordState: (id: string, updatedFields: Partial<IncomeRecordType>) => void;
  removeIncomeRecordState: (id: string) => void;
  setLoading: (loading: boolean) => void;
}

export const useIncomeStore = create<IncomeState>((set) => ({
  incomeRecords: (incShards.loadAll() || []).filter(
    (r) => !(r.amount === 95000 && /^income_\d+_/.test(r.id)),
  ),
  isLoading: false,
  setIncomeRecords: (incomeRecords) => {
    const seen = new Set<string>();
    const deduplicated: IncomeRecordType[] = [];
    for (const r of incomeRecords) {
      if (!r || !r.id) continue;
      if (r.amount === 95000 && /^income_\d+_/.test(r.id)) continue;
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      deduplicated.push({
        ...r,
        category: (r.category && r.category !== 'income') ? r.category : 'money_received',
        merchant: r.merchant || r.source || 'Income',
        source: r.source || r.merchant || 'Income',
        type: 'credit',
      });
    }
    incShards.saveAll(deduplicated);
    set({ incomeRecords: deduplicated });
  },
  addIncomeRecordState: (rec) =>
    set((state) => {
      const normalized: IncomeRecordType = {
        ...rec,
        category: (rec.category && rec.category !== 'income') ? rec.category : 'money_received',
        merchant: rec.merchant || rec.source || 'Income',
        source: rec.source || rec.merchant || 'Income',
        type: 'credit',
      };
      const updated = [normalized, ...state.incomeRecords.filter((r) => r.id !== rec.id)];
      incShards.upsert(normalized);
      return { incomeRecords: updated };
    }),
  updateIncomeRecordState: (id, updatedFields) =>
    set((state) => {
      let target: any = null;
      const updated = state.incomeRecords.map((r) => {
        if (r.id === id) {
          target = { ...r, ...updatedFields };
          return target;
        }
        return r;
      });
      if (target) {
        incShards.upsert(target);
      }
      return { incomeRecords: updated };
    }),
  removeIncomeRecordState: (id) =>
    set((state) => {
      const target = state.incomeRecords.find((r) => r.id === id);
      const updated = state.incomeRecords.filter((r) => r.id !== id);
      incShards.remove(id, target?.timestamp);
      return { incomeRecords: updated };
    }),
  setLoading: (isLoading) => set({ isLoading }),
}));

// 2. Budget Store
export type BudgetPeriodType =
  | 'monthly'
  | 'custom_event'
  | '1_week'
  | '2_week'
  | '3_week'
  | '4_week'
  | '2_month'
  | '3_month'
  | '4_month'
  | '6_month'
  | '1_year'
  | '5_year'
  | 'salary_cycle'
  | 'custom';

export interface BudgetCustomCategory {
  id: string;
  label: string;
  icon: string;
  color: string;
}

export interface BudgetCategory {
  id: string;
  name?: string;
  category: string;
  limitAmount: number;
  spentAmount: number;
  period: string;
  periodType?: BudgetPeriodType;
  startDate?: number;
  endDate?: number;
  isOverall?: boolean;
  fixedObligations?: number;
  parentBudgetId?: string;
  isManuallyActivated?: boolean;
  effectiveStartDate?: number;
  customCategoryDef?: BudgetCustomCategory;
  isPaused?: boolean;
  isDone?: boolean;
}

export interface BudgetState {
  budgets: BudgetCategory[];
  customCategories: BudgetCustomCategory[];
  excludedTransactionIds: string[];
  setBudgets: (budgets: BudgetCategory[]) => void;
  addBudget: (budget: BudgetCategory) => void;
  updateBudget: (id: string, budget: Partial<BudgetCategory>) => void;
  deleteBudget: (id: string) => void;
  updateSpent: (category: string, amount: number) => void;
  addCustomCategory: (cat: BudgetCustomCategory) => void;
  excludeTransactionFromBudget: (txId: string) => void;
  restoreTransactionToBudget: (txId: string) => void;
  clearAllExcludedTransactions: () => void;
  setExcludedTransactionIds: (ids: string[]) => void;
  markBudgetDone: (id: string, isDone?: boolean) => void;
}

export const useBudgetStore = create<BudgetState>((set) => ({
  budgets: loadCached<BudgetCategory[]>('cache_budgets', []),
  customCategories: loadCached<BudgetCustomCategory[]>('cache_budget_custom_categories', []),
  excludedTransactionIds: loadCached<string[]>('cache_budget_excluded_tx_ids', []),
  setBudgets: (budgets) => {
    mmkvStorage.setObject('cache_budgets', budgets);
    set({ budgets });
  },
  setExcludedTransactionIds: (ids) => {
    mmkvStorage.setObject('cache_budget_excluded_tx_ids', ids);
    set({ excludedTransactionIds: ids });
  },
  addBudget: (budget) =>
    set((state) => {
      const updated = [budget, ...state.budgets.filter((b) => b.id !== budget.id)];
      mmkvStorage.setObject('cache_budgets', updated);
      return { budgets: updated };
    }),
  updateBudget: (id, partial) =>
    set((state) => {
      const updated = state.budgets.map((b) => (b.id === id ? { ...b, ...partial } : b));
      mmkvStorage.setObject('cache_budgets', updated);
      return { budgets: updated };
    }),
  deleteBudget: (id) =>
    set((state) => {
      const updated = state.budgets.filter((b) => b.id !== id);
      mmkvStorage.setObject('cache_budgets', updated);
      return { budgets: updated };
    }),
  updateSpent: (category, amount) =>
    set((state) => {
      const updated = state.budgets.map((b) =>
        b.category === category ? { ...b, spentAmount: b.spentAmount + amount } : b
      );
      mmkvStorage.setObject('cache_budgets', updated);
      return { budgets: updated };
    }),
  addCustomCategory: (cat) =>
    set((state) => {
      const filtered = (state.customCategories || []).filter((c) => c.id !== cat.id);
      const updated = [...filtered, cat];
      mmkvStorage.setObject('cache_budget_custom_categories', updated);
      return { customCategories: updated };
    }),
  excludeTransactionFromBudget: (txId) =>
    set((state) => {
      if (state.excludedTransactionIds.includes(txId)) return state;
      const updated = [...state.excludedTransactionIds, txId];
      mmkvStorage.setObject('cache_budget_excluded_tx_ids', updated);
      return { excludedTransactionIds: updated };
    }),
  restoreTransactionToBudget: (txId) =>
    set((state) => {
      const updated = state.excludedTransactionIds.filter((id) => id !== txId);
      mmkvStorage.setObject('cache_budget_excluded_tx_ids', updated);
      return { excludedTransactionIds: updated };
    }),
  clearAllExcludedTransactions: () =>
    set(() => {
      mmkvStorage.setObject('cache_budget_excluded_tx_ids', []);
      return { excludedTransactionIds: [] };
    }),
  markBudgetDone: (id, isDone = true) =>
    set((state) => {
      const updated = state.budgets.map((b) => {
        if (b.id === id || b.parentBudgetId === id) {
          return { ...b, isDone };
        }
        return b;
      });
      mmkvStorage.setObject('cache_budgets', updated);
      return { budgets: updated };
    }),
}));

/**
 * Categories made in Budgets: the ones saved on this phone plus those carried by synced
 * budgets (so a category made on another phone shows up here too). Used by the tag sheet.
 */
export const budgetCustomCategoriesOf = (s: Pick<BudgetState, 'customCategories' | 'budgets'>): BudgetCustomCategory[] => {
  const byId = new Map<string, BudgetCustomCategory>();
  for (const c of [...(s.customCategories || []), ...(s.budgets || []).map((b) => b.customCategoryDef)]) {
    if (c?.id?.startsWith('custom_') && c.label && !byId.has(c.id)) byId.set(c.id, c);
  }
  return [...byId.values()];
};

// Lets getCategory() show "Haircut" (not an id) for payments tagged with a budget category
registerBudgetCategoryLabels(budgetCustomCategoriesOf(useBudgetStore.getState()));
useBudgetStore.subscribe((s) => registerBudgetCategoryLabels(budgetCustomCategoriesOf(s)));

export type { Goal, SavingsEntry };

export interface GoalsState {
  goals: Goal[];
  setGoals: (goals: Goal[]) => void;
  addGoal: (goal: Goal) => void;
  updateGoal: (id: string, updates: Partial<Goal>) => void;
  deleteGoal: (id: string) => void;
  contributeToGoal: (id: string, amount: number, note?: string, bankId?: string | null) => void;
  withdrawFromGoal: (id: string, amount: number, note?: string, bankId?: string | null) => void;
  deleteGoalEntry: (goalId: string, entryId: string) => void;
  /** Tag a payment into a goal, move it, or take it off (`link` null). See features/goals/goalLink.ts. */
  linkPayment: (txnId: string, link: Parameters<typeof applyPaymentLink>[2]) => void;
}

export const useGoalsStore = create<GoalsState>((set) => ({
  goals: migrateGoalsV1toV2(loadCached<any[]>('cache_goals', [])),
  setGoals: (rawGoals) => {
    set((state) => {
      const existingMap = new Map((state.goals || []).map((g) => [g.id, g]));
      const mergedIncoming = (rawGoals || []).map((incoming: any) => {
        const local = existingMap.get(incoming.id);
        if (!local) return incoming;
        return {
          ...local,
          ...incoming,
          // Retain local cover selection and rich properties if incoming doesn't define them
          coverPresetKey: incoming.coverPresetKey !== undefined ? incoming.coverPresetKey : local.coverPresetKey,
          coverImageUri: incoming.coverImageUri !== undefined ? incoming.coverImageUri : local.coverImageUri,
          linkedBankId: incoming.linkedBankId !== undefined ? incoming.linkedBankId : (incoming.linked_bank_id !== undefined ? incoming.linked_bank_id : local.linkedBankId),
          // A server that doesn't send keptIn (older, or one account) leaves this phone's list alone
          // only if it still agrees with the server's one account.
          keptIn: incoming.keptIn !== undefined ? incoming.keptIn : (local.keptIn && (incoming.linkedBankId ?? null) === (local.linkedBankId ?? null) ? local.keptIn : undefined),
          // This phone's history wins; the server's fills in on a fresh install or login.
          entries: (local.entries && local.entries.length > 0) ? local.entries : (incoming.entries || []),
          reminder: incoming.reminder ?? local.reminder,
          committedMonthly: incoming.committedMonthly ?? local.committedMonthly,
          adjustForInflation: incoming.adjustForInflation ?? local.adjustForInflation,
        };
      });
      const goals = migrateGoalsV1toV2(mergedIncoming);
      mmkvStorage.setObject('cache_goals', goals);
      return { goals };
    });
  },
  addGoal: (goal) =>
    set((state) => {
      const migrated = migrateGoalsV1toV2([goal])[0];
      const updated = [migrated, ...state.goals.filter((g) => g.id !== goal.id)];
      mmkvStorage.setObject('cache_goals', updated);
      return { goals: updated };
    }),
  updateGoal: (id, updates) =>
    set((state) => {
      const updated = state.goals.map((g) => {
        if (g.id !== id) return g;
        const merged: any = { ...g, ...updates };
        if (updates.coverImageUri === undefined && 'coverImageUri' in updates) {
          delete merged.coverImageUri;
        }
        if (updates.coverPresetKey === undefined && 'coverPresetKey' in updates) {
          delete merged.coverPresetKey;
        }
        if (updates.linkedBankId === undefined && 'linkedBankId' in updates) {
          delete merged.linkedBankId;
        }
        if (updates.keptIn === undefined && 'keptIn' in updates) {
          delete merged.keptIn;
        }
        if (merged.entries) {
          merged.currentAmount = Math.max(0, merged.entries.reduce((sum: number, e: SavingsEntry) => sum + (e.type === 'withdraw' ? -e.amount : e.amount), 0));
        }
        return merged;
      });
      mmkvStorage.setObject('cache_goals', updated);
      return { goals: updated };
    }),
  deleteGoal: (id) =>
    set((state) => {
      const updated = state.goals.filter((g) => g.id !== id);
      mmkvStorage.setObject('cache_goals', updated);
      return { goals: updated };
    }),
  contributeToGoal: (id, amount, note, bankId) =>
    set((state) => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const updated = state.goals.map((g) => {
        if (g.id !== id) return g;
        const newEntry: SavingsEntry = {
          id: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          amount,
          at: todayStr,
          type: 'save',
          note: note || 'Logged savings',
          ...(bankId !== undefined ? { bankId } : {}),
        };
        const entries = [newEntry, ...(g.entries || [])];
        const newCurrent = Math.max(0, entries.reduce((acc, e) => acc + (e.type === 'withdraw' ? -e.amount : e.amount), 0));
        return {
          ...g,
          entries,
          currentAmount: newCurrent,
          streakMonths: (g.streakMonths || 0) + 1,
          status: newCurrent >= g.targetAmount ? 'completed' : g.status,
        };
      });
      mmkvStorage.setObject('cache_goals', updated);
      return { goals: updated };
    }),
  withdrawFromGoal: (id, amount, note, bankId) =>
    set((state) => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const updated = state.goals.map((g) => {
        if (g.id !== id) return g;
        const newEntry: SavingsEntry = {
          id: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          amount,
          at: todayStr,
          type: 'withdraw',
          note: note || 'Goal withdrawal',
          ...(bankId !== undefined ? { bankId } : {}),
        };
        const entries = [newEntry, ...(g.entries || [])];
        const newCurrent = Math.max(0, entries.reduce((acc, e) => acc + (e.type === 'withdraw' ? -e.amount : e.amount), 0));
        return {
          ...g,
          entries,
          currentAmount: newCurrent,
          status: newCurrent >= g.targetAmount ? 'completed' : (g.status === 'completed' || g.status === 'achieved' ? 'active' : g.status),
        };
      });
      mmkvStorage.setObject('cache_goals', updated);
      return { goals: updated };
    }),
  linkPayment: (txnId, link) =>
    set((state) => {
      const updated = applyPaymentLink(state.goals, txnId, link);
      mmkvStorage.setObject('cache_goals', updated);
      return { goals: updated };
    }),
  deleteGoalEntry: (goalId, entryId) =>
    set((state) => {
      const updated = state.goals.map((g) => {
        if (g.id !== goalId) return g;
        const remainingEntries = (g.entries || []).filter((e) => e.id !== entryId);
        const newCurrent = Math.max(0, remainingEntries.reduce((acc, e) => acc + (e.type === 'withdraw' ? -e.amount : e.amount), 0));
        return {
          ...g,
          entries: remainingEntries,
          currentAmount: newCurrent,
          status: newCurrent >= g.targetAmount ? (g.status || 'completed') : (g.status === 'completed' || g.status === 'achieved' ? 'active' : g.status),
        };
      });
      mmkvStorage.setObject('cache_goals', updated);
      return { goals: updated };
    }),
}));

// 4. AI & Chat Store
export interface AIState {
  weeklyBriefing: string | null;
  chatHistory: ChatMessage[];
  isGeneratingBriefing: boolean;
  isThinking: boolean;
  /** Id of the saved chat that is open in Regent chat (null = new, not saved yet). */
  currentChatId: string | null;
  setCurrentChatId: (id: string | null) => void;
  setWeeklyBriefing: (briefing: string | null) => void;
  setGeneratingBriefing: (val: boolean) => void;
  setThinking: (val: boolean) => void;
  addChatMessage: (msg: ChatMessage) => void;
  setChatHistory: (history: ChatMessage[]) => void;
  updateChatMessage: (index: number, newContent: string) => void;
  clearChatHistory: () => void;
}

export const useAIStore = create<AIState>((set) => ({
  weeklyBriefing: null,
  chatHistory: [],
  isGeneratingBriefing: false,
  isThinking: false,
  currentChatId: null,
  setCurrentChatId: (currentChatId) => set({ currentChatId }),
  setWeeklyBriefing: (weeklyBriefing) => set({ weeklyBriefing }),
  setGeneratingBriefing: (isGeneratingBriefing) => set({ isGeneratingBriefing }),
  setThinking: (isThinking) => set({ isThinking }),
  addChatMessage: (msg) =>
    set((state) => ({
      chatHistory: [
        ...state.chatHistory,
        {
          ...msg,
          id: msg.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: msg.timestamp || Date.now(),
        },
      ],
    })),
  setChatHistory: (chatHistory) => set({ chatHistory }),
  updateChatMessage: (index, newContent) =>
    set((state) => {
      const updated = [...state.chatHistory];
      if (updated[index]) {
        updated[index] = {
          ...updated[index],
          content: newContent,
          timestamp: Date.now(),
          isEdited: true,
        };
      }
      return { chatHistory: updated };
    }),
  clearChatHistory: () => set({ chatHistory: [] }),
}));

// 5. Auth Store
export interface UserProfile {
  id: string;
  email: string | null;
  phone: string | null;
  name: string;
  authProvider: 'local' | 'google' | 'email';
  avatarUrl?: string | null;
  createdAt: number;
  dob?: string | null;
  gender?: string | null;
  occupation?: string | null;
  currentIncome?: number | null;
  incomeSourcesCount?: number | null;
  /** Day salary usually comes, 1–31 (31 = month end). 0 = not fixed (calendar months). null/absent = not set yet. */
  salaryDay?: number | null;
  /** Weekly / every 2 weeks / irregular pay, or a second monthly salary. See utils/moneyCycle PaySchedule. */
  paySchedule?: {
    kind: 'monthly' | 'weekly' | 'fortnightly' | 'irregular';
    weekday?: number | null;
    anchor?: number | null;
    secondPayday?: number | null;
    secondLabel?: string | null;
  } | null;
  /** Yearly costs, "Salary received" marks and the salary plan, synced (see store/moneyCycleStore). */
  moneyCycleData?: {
    yearlyCosts: Array<{ id: string; name: string; amount: number; month: number; category?: string | null }>;
    salaryMarks: number[];
    notCountedTags?: string[];
    salaryPlan?: import('../features/salaryPlan/salaryPlanModel').SalaryPlan | null;
    updatedAt: number;
  } | null;
  /** Subscriptions and their reminder settings, synced (see store/subscriptionStore). */
  subscriptionsData?: {
    subscriptions: import('../features/subscriptions/subscriptionModel').Subscription[];
    dismissed: string[];
    updatedAt: number;
  } | null;
  termsAccepted?: boolean;
  termsAcceptedAt?: number | null;
  /** Versions of the Terms and Privacy policy last agreed to (null: before versions were recorded). */
  termsVersion?: string | null;
  privacyVersion?: string | null;
  /** When the person confirmed they are 18 or older. */
  ageConfirmedAt?: number | null;
  /** False for Google sign-ups that never set a password (Settings offers "Set a password"). */
  hasPassword?: boolean;
  /** When the password was last set or changed (ms), or null when unknown. */
  passwordChangedAt?: number | null;
  role?: 'user' | 'admin' | 'superadmin';
  isBanned?: boolean;
  isScheduledForDeletion?: boolean;
  /** No longer used: deleting an account is never locked. Kept for cached profiles. */
  deletionCooldownUntil?: number | null;
  deletionDeadline?: number | null;
}

export interface AuthState {
  user: UserProfile | null;
  isLoading: boolean;
  setUser: (user: UserProfile | null) => void;
  updateUser: (fields: Partial<UserProfile>) => void;
  setLoading: (loading: boolean) => void;
}

const getInitialAuthUser = (): UserProfile | null => {
  try {
    return (
      mmkvStorage.getObject<UserProfile>('auth_user_profile') ||
      mmkvStorage.getObject<UserProfile>('user_profile') ||
      null
    );
  } catch {
    return null;
  }
};

const initialAuthUser = getInitialAuthUser();

export const useAuthStore = create<AuthState>((set) => ({
  user: initialAuthUser,
  isLoading: initialAuthUser === null,
  setUser: (user) => {
    if (user) {
      mmkvStorage.setObject('auth_user_profile', user);
      mmkvStorage.setObject('user_profile', user);
    } else {
      mmkvStorage.delete('auth_user_profile');
      mmkvStorage.delete('user_profile');
    }
    set({ user });
  },
  updateUser: (fields) =>
    set((state) => {
      if (!state.user) return state;
      const updated = { ...state.user, ...fields };
      mmkvStorage.setObject('auth_user_profile', updated);
      mmkvStorage.setObject('user_profile', updated);
      return { user: updated };
    }),
  setLoading: (isLoading) => set({ isLoading }),
}));

// 6. Bank Store
export interface BankProfileType {
  id: string;
  bankName: string;
  accountNumberSuffix: string;
  currentBalance: number;
  lastSyncTimestamp: number;
  smsSenderId?: string;
  upiId?: string;
  customKeywords?: string;
  accountType?: string;
  smsConsent: boolean;
  /** Last 4 digits of debit cards on this account. */
  debitCardSuffixes?: string[];
  /** Cash wallet only: ATM withdrawals from this time on are added to the wallet by the server. */
  cashTrackingSince?: number;
  /** Credit cards only: the card's limit in rupees (see features/creditCards). */
  creditLimit?: number | null;
  /** Credit cards only: day of the month the bill is due (1-31). */
  billDueDay?: number | null;
  /** Credit cards only: the card's own name ("Regalia Gold"). Cards added before names have none. */
  cardName?: string | null;
}

export { parseDebitCardSuffixes } from '../services/bankMatching';

export interface BankState {
  bankProfiles: BankProfileType[];
  activeBankModalId: string | null;
  setActiveBankModalId: (id: string | null) => void;
  setBankProfiles: (profiles: BankProfileType[]) => void;
  addBankProfileState: (profile: BankProfileType) => void;
  removeBankProfileState: (id: string) => void;
  updateBankProfileState: (profile: BankProfileType) => void;
  updateBankBalance: (id: string, newBalance: number) => void;
}

export const useBankStore = create<BankState>((set) => ({
  bankProfiles: loadCached<BankProfileType[]>('cache_bank_profiles', []),
  activeBankModalId: null,
  setActiveBankModalId: (activeBankModalId) => set({ activeBankModalId }),
  // The PF account and credit cards never join this list (see src/features/pf/pfService.ts and
  // src/features/creditCards): every account picker, budget and SMS matcher reads it, and none
  // of them may use PF, and a card's balance is money owed, not money held.
  setBankProfiles: (profiles) => {
    const bankProfiles = profiles.filter((b) => !isPfProfile(b) && !isCreditCardProfile(b));
    mmkvStorage.setObject('cache_bank_profiles', bankProfiles);
    set({ bankProfiles });
  },
  addBankProfileState: (profile) =>
    set((state) => {
      if (isPfProfile(profile) || isCreditCardProfile(profile)) return {};
      const updated = [profile, ...state.bankProfiles];
      mmkvStorage.setObject('cache_bank_profiles', updated);
      return { bankProfiles: updated };
    }),
  removeBankProfileState: (id) =>
    set((state) => {
      const updated = state.bankProfiles.filter((b) => b.id !== id);
      mmkvStorage.setObject('cache_bank_profiles', updated);
      return { bankProfiles: updated };
    }),
  updateBankProfileState: (profile) =>
    set((state) => {
      const updated = state.bankProfiles.map((b) => (b.id === profile.id ? { ...b, ...profile } : b));
      mmkvStorage.setObject('cache_bank_profiles', updated);
      return { bankProfiles: updated };
    }),
  updateBankBalance: (id, newBalance) =>
    set((state) => {
      const updated = state.bankProfiles.map((b) =>
        b.id === id ? { ...b, currentBalance: newBalance, lastSyncTimestamp: Date.now() } : b
      );
      mmkvStorage.setObject('cache_bank_profiles', updated);
      return { bankProfiles: updated };
    }),
}));

// 7. Theme Store
export type ThemeMode = 'light' | 'dark' | 'system';

export interface ThemeState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  rehydrateTheme: () => Promise<void>;
}

export const useThemeStore = create<ThemeState>((set) => ({
  // Try reading from MMKV synchronously (works when native MMKV is available)
  theme: (mmkvStorage.getString('appearance_theme') as ThemeMode) || 'light',
  setTheme: (theme) => {
    mmkvStorage.setString('appearance_theme', theme);
    set({ theme });
  },
  // Called after async MMKV fallback initializes — restores persisted value
  rehydrateTheme: async () => {
    const stored = mmkvStorage.getString('appearance_theme') as ThemeMode | undefined;
    if (stored && ['light', 'dark', 'system'].includes(stored)) {
      set({ theme: stored });
    }
  },
}));

export const getThemeColors = (isDark: boolean) => {
  if (isDark) {
    return {
      isDark: true,
      background: '#24292e',
      card: '#2b3137',
      text: '#ffffff',
      textSecondary: 'rgba(250, 251, 252, 0.75)',
      textTertiary: 'rgba(250, 251, 252, 0.52)',
      border: 'rgba(250, 251, 252, 0.14)',
      accent: '#2dba4e',
      accentMuted: 'rgba(45, 186, 78, 0.14)',
      inputBackground: '#1e2227',
      inputBorder: 'rgba(250, 251, 252, 0.18)',
      buttonSecondaryBackground: 'rgba(250, 251, 252, 0.10)',
      buttonSecondaryText: '#fafbfc',
      shadowColor: '#000000',
      chatSelfBubble: '#24292e',
      chatBotBubble: 'rgba(45, 186, 78, 0.12)',
      statusBar: 'light' as const,
      danger: '#ff5252',
      warning: '#e3b341',
      divider: 'rgba(250, 251, 252, 0.10)',
    };
  } else {
    return {
      isDark: false,
      background: '#f8fafc',
      card: '#ffffff',
      text: '#0f172a',
      textSecondary: '#475569',
      textTertiary: '#64748b',
      border: '#e2e8f0',
      accent: '#16a34a',
      accentMuted: 'rgba(22, 163, 74, 0.10)',
      inputBackground: '#ffffff',
      inputBorder: '#cbd5e1',
      buttonSecondaryBackground: '#f1f5f9',
      buttonSecondaryText: '#0f172a',
      shadowColor: '#0f172a',
      chatSelfBubble: '#f1f5f9',
      chatBotBubble: 'rgba(22, 163, 74, 0.08)',
      statusBar: 'dark' as const,
      danger: '#dc2626',
      warning: '#d97706',
      divider: '#e2e8f0',
    };
  }
};

// 8. Notification Store
export interface NotificationType {
  id: string;
  userId: string;
  agentId: string | null;
  title: string;
  body: string;
  type: 'anomaly' | 'budget_alert' | 'recommendation' | 'info' | 'review';
  readStatus: boolean;
  payload: any | null;
  createdAt: number;
}

export interface NotificationState {
  notifications: NotificationType[];
  unreadCount: number;
  isLoading: boolean;
  setNotifications: (notifications: NotificationType[]) => void;
  setLoading: (loading: boolean) => void;
  addNotification: (notification: NotificationType) => void;
  markAsReadState: (id: string) => void;
  markAllAsReadState: () => void;
  resolveNotificationState: (id: string, decision?: string) => void;
  deleteNotificationState: (id: string) => void;
}

export const useNotificationStore = create<NotificationState>((set) => ({
  notifications: loadCached<NotificationType[]>('cache_notifications', []),
  unreadCount: (loadCached<NotificationType[]>('cache_notifications', [])).filter((n) => !n.readStatus).length,
  isLoading: false,
  setNotifications: (notifications) => {
    // Preserve local read status if a notification was already read
    const existing = mmkvStorage.getObject<NotificationType[]>('cache_notifications') || [];
    const readIds = new Set(existing.filter((n) => n.readStatus).map((n) => n.id));

    // Deduplicate any existing duplicates (keep latest, unique by ID and title+body)
    const seen = new Set<string>();
    const deduplicated: NotificationType[] = [];
    for (const n of notifications) {
      const isRead = !!(n.readStatus || readIds.has(n.id));
      const updatedN = { ...n, readStatus: isRead };
      const contentKey = `${n.type || ''}|${n.title}|${n.body}`;
      if (!seen.has(contentKey) && !seen.has(n.id)) {
        seen.add(contentKey);
        seen.add(n.id);
        deduplicated.push(updatedN);
      }
    }
    const unreadCount = deduplicated.filter((n) => !n.readStatus).length;
    mmkvStorage.setObject('cache_notifications', deduplicated);
    set({ notifications: deduplicated, unreadCount });
  },
  setLoading: (isLoading) => set({ isLoading }),
  addNotification: (notification) =>
    set((state) => {
      // 0. If notification or identical content was already marked as read, do NOT recreate as unread
      const existing = mmkvStorage.getObject<NotificationType[]>('cache_notifications') || state.notifications || [];
      const wasAlreadyRead = existing.some(
        (n) => (n.id === notification.id || (n.title === notification.title && n.body === notification.body)) && n.readStatus
      );
      if (wasAlreadyRead) {
        return state;
      }

      // 1. Deduplicate by exact notification ID
      if (state.notifications.some((n) => n.id === notification.id)) {
        return state;
      }
      // 2. Deduplicate identical title and body
      if (state.notifications.some((n) => n.title === notification.title && n.body === notification.body)) {
        return state;
      }
      // 3. Deduplicate salary cycle nudge for the same salary credit. Same amount alone is not
      // enough: a fixed salary repeats every month and each payday should get its own nudge.
      if (
        notification.payload?.isSalaryCycleNudge &&
        state.notifications.some(
          (n) =>
            n.payload?.isSalaryCycleNudge &&
            Math.abs(Number(n.payload?.amount || 0) - Number(notification.payload?.amount || 0)) < 1 &&
            Math.abs(Number(n.createdAt || 0) - Number(notification.createdAt || 0)) <= 15 * 24 * 60 * 60 * 1000
        )
      ) {
        return state;
      }

      const updated = [notification, ...state.notifications];
      mmkvStorage.setObject('cache_notifications', updated);
      return {
        notifications: updated,
        unreadCount: state.unreadCount + (notification.readStatus ? 0 : 1),
      };
    }),
  markAsReadState: (id) =>
    set((state) => {
      let isChanged = false;
      const updated = state.notifications.map((n) => {
        if (n.id === id && !n.readStatus) {
          isChanged = true;
          return { ...n, readStatus: true };
        }
        return n;
      });
      mmkvStorage.setObject('cache_notifications', updated);
      return {
        notifications: updated,
        unreadCount: isChanged ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
      };
    }),
  markAllAsReadState: () =>
    set((state) => {
      const updated = state.notifications.map((n) =>
        n.type === 'review' ? n : { ...n, readStatus: true }
      );
      mmkvStorage.setObject('cache_notifications', updated);
      return {
        notifications: updated,
        unreadCount: updated.filter((n) => !n.readStatus).length,
      };
    }),
  resolveNotificationState: (id, decision) =>
    set((state) => {
      const updated = state.notifications.map((n) => {
        if (n.id === id) {
          return {
            ...n,
            readStatus: true,
            payload: {
              ...(n.payload || {}),
              resolved: true,
              decision,
            },
          };
        }
        return n;
      });
      mmkvStorage.setObject('cache_notifications', updated);
      return {
        notifications: updated,
        unreadCount: updated.filter((n) => !n.readStatus).length,
      };
    }),
  deleteNotificationState: (id) =>
    set((state) => {
      const target = state.notifications.find((n) => n.id === id);
      const isUnread = target ? !target.readStatus : false;
      const updated = state.notifications.filter((n) => n.id !== id);
      mmkvStorage.setObject('cache_notifications', updated);
      return {
        notifications: updated,
        unreadCount: isUnread ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
      };
    }),
}));

export const useTheme = () => {
  const theme = useThemeStore((state) => state.theme);
  const systemColorScheme = useColorScheme();
  const isDark = theme === 'system' ? systemColorScheme === 'dark' : theme === 'dark';
  const colors = getThemeColors(isDark);
  return { theme, isDark, colors };
};

// 9. Analytics & Net Worth Cache Store
export interface NetWorthSnapshotType {
  [key: string]: any;
  timestamp: number;
  netWorth: number;
  monthLabel: string;
}

export interface AnalyticsState {
  snapshots: NetWorthSnapshotType[];
  incomeCurrentMonth: number;
  lastFetchTime: number;
  setSnapshots: (snapshots: NetWorthSnapshotType[]) => void;
  setIncomeCurrentMonth: (amount: number) => void;
  setLastFetchTime: (time: number) => void;
}

export const useAnalyticsStore = create<AnalyticsState>((set) => ({
  snapshots: loadCached<NetWorthSnapshotType[]>('cache_net_worth_snapshots', []),
  incomeCurrentMonth: (() => {
    const val = mmkvStorage.getNumber('cache_monthly_income');
    return val === 95000 || !val || isNaN(val) ? 0 : val;
  })(),
  lastFetchTime: 0,
  setSnapshots: (snapshots) => {
    mmkvStorage.setObject('cache_net_worth_snapshots', snapshots);
    set({ snapshots });
  },
  setIncomeCurrentMonth: (incomeCurrentMonth) => {
    const safe = incomeCurrentMonth === 95000 || !incomeCurrentMonth || isNaN(incomeCurrentMonth) ? 0 : incomeCurrentMonth;
    mmkvStorage.setNumber('cache_monthly_income', safe);
    set({ incomeCurrentMonth: safe });
  },
  setLastFetchTime: (lastFetchTime) => set({ lastFetchTime }),
}));

// Rehydrate all stores synchronously/asynchronously after MMKV storage init
export const rehydrateAllStores = async () => {
  try {
    const txs = mmkvStorage.getObject<any[]>('cache_transactions');
    if (txs && txs.length > 0) useTransactionStore.getState().setTransactions(txs);

    const incomes = mmkvStorage.getObject<IncomeRecordType[]>('cache_income_records');
    if (incomes && incomes.length > 0) useIncomeStore.getState().setIncomeRecords(incomes);

    const budgets = mmkvStorage.getObject<BudgetCategory[]>('cache_budgets');
    if (budgets && budgets.length > 0) useBudgetStore.getState().setBudgets(budgets);

    const goals = mmkvStorage.getObject<Goal[]>('cache_goals');
    if (goals && goals.length > 0) useGoalsStore.getState().setGoals(goals);

    const banks = mmkvStorage.getObject<BankProfileType[]>('cache_bank_profiles');
    if (banks && banks.length > 0) useBankStore.getState().setBankProfiles(banks);

    const snaps = mmkvStorage.getObject<NetWorthSnapshotType[]>('cache_net_worth_snapshots');
    if (snaps && snaps.length > 0) useAnalyticsStore.getState().setSnapshots(snaps);

    const inc = mmkvStorage.getNumber('cache_monthly_income');
    if (inc === 95000) {
      mmkvStorage.delete('cache_monthly_income');
      useAnalyticsStore.getState().setIncomeCurrentMonth(0);
    } else if (typeof inc === 'number' && !isNaN(inc)) {
      useAnalyticsStore.getState().setIncomeCurrentMonth(inc);
    }

    const notifs = mmkvStorage.getObject<NotificationType[]>('cache_notifications');
    if (notifs && Array.isArray(notifs) && notifs.length > 0) {
      useNotificationStore.getState().setNotifications(notifs);
    }

    // Rehydrate Peer / Borrow & Lend store and reconcile any peer transactions
    try {
      const { usePeerStore } = require('./peerStore');
      usePeerStore.getState().rehydrate();
      const allTxs = txs || useTransactionStore.getState().transactions || [];
      if (allTxs.length > 0) {
        usePeerStore.getState().reconcileWithTransactions(allTxs);
      }
    } catch (peerErr) {
      console.warn('[Store] Peer rehydration notice:', peerErr);
    }

    await useSecurityStore.getState().rehydrateSecurity();
  } catch (e) {
    console.error('[Store] Rehydration error:', e);
  }
};

// 9. Global Custom Confirmation Dialog Store
export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  showCloseButton?: boolean;
  isDestructive?: boolean;
  icon?: 'trash-2' | 'alert-triangle' | 'help-circle' | 'info' | 'log-out' | string;
  /** A switch above the buttons (e.g. "Change Kotak balance"); its state goes to onConfirm. */
  toggle?: { label: string; value: boolean; messageWhenOff?: string };
  onConfirm: (toggleOn?: boolean) => void | Promise<void>;
  onCancel?: () => void;
  onDismiss?: () => void;
}

export interface ConfirmState {
  visible: boolean;
  options: ConfirmOptions | null;
  loading: boolean;
  showConfirm: (options: ConfirmOptions) => void;
  hideConfirm: () => void;
  setLoading: (loading: boolean) => void;
}

export const useConfirmStore = create<ConfirmState>((set) => ({
  visible: false,
  options: null,
  loading: false,
  showConfirm: (options) => set({ visible: true, options, loading: false }),
  hideConfirm: () => set({ visible: false, options: null, loading: false }),
  setLoading: (loading) => set({ loading }),
}));

export const showGlobalConfirm = (options: ConfirmOptions) => {
  useConfirmStore.getState().showConfirm(options);
};

export const showGlobalAlert = (
  title: string,
  message?: string,
  onOk?: () => void,
  options?: Partial<ConfirmOptions>
) => {
  const isSuccess = /complete|success|imported|added|saved|up to date/i.test(title);
  useConfirmStore.getState().showConfirm({
    title,
    message: message || '',
    confirmText: 'OK',
    icon: options?.icon || (isSuccess ? 'check-circle' : 'info'),
    onConfirm: onOk || (() => {}),
    ...options,
  });
};

// 10. Security & Biometrics Store
export type AutoLockTimeout = 1 | 5 | 10;

export interface SecurityState {
  biometricsEnabled: boolean;
  autoLockTimeout: AutoLockTimeout;
  isLocked: boolean;
  lastBackgroundTimestamp: number | null;
  setBiometricsEnabled: (enabled: boolean) => void;
  setAutoLockTimeout: (timeout: AutoLockTimeout) => void;
  setLocked: (locked: boolean) => void;
  setLastBackgroundTimestamp: (timestamp: number | null) => void;
  rehydrateSecurity: () => Promise<void>;
}

export const useSecurityStore = create<SecurityState>((set) => ({
  biometricsEnabled: mmkvStorage.getBoolean('security_biometrics_enabled') ?? false,
  autoLockTimeout: ((mmkvStorage.getNumber('security_auto_lock_timeout') as AutoLockTimeout) || 1),
  isLocked: false,
  lastBackgroundTimestamp: mmkvStorage.getNumber('security_last_bg_time') ?? null,

  setBiometricsEnabled: (enabled) => {
    mmkvStorage.setBoolean('security_biometrics_enabled', enabled);
    set({ biometricsEnabled: enabled });
  },

  setAutoLockTimeout: (timeout) => {
    mmkvStorage.setNumber('security_auto_lock_timeout', timeout);
    set({ autoLockTimeout: timeout });
  },

  setLocked: (isLocked) => set({ isLocked }),
  setLastBackgroundTimestamp: (timestamp) => {
    if (timestamp) {
      mmkvStorage.setNumber('security_last_bg_time', timestamp);
    } else {
      mmkvStorage.delete('security_last_bg_time');
    }
    set({ lastBackgroundTimestamp: timestamp });
  },

  rehydrateSecurity: async () => {
    const enabled = mmkvStorage.getBoolean('security_biometrics_enabled') ?? false;
    const timeout = ((mmkvStorage.getNumber('security_auto_lock_timeout') as AutoLockTimeout) || 1);
    const lastBg = mmkvStorage.getNumber('security_last_bg_time');

    // Only called on cold start: always lock a signed-in session there. A crash or force-stop
    // leaves no background timestamp, so the auto-lock timer alone could be skipped.
    const hasSession = !!mmkvStorage.getString('auth_access_token');
    const shouldLock = enabled && hasSession;

    set({
      biometricsEnabled: enabled,
      autoLockTimeout: timeout,
      lastBackgroundTimestamp: lastBg ?? null,
      isLocked: shouldLock,
    });
  },
}));

// 11. Sidebar Navigation Store
export interface SidebarState {
  isOpen: boolean;
  /** Show the drawer already in place, without its slide-in (used when returning to it). */
  instant: boolean;
  /** Runs once the drawer is on screen. */
  onShown: (() => void) | null;
  openSidebar: (opts?: { instant?: boolean; onShown?: () => void }) => void;
  closeSidebar: () => void;
  toggleSidebar: () => void;
  takeOnShown: () => (() => void) | null;
}

export const useSidebarStore = create<SidebarState>((set, get) => ({
  isOpen: false,
  instant: false,
  onShown: null,
  openSidebar: (opts) =>
    set({ isOpen: true, instant: !!opts?.instant, onShown: opts?.onShown ?? null }),
  closeSidebar: () => set({ isOpen: false, instant: false }),
  toggleSidebar: () => set((state) => ({ isOpen: !state.isOpen, instant: false })),
  takeOnShown: () => {
    const cb = get().onShown;
    if (cb) set({ onShown: null });
    return cb;
  },
}));

// 12. Global App Update Store
export interface AppUpdateStoreState {
  updateInfo: any | null;
  updateModalVisible: boolean;
  setUpdateInfo: (updateInfo: any | null) => void;
  setUpdateModalVisible: (visible: boolean) => void;
  openUpdateModal: () => void;
  closeUpdateModal: () => void;
}

export const useAppUpdateStore = create<AppUpdateStoreState>((set) => ({
  updateInfo: null,
  updateModalVisible: false,
  setUpdateInfo: (updateInfo) => set({ updateInfo }),
  setUpdateModalVisible: (updateModalVisible) => set({ updateModalVisible }),
  openUpdateModal: () => set({ updateModalVisible: true }),
  closeUpdateModal: () => set({ updateModalVisible: false }),
}));

// 13. Terms & Conditions Modal Store
export interface TermsModalState {
  isOpen: boolean;
  isReadOnly: boolean;
  openTermsModal: (readOnly?: boolean) => void;
  closeTermsModal: () => void;
}

export const useTermsModalStore = create<TermsModalState>((set) => ({
  isOpen: false,
  isReadOnly: false,
  openTermsModal: (readOnly = false) => set({ isOpen: true, isReadOnly: readOnly }),
  closeTermsModal: () => set({ isOpen: false, isReadOnly: false }),
}));

// 14. Privacy Policy Modal Store
export interface PrivacyModalState {
  isOpen: boolean;
  openPrivacyModal: () => void;
  closePrivacyModal: () => void;
}

export const usePrivacyModalStore = create<PrivacyModalState>((set) => ({
  isOpen: false,
  openPrivacyModal: () => set({ isOpen: true }),
  closePrivacyModal: () => set({ isOpen: false }),
}));

// 15. Peer Ledger (Borrow & Lend) Store
export { usePeerStore, PeerState } from './peerStore';

// 16. Sync Status Store
export interface SyncStatusState {
  status: 'idle' | 'loading' | 'success' | 'error';
  lastError: string | null;
  lastSyncedAt: number | null;
  /** True while a request is taking long because the server is starting up (shows "Connecting…"). */
  connecting: boolean;
  setSyncStatus: (status: 'idle' | 'loading' | 'success' | 'error', error?: string | null) => void;
  setConnecting: (connecting: boolean) => void;
}

const LAST_SYNCED_KEY = 'sync_last_success_at';

export const useSyncStatusStore = create<SyncStatusState>((set) => ({
  status: 'idle',
  lastError: null,
  // Kept across restarts, so "Last synced" is honest right after the app opens
  lastSyncedAt: mmkvStorage.getNumber(LAST_SYNCED_KEY) || null,
  connecting: false,
  setConnecting: (connecting) => set({ connecting }),
  setSyncStatus: (status, error = null) => {
    const at = status === 'success' ? Date.now() : null;
    if (at) mmkvStorage.setNumber(LAST_SYNCED_KEY, at);
    set({
      status,
      lastError: error,
      ...(at ? { lastSyncedAt: at } : {}),
    });
  },
}));


// Maintenance mode (docs/plans/maintenance-mode.md): set from the server's 503 answer or
// /app/status. justBack: it just ended, so the screen shows "We're back." for a moment, with
// `last` (the message and time it had). adminPass: a signed-out admin held the wordmark to reach
// the sign-in screens; cleared when maintenance ends.
type MaintenanceInfoT = import('../utils/maintenance').MaintenanceInfo;
export interface MaintenanceStoreState {
  info: MaintenanceInfoT | null;
  last: MaintenanceInfoT | null;
  justBack: boolean;
  adminPass: boolean;
  setInfo: (info: MaintenanceInfoT | null) => void;
  clearBack: () => void;
  openAdminPass: () => void;
}

export const useMaintenanceStore = create<MaintenanceStoreState>((set, get) => ({
  info: null,
  last: null,
  justBack: false,
  adminPass: false,
  setInfo: (info) => {
    if (info?.on) return set({ info, last: info, justBack: false });
    if (get().info?.on) return set({ info: null, justBack: true, adminPass: false });
    set({ info: null, adminPass: false });
  },
  clearBack: () => set({ justBack: false }),
  openAdminPass: () => set({ adminPass: true }),
}));

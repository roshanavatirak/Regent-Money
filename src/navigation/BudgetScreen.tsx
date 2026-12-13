// src/navigation/BudgetScreen.tsx
//
// Budgets: monthly plan, event budgets and history.
// Logic and data are unchanged from the previous version; the UI is new.

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { RupeeRefreshScrollView } from '../components/RupeeRefreshScrollView';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  Platform,
  ActivityIndicator,
  Switch,
  BackHandler,
  AccessibilityInfo,
  Animated as RNAnimated,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeInDown, FadeOut, useSharedValue, useAnimatedStyle, withTiming, Easing } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import * as Font from 'expo-font';
import { format } from 'date-fns';
import { useTheme, useBudgetStore, useTransactionStore, BudgetCategory, showGlobalConfirm } from '../store';
import { useSyncDb } from '../services/useSyncDb';
import {
  calculateBudgetNetSpend,
  calculateBudgetHierarchy,
  getCategoryMeta,
  budgetService,
  getBudgetStatus,
  isExcludedFromBudget,
  spendAmount,
} from '../services/budgetService';
import { getCurrentCycle } from '../services/moneyCycleService';
import { getBackendUrl } from '../config/api';
import { authService } from '../services/authService';
import { CategoryIcon } from '../components/CategoryIcon';
import { counterpartyName } from '../services/counterpartyService';
import { bucketColors, useSalaryPlan } from '../features/salaryPlan/useSalaryPlan';
import { bucketBudgetError, budgetLimitError, bucketOf, isPlannedSpending, planCategory, type Bucket } from '../features/salaryPlan/salaryPlanModel';
import * as Haptics from 'expo-haptics';
import { mmkvStorage } from '../db/mmkv';
import {
  SalaryPlanCard,
  PartHeader,
  SixDots,
  SalaryPlanLink,
  SalaryPlanSetupCard,
  SavingsSection,
  SortSheet,
  SplitSheet,
} from '../features/salaryPlan/SalaryPlanParts';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

/*
 * Swipe hint: a category row opens by itself for a moment, so people find Options and Pause.
 * At most PEEK_MAX times, once a day, and never again once they swipe a row themselves.
 * Kept on this phone only.
 */
const PEEK_COUNT_KEY = 'hint_category_swipe_count_v1';
const PEEK_DAY_KEY = 'hint_category_swipe_day_v1';
const PEEK_LEARNED_KEY = 'hint_category_swipe_learned_v1';
const PEEK_MAX = 4;
const todayKey = () => new Date().toDateString();
const peekDue = (): boolean => {
  try {
    if (mmkvStorage.getBoolean(PEEK_LEARNED_KEY)) return false;
    if ((mmkvStorage.getNumber(PEEK_COUNT_KEY) || 0) >= PEEK_MAX) return false;
    return mmkvStorage.getString(PEEK_DAY_KEY) !== todayKey();
  } catch {
    return false;
  }
};
const markPeekShown = () => {
  try {
    mmkvStorage.setNumber(PEEK_COUNT_KEY, (mmkvStorage.getNumber(PEEK_COUNT_KEY) || 0) + 1);
    mmkvStorage.setString(PEEK_DAY_KEY, todayKey());
  } catch {}
};
const markSwipeLearned = () => {
  try {
    mmkvStorage.setBoolean(PEEK_LEARNED_KEY, true);
  } catch {}
};

const inr = (n: number) => `₹${Math.abs(Math.round(n * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const ts = (v: any) => (typeof v === 'number' ? v : new Date(v || 0).getTime());

/**
 * Display name for a monthly budget. Uses the saved period, not the start date: in salary
 * mode the "November 2026" budget starts on the October payday, so the start date's month
 * would show "October" twice.
 */
const budgetMonthLabel = (b: { period?: string; startDate?: number | string }, withYear = false) => {
  const p = (b.period || '').trim();
  const month = p.match(/^([a-z]+) (\d{4})$/i);
  if (month) {
    const sameYear = Number(month[2]) === new Date().getFullYear();
    return sameYear && !withYear ? month[1] : `${month[1]} ${month[2]}`;
  }
  const week = p.match(/^week of (\d{1,2} [a-z]{3})( \d{4})?/i);
  if (week) return withYear && week[2] ? `${week[1]}${week[2]}` : week[1];
  const payout = p.match(/^payout (.+?)( \d{4})?$/i);
  if (payout) return withYear && payout[2] ? `${payout[1]}${payout[2]}` : payout[1];
  return format(new Date(b.startDate || Date.now()), withYear ? 'MMMM yyyy' : 'MMMM');
};

type Tab = 'monthly' | 'events' | 'history';
const VIEW_LABEL: Record<Tab, string> = { monthly: 'Monthly', events: 'Events', history: 'History' };

export interface BudgetScreenProps {
  AppTopBarComponent?: React.ComponentType;
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

const Bar: React.FC<{ pct: number; color: string; track: string; height?: number }> = ({ pct, color, track, height = 6 }) => {
  const w = useSharedValue(0);
  useEffect(() => {
    w.value = withTiming(Math.max(0, Math.min(100, pct)), { duration: 650, easing: Easing.out(Easing.cubic) });
  }, [pct]);
  const style = useAnimatedStyle(() => ({ width: `${w.value}%` }));
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: track, overflow: 'hidden' }}>
      <Animated.View style={[{ height, borderRadius: height / 2, backgroundColor: color }, style]} />
    </View>
  );
};

const Sheet: React.FC<{ visible: boolean; onClose: () => void; bg: string; dark: boolean; children: React.ReactNode }> = ({
  visible,
  onClose,
  bg,
  dark,
  children,
}) => {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior="padding" style={{ width: '100%' }}>
          <View style={[s.sheet, { backgroundColor: bg, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={[s.grabber, { backgroundColor: dark ? 'rgba(255,255,255,0.18)' : '#D5DED9' }]} />
            {children}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export const BudgetScreen: React.FC<BudgetScreenProps> = ({ AppTopBarComponent }) => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { colors, isDark } = useTheme();
  const { sync, syncIfStale } = useSyncDb();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };

  const budgets = useBudgetStore((st) => st.budgets);
  const customCategories = useBudgetStore((st) => st.customCategories || []);
  const transactions = useTransactionStore((st) => st.transactions);
  const excludeTransactionFromBudget = useBudgetStore((st) => st.excludeTransactionFromBudget);
  const restoreTransactionToBudget = useBudgetStore((st) => st.restoreTransactionToBudget);
  const clearAllExcludedTransactions = useBudgetStore((st) => st.clearAllExcludedTransactions);
  const excludedTransactionIds = useBudgetStore((st) => st.excludedTransactionIds || []);
  const markBudgetDone = useBudgetStore((st) => st.markBudgetDone);

  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('monthly');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'monthly' | 'events'>('all');
  const [selectedMonthlyBudgetId, setSelectedMonthlyBudgetId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const [affordOpen, setAffordOpen] = useState(false);
  const [affordAmountStr, setAffordAmountStr] = useState('');
  const [menuBudget, setMenuBudget] = useState<BudgetCategory | null>(null);
  const [editLimitStr, setEditLimitStr] = useState('');
  const [isEditingLimit, setIsEditingLimit] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [menuError, setMenuError] = useState('');
  const [excludedOpen, setExcludedOpen] = useState(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [viewPickerOpen, setViewPickerOpen] = useState(false);

  /* ---- Drag a category budget onto Needs, Wants or Savings (salary plan on) ---- */
  type Drag = { budget: BudgetCategory; from: Bucket; y: number; startY: number; over: Bucket | null };
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dragNote, setDragNote] = useState<{ title: string; body: string } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const zoneRefs = useRef<Record<Bucket, View | null>>({ need: null, want: null, save: null });
  const zoneRects = useRef<Partial<Record<Bucket, { y: number; h: number }>>>({});
  const autoScroll = useRef<ReturnType<typeof setInterval> | null>(null);
  const { height: windowH, width: windowW } = useWindowDimensions();
  // Swiped-open category rows: only one stays open at a time
  const swipeRefs = useRef<Record<string, SwipeableMethods | null>>({});
  const closeOtherSwipes = (id: string) => {
    for (const [key, ref] of Object.entries(swipeRefs.current)) if (key !== id) ref?.close();
  };
  // The row the hint is playing on, while it plays; any touch on the page stops it
  const peekingId = useRef<string | null>(null);
  const peekTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const stopPeek = useCallback(() => {
    peekTimers.current.forEach(clearTimeout);
    peekTimers.current = [];
    const id = peekingId.current;
    peekingId.current = null;
    if (id) swipeRefs.current[id]?.close();
  }, []);
  const onRowSwipeOpen = (id: string) => {
    closeOtherSwipes(id);
    // Opened by the person, not by the hint: they know the gesture now
    if (peekingId.current !== id) markSwipeLearned();
  };

  const measureZones = useCallback(() => {
    (['need', 'want', 'save'] as Bucket[]).forEach((side) => {
      zoneRefs.current[side]?.measureInWindow((_x, y, _w, h) => {
        zoneRects.current[side] = { y, h };
      });
    });
  }, []);
  const zoneAt = (y: number): Bucket | null => {
    for (const side of ['need', 'want', 'save'] as Bucket[]) {
      const r = zoneRects.current[side];
      // A little slack above each group, so its heading counts too
      if (r && y >= r.y - 48 && y <= r.y + r.h + 8) return side;
    }
    return null;
  };
  const stopAutoScroll = () => {
    if (autoScroll.current) clearInterval(autoScroll.current);
    autoScroll.current = null;
  };
  const updateDrag = (next: Drag | null) => {
    dragRef.current = next;
    setDrag(next);
  };
  const startDrag = (budget: BudgetCategory, y: number) => {
    measureZones();
    setDragNote(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    updateDrag({ budget, from: bucketOf(budget.category, salaryPlan.working.buckets), y, startY: y, over: null });
  };
  const edgeDir = (y: number) => (y < 160 ? -14 : y > windowH - 190 ? 14 : 0);
  const moveDrag = (y: number) => {
    const d = dragRef.current;
    if (!d) return;
    const over = zoneAt(y);
    if (over && over !== d.over) Haptics.selectionAsync().catch(() => {});
    updateDrag({ ...d, y, over });
    // Near the top or bottom: scroll the page so far groups can be reached
    if (edgeDir(y) === 0) stopAutoScroll();
    else if (!autoScroll.current) {
      autoScroll.current = setInterval(() => {
        const cur = dragRef.current;
        const dir = cur ? edgeDir(cur.y) : 0;
        if (!dir) return stopAutoScroll();
        scrollY.current = Math.max(0, scrollY.current + dir);
        scrollRef.current?.scrollTo({ y: scrollY.current, animated: false });
        measureZones();
      }, 16);
    }
  };
  const endDrag = (dropped: boolean) => {
    stopAutoScroll();
    const d = dragRef.current;
    updateDrag(null);
    if (!d || !dropped) return;
    if (!d.over || d.over === d.from) return;
    const err = salaryPlan.moveCategory(d.budget.category, d.over);
    if (err) {
      const part = d.over === 'need' ? 'Needs' : d.over === 'want' ? 'Wants' : 'Savings';
      setDragNote({ title: `Can't move to ${part}`, body: err });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };
  useEffect(() => {
    if (!dragNote) return;
    // Shown for 4 seconds, then it fades out
    const id = setTimeout(() => setDragNote(null), 4000);
    return () => clearTimeout(id);
  }, [dragNote]);
  useEffect(() => stopAutoScroll, []);
  const [splitOpen, setSplitOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const salaryPlan = useSalaryPlan();
  const scrollRef = useRef<ScrollView>(null);

  const scrollY = useRef(0);
  /** Set while a month opened from History is showing, so Back returns to History. */
  const [returnTo, setReturnTo] = useState<null | { scrollY: number; prevSelectedId: string | null }>(null);

  /** Open a monthly budget from History in the full Monthly view. */
  const openMonth = (id: string) => {
    setReturnTo({ scrollY: scrollY.current, prevSelectedId: selectedMonthlyBudgetId });
    setSelectedMonthlyBudgetId(id);
    setActiveTab('monthly');
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const backToHistory = useCallback(() => {
    if (!returnTo) return false;
    const { scrollY: y, prevSelectedId } = returnTo;
    setReturnTo(null);
    setSelectedMonthlyBudgetId(prevSelectedId);
    setActiveTab('history');
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y, animated: false }));
    return true;
  }, [returnTo]);

  // Android back button: go back to History instead of leaving Budgets.
  useFocusEffect(
    useCallback(() => {
      if (!returnTo) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', backToHistory);
      return () => sub.remove();
    }, [returnTo, backToHistory])
  );

  const toggle = (id: string) => setExpanded((p) => ({ ...p, [id]: !p[id] }));

  /* ---------------- Data (unchanged logic) ---------------- */

  const excludedTransactionsList = useMemo(
    () => transactions.filter((t) => excludedTransactionIds.includes(t.id)),
    [transactions, excludedTransactionIds]
  );

  const allOverallAndEventBudgets = useMemo(
    () => budgets.filter((b) => b.isOverall || b.periodType === 'custom_event' || (b.periodType !== 'monthly' && b.periodType !== undefined)),
    [budgets]
  );

  const historyBudgets = useMemo(() => {
    return allOverallAndEventBudgets
      .filter((b) => (historyFilter === 'monthly' ? b.isOverall : historyFilter === 'events' ? !b.isOverall : true))
      .sort((a, b) => {
        const score = (st: string) => (st === 'in_progress' ? 0 : st === 'not_started' ? 1 : 2);
        const d = score(getBudgetStatus(a).status) - score(getBudgetStatus(b).status);
        return d !== 0 ? d : (b.startDate || 0) - (a.startDate || 0);
      });
  }, [allOverallAndEventBudgets, historyFilter]);

  const excludedIdSet = useMemo(() => new Set(excludedTransactionIds), [excludedTransactionIds]);

  const getHistoryBudgetStats = useCallback(
    (budget: BudgetCategory) => {
      const limit = Number(budget.limitAmount || 0);
      let spent = 0;
      if (budget.isOverall) {
        const start = ts(budget.startDate);
        const end = ts(budget.endDate);
        spent = transactions.reduce((acc, t) => {
          if (isExcludedFromBudget(t, excludedIdSet)) return acc;
          const t0 = ts(t.timestamp);
          if (start && end && (t0 < start || t0 > end)) return acc;
          return acc + spendAmount(t);
        }, 0);
      } else {
        spent = calculateBudgetNetSpend(budget, transactions).netSpend;
      }
      return {
        limit,
        spent,
        remaining: Math.max(0, limit - spent),
        overspent: Math.max(0, spent - limit),
        pct: limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0,
      };
    },
    [transactions, excludedIdSet]
  );

  useEffect(() => {
    if (menuBudget) {
      setEditLimitStr(String(menuBudget.limitAmount || ''));
      setIsEditingLimit(false);
      setMenuError('');
    }
  }, [menuBudget?.id]);

  useEffect(() => {
    if (route.params?.openTab) setActiveTab(route.params.openTab);
    if (route.params?.selectedBudgetId) setSelectedMonthlyBudgetId(route.params.selectedBudgetId);
  }, [route.params?.openTab, route.params?.selectedBudgetId]);

  useFocusEffect(
    useCallback(() => {
      syncIfStale();
      budgetService
        .cleanupDuplicateBudgets()
        .catch(() => { })
        .then(() => budgetService.renewSalaryCycleBudgets(getCurrentCycle()))
        .catch(() => { });
      if (route.params?.openTab) setActiveTab(route.params.openTab);
      if (route.params?.selectedBudgetId) setSelectedMonthlyBudgetId(route.params.selectedBudgetId);
    }, [syncIfStale, route.params?.openTab, route.params?.selectedBudgetId])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await sync();
    setRefreshing(false);
  }, [sync]);

  const allMonthlyOverallBudgets = useMemo(() => {
    const overall = budgets
      .filter((b) => b.isOverall && (!b.periodType || b.periodType === 'monthly'))
      .sort((a, b) => (ts(a.startDate) || 0) - (ts(b.startDate) || 0));
    const seen = new Set<string>();
    return overall.filter((b) => {
      const key = (b.period || (b.startDate ? format(new Date(b.startDate), 'MMMM yyyy') : b.id)).toLowerCase().trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [budgets]);

  const monthlyOverallBudget = useMemo(() => {
    if (selectedMonthlyBudgetId) {
      const found = allMonthlyOverallBudgets.find((b) => b.id === selectedMonthlyBudgetId);
      if (found) return found;
    }
    const now = Date.now();
    const active = allMonthlyOverallBudgets.find((b) => now >= ts(b.startDate) && now <= ts(b.endDate));
    return active || allMonthlyOverallBudgets[0] || null;
  }, [allMonthlyOverallBudgets, selectedMonthlyBudgetId]);

  // Salary plan shows only with the current month (or before any monthly budget exists)
  const [openedAt] = useState(() => Date.now());
  const planHere =
    !returnTo &&
    (!monthlyOverallBudget ||
      (openedAt >= ts(monthlyOverallBudget.startDate) && (!monthlyOverallBudget.endDate || openedAt <= ts(monthlyOverallBudget.endDate))));
  const planOn = planHere && !!salaryPlan.plan?.active && !!salaryPlan.amounts;

  // Categories to sort into needs or wants: this month's budgets plus what was spent this cycle
  const planCategories = useMemo(() => {
    const seen = new Set<string>();
    for (const b of budgets) {
      if (!b.isOverall && isPlannedSpending(b.category) && (!monthlyOverallBudget || b.parentBudgetId === monthlyOverallBudget.id)) seen.add(planCategory(b.category));
    }
    for (const tx of transactions as any[]) {
      if (!tx || tx.isDeleted || tx.type === 'credit' || !tx.category) continue;
      const t = ts(tx.timestamp);
      if (t < salaryPlan.cycle.start || t > salaryPlan.cycle.end) continue;
      if (!isPlannedSpending(tx.category) || isExcludedFromBudget(tx)) continue;
      seen.add(planCategory(tx.category));
    }
    return [...seen].sort((a, b) => Number(bucketOf(b) === 'need') - Number(bucketOf(a) === 'need') || a.localeCompare(b));
  }, [budgets, transactions, monthlyOverallBudget, salaryPlan.cycle.start, salaryPlan.cycle.end]);

  const monthlyCategoryBudgets = useMemo(() => {
    if (!monthlyOverallBudget) return [];
    const raw = budgets.filter((b) => {
      if (b.isOverall || (b.periodType && b.periodType !== 'monthly')) return false;
      if (b.parentBudgetId) return b.parentBudgetId === monthlyOverallBudget.id;
      return b.period === monthlyOverallBudget.period;
    });
    const byCat = new Map<string, BudgetCategory>();
    for (const b of raw) {
      const key = (b.category || '').toLowerCase().trim();
      const cur = byCat.get(key);
      if (!cur || (b.parentBudgetId === monthlyOverallBudget.id && cur.parentBudgetId !== monthlyOverallBudget.id)) byCat.set(key, b);
    }
    return Array.from(byCat.values());
  }, [budgets, monthlyOverallBudget]);

  const specialEventBudgets = useMemo(
    () => budgets.filter((b) => b.periodType === 'custom_event' || (b.periodType !== 'monthly' && !b.isOverall && b.periodType !== undefined)),
    [budgets]
  );

  const hierarchy = useMemo(
    () => calculateBudgetHierarchy(monthlyOverallBudget, monthlyCategoryBudgets, transactions),
    [monthlyOverallBudget, monthlyCategoryBudgets, transactions, excludedTransactionIds]
  );

  /* ---------------- Actions (unchanged behaviour) ---------------- */

  const postToBackend = (path: string, body: any) => {
    const token = authService.getAccessToken();
    const backendUrl = getBackendUrl();
    if (!token || !backendUrl) return;
    fetch(`${backendUrl}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch((err) => console.warn('[Budget] Sync error:', err?.message));
  };

  const excludeTx = (tx: any) => {
    showGlobalConfirm({
      title: 'Leave this out of your budget?',
      message: `${tx.merchant || 'This payment'} (${inr(Math.abs(parseFloat(tx.amount || 0)))}) won’t count toward this budget. It stays in your history.`,
      confirmText: 'Leave out',
      cancelText: 'Cancel',
      icon: 'eye-off',
      onConfirm: () => {
        excludeTransactionFromBudget(tx.id);
        postToBackend('/sync/budget/exclude-transaction', { transactionId: tx.id, budgetId: monthlyOverallBudget?.id });
      },
    });
  };

  const restoreTx = (txId: string) => {
    restoreTransactionToBudget(txId);
    postToBackend('/sync/budget/restore-transaction', { transactionId: txId });
  };

  const restoreAll = () => {
    const ids = [...excludedTransactionIds];
    clearAllExcludedTransactions();
    ids.forEach((id) => postToBackend('/sync/budget/restore-transaction', { transactionId: id }));
  };

  const deleteBudget = (budget: BudgetCategory) => {
    showGlobalConfirm({
      title: `Delete ${budget.name || getCategoryMeta(budget.category).label}?`,
      message: budget.isOverall
        ? 'This month’s plan will be removed. Your transactions stay as they are.'
        : 'Its amount goes back to your unplanned money for the month.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      isDestructive: true,
      onConfirm: async () => {
        await budgetService.deleteBudget(budget.id);
      },
    });
  };

  const togglePause = async (budget: BudgetCategory) => {
    const next = !budget.isPaused;
    setMenuBudget({ ...budget, isPaused: next });
    try {
      await budgetService.updateBudget(budget.id, { isPaused: next });
    } catch (err: any) {
      setMenuBudget({ ...budget, isPaused: !next });
      setMenuError(err?.message || 'Couldn’t change tracking. Try again.');
    }
  };

  const saveLimit = async () => {
    if (!menuBudget) return;
    const n = parseFloat(editLimitStr.replace(/[^0-9.]/g, ''));
    if (isNaN(n) || n <= 0) {
      setMenuError('Enter an amount above ₹0.');
      return;
    }
    // A monthly budget can't push budget + savings past the salary
    const monthly = menuBudget.isOverall && (!menuBudget.periodType || menuBudget.periodType === 'monthly');
    // A category budget this month must fit its plan part (Needs or Wants)
    const thisMonth = salaryPlan.currentCategoryBudgets.some((b) => b.id === menuBudget.id);
    const overLimit = monthly
      ? budgetLimitError(n, salaryPlan.limit)
      : !menuBudget.isOverall && thisMonth && salaryPlan.plan?.active
        ? bucketBudgetError(
            salaryPlan.currentCategoryBudgets.map((b) => (b.id === menuBudget.id ? { ...b, amount: n } : b)),
            salaryPlan.amounts,
            salaryPlan.working.buckets,
          )
        : null;
    if (overLimit) {
      setMenuError(overLimit);
      return;
    }
    setSavingEdit(true);
    setMenuError('');
    try {
      await budgetService.updateBudget(menuBudget.id, { limitAmount: n });
      setMenuBudget({ ...menuBudget, limitAmount: n });
      setIsEditingLimit(false);
    } catch (err: any) {
      setMenuError(err?.message || 'Couldn’t save the amount. Try again.');
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleDone = (b: BudgetCategory) => markBudgetDone(b.id, !b.isDone);

  const periodOver = (b: BudgetCategory) => !!b.endDate && Date.now() > ts(b.endDate);

  /** "1 Oct – 30 Oct · Ended", "1 Nov – 30 Nov · 9d left", "Starts 1 Dec", "Ended early". */
  const historySubtitle = (b: BudgetCategory, st: string) => {
    const start = b.startDate ? format(new Date(ts(b.startDate)), 'd MMM') : '';
    const end = b.endDate ? format(new Date(ts(b.endDate)), 'd MMM') : '';
    const range = start && end ? `${start} – ${end}` : start;
    let state: string;
    if (b.isDone && !periodOver(b)) state = 'Ended early';
    else if (st === 'done') state = 'Ended';
    else if (st === 'paused') state = 'Paused';
    else if (st === 'not_started') return start ? `Starts ${start}` : 'Upcoming';
    else {
      const left = b.endDate ? Math.max(0, Math.ceil((ts(b.endDate) - Date.now()) / 86400000)) : null;
      state = left !== null ? `${left}d left` : 'Running';
    }
    return range ? `${range} · ${state}` : state;
  };

  const affordImpact = useMemo(() => {
    const amt = parseFloat(affordAmountStr.replace(/[^0-9.]/g, '')) || 0;
    if (amt <= 0) return null;
    const free = hierarchy.unallocatedRemaining;
    return { amt, canAfford: amt <= free, free, after: Math.max(0, free - amt) };
  }, [affordAmountStr, hierarchy.unallocatedRemaining]);

  /* ---------------- Theme ---------------- */

  const ink = colors.text;
  const muted = colors.textSecondary;
  const pageBg = isDark ? colors.background : '#F3F6F4';
  const surface = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const field = isDark ? colors.border : '#DCE5E0';
  const track = isDark ? 'rgba(255,255,255,0.08)' : '#EDF2EF';
  const accent = isDark ? LIME : FOREST;
  const accentFg = isDark ? FOREST : LIME;
  const green = isDark ? LIME : '#16A34A';
  const amber = '#F59F00';
  const red = isDark ? '#FFA8A8' : '#C92A2A';
  const redBar = '#E03131';

  const barColor = (pct: number, over: boolean) => (over ? redBar : pct >= 85 ? amber : green);

  const newBudget = () =>
    navigation.navigate('CreateBudget', { initialType: activeTab === 'events' ? 'custom_event' : 'monthly' });

  const addCategory = (category?: string) =>
    navigation.navigate('CreateBudget', {
      initialType: 'monthly',
      initialScope: 'category',
      initialCategory: category,
      parentBudgetId: monthlyOverallBudget?.id,
      period: monthlyOverallBudget?.period,
      targetDate: monthlyOverallBudget?.startDate,
    });

  /* ---------------- Rows ---------------- */

  const TxLine = ({ tx, last }: { tx: any; last: boolean }) => (
    <View key={tx.id} style={[s.txLine, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.txName, { color: ink }]} numberOfLines={1}>{counterpartyName(tx) || tx.merchant || 'Payment'}</Text>
        <Text style={[s.txDate, { color: muted }]}>{format(new Date(Number(tx.timestamp || tx.date)), 'd MMM')}</Text>
      </View>
      <Text style={[s.txAmt, { color: ink }]}>−{inr(Math.abs(parseFloat(tx.amount || 0)))}</Text>
      <Pressable onPress={() => excludeTx(tx)} hitSlop={10} style={s.txOut} accessibilityLabel={`Leave ${tx.merchant || 'payment'} out of budget`}>
        <Feather name="eye-off" size={15} color={muted} />
      </Pressable>
    </View>
  );

  const CategoryRow = ({ budget, last, draggable }: { budget: BudgetCategory; last: boolean; draggable?: boolean }) => {
    // Called as a function (not <CategoryRow/>) so its progress bar keeps its state
    const spend = calculateBudgetNetSpend(budget, transactions);
    const customDef = customCategories.find((c) => c.id === budget.category);
    const meta = getCategoryMeta(budget.category, false, customDef || budget.customCategoryDef);
    const limit = budget.limitAmount || 0;
    const spent = spend.netSpend;
    const over = spent > limit;
    const pct = limit > 0 ? (spent / limit) * 100 : 0;
    const open = !!expanded[budget.id];

    const dragging = drag?.budget.id === budget.id;
    const row = (
        <Pressable
          onPress={() => toggle(budget.id)}
          onLongPress={draggable ? undefined : () => setMenuBudget(budget)}
          style={({ pressed }) => [s.catRow, pressed && { opacity: 0.75 }]}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityHint={draggable ? 'Hold and drag to move between Needs, Wants and Savings' : undefined}
        >
          <View style={s.catTop}>
            <CategoryIcon category={budget.category} variant="soft" size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[s.catName, { color: ink }]} numberOfLines={1}>{budget.name || meta.label}</Text>
                {budget.isPaused && (
                  <View style={[s.pausedPill, { backgroundColor: isDark ? 'rgba(245,159,0,0.18)' : '#FFF1D6' }]}>
                    <Text style={[s.pausedText, { color: isDark ? '#FFD27A' : '#8A5A00' }]}>Paused</Text>
                  </View>
                )}
              </View>
              <Text style={[s.catSub, { color: muted }]}>{inr(spent)} of {inr(limit)}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[s.catRight, { color: over ? red : ink }]}>{inr(over ? spent - limit : limit - spent)}</Text>
              <Text style={[s.catSub, { color: muted }]}>{over ? 'over' : 'left'}</Text>
            </View>
            <Pressable onPress={() => setMenuBudget(budget)} hitSlop={12} style={s.dots} accessibilityLabel={`Options for ${budget.name || meta.label}`}>
              <Feather name="more-vertical" size={16} color={muted} />
            </Pressable>
          </View>
          <View style={{ marginTop: 10 }}>
            <Bar pct={pct} color={barColor(pct, over)} track={track} />
          </View>
        </Pressable>
    );
    return (
      <View key={budget.id} style={[!last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }, dragging && { opacity: 0.35 }]}>
        {draggable ? (
          <DragToMove onStart={(y) => startDrag(budget, y)} onMove={moveDrag} onEnd={endDrag}>
            {row}
          </DragToMove>
        ) : (
          row
        )}
        {open && (
          <Animated.View entering={FadeIn.duration(200)} style={s.expand}>
            {spend.matchingTransactions.length === 0 ? (
              <Text style={[s.expandEmpty, { color: muted }]}>No payments here yet.</Text>
            ) : (
              spend.matchingTransactions.map((tx: any, i: number) => TxLine({ tx, last: i === spend.matchingTransactions.length - 1 }))
            )}
          </Animated.View>
        )}
      </View>
    );
  };

  /* ---------------- Views ---------------- */

  const renderPlanTop = () => {
    if (!planHere) return null;
    if (planOn) {
      // With a month budget it is the second page beside the month card (renderMonthly)
      return monthlyOverallBudget ? null : <SalaryPlanCard heading={heading} onOpenSplit={() => setSplitOpen(true)} />;
    }
    if (salaryPlan.plan?.dismissedAt) return monthlyOverallBudget ? null : <SalaryPlanLink />;
    return <SalaryPlanSetupCard heading={heading} />;
  };

  // First category row on screen (Needs, then Wants, then Savings): where the swipe hint plays
  const peekRowId = useMemo(() => {
    if (!planOn) return null;
    const buckets = salaryPlan.working.buckets;
    for (const side of ['need', 'want', 'save'] as Bucket[]) {
      const first = monthlyCategoryBudgets.find((b) => bucketOf(b.category, buckets) === side);
      if (first) return first.id;
    }
    return null;
  }, [planOn, monthlyCategoryBudgets, salaryPlan.working.buckets]);

  useFocusEffect(
    useCallback(() => {
      if (activeTab !== 'monthly' || !peekRowId || !peekDue()) return;
      let cancelled = false;
      const later = (ms: number, fn: () => void) => peekTimers.current.push(setTimeout(fn, ms));
      AccessibilityInfo.isReduceMotionEnabled()
        .catch(() => false)
        .then((reduce) => {
          if (cancelled || reduce) return;
          // Let the screen settle, then play only if the row is actually on screen
          later(800, () => {
            const card = zoneRefs.current[bucketOf(monthlyCategoryBudgets.find((b) => b.id === peekRowId)?.category, salaryPlan.working.buckets)];
            const play = () => {
              if (cancelled || dragRef.current) return;
              const row = swipeRefs.current[peekRowId];
              if (!row) return;
              peekingId.current = peekRowId;
              markPeekShown();
              row.openRight();
              later(1400, () => {
                if (peekingId.current === peekRowId) {
                  row.close();
                  peekingId.current = null;
                }
              });
            };
            if (!card) return play();
            card.measureInWindow((_x, y, _w, h) => {
              if (y < windowH - 220 && y + h > 120) play();
            });
          });
        });
      return () => {
        cancelled = true;
        stopPeek();
      };
    }, [activeTab, peekRowId, windowH, stopPeek])
  );

  /**
   * A category row inside a part's card (salary plan on): six-dot handle to drag it to another
   * part, icon, name with spent of budget, and what is left. Tap shows its payments; hold opens
   * its options.
   */
  const PlanCategoryRow = ({ budget }: { budget: BudgetCategory }) => {
    const spend = calculateBudgetNetSpend(budget, transactions);
    const customDef = customCategories.find((c) => c.id === budget.category);
    const meta = getCategoryMeta(budget.category, false, customDef || budget.customCategoryDef);
    const limit = budget.limitAmount || 0;
    const spent = spend.netSpend;
    const over = spent > limit;
    const open = !!expanded[budget.id];
    const dragging = drag?.budget.id === budget.id;
    const name = budget.name || meta.label;
    // Swipe left: the row stops at 70% and shows Options and Pause (30%), as in payment apps
    const actionW = Math.round(((windowW - 32) * 0.3) / 2);
    const runAction = (fn: () => void) => {
      swipeRefs.current[budget.id]?.close();
      markSwipeLearned();
      fn();
    };
    const actions = () => (
      <View style={{ flexDirection: 'row', width: actionW * 2 }}>
        <Pressable
          onPress={() => runAction(() => setMenuBudget(budget))}
          style={({ pressed }) => [s.swipeAction, { width: actionW, backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }, pressed && { opacity: 0.8 }]}
          accessibilityRole="button"
          accessibilityLabel={`Options for ${name}`}
        >
          <Feather name="more-horizontal" size={20} color={accent} />
          <Text style={[s.swipeActionText, { color: accent }]}>Options</Text>
        </Pressable>
        <Pressable
          onPress={() => runAction(() => togglePause(budget))}
          style={({ pressed }) => [s.swipeAction, { width: actionW, backgroundColor: FOREST }, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityLabel={budget.isPaused ? `Resume tracking ${name}` : `Pause tracking ${name}`}
        >
          <Feather name={budget.isPaused ? 'eye' : 'eye-off'} size={20} color={LIME} />
          <Text style={[s.swipeActionText, { color: '#FFFFFF' }]}>{budget.isPaused ? 'Resume' : 'Pause'}</Text>
        </Pressable>
      </View>
    );
    return (
      <View key={budget.id} style={[{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line }, dragging && { opacity: 0.35 }]}>
        <ReanimatedSwipeable
          ref={(r: SwipeableMethods | null) => {
            swipeRefs.current[budget.id] = r;
          }}
          friction={1.6}
          rightThreshold={actionW * 0.6}
          overshootRight={false}
          renderRightActions={actions}
          onSwipeableWillOpen={() => onRowSwipeOpen(budget.id)}
          childrenContainerStyle={{ backgroundColor: surface }}
        >
        <Pressable
          onPress={() => toggle(budget.id)}
          onLongPress={() => setMenuBudget(budget)}
          style={({ pressed }) => [s.planRow, pressed && { opacity: 0.75 }]}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityHint="Swipe left for options and pause"
          // Screen readers reach the same two buttons without the swipe
          accessibilityActions={[
            { name: 'options', label: 'Options' },
            { name: 'pause', label: budget.isPaused ? 'Resume tracking' : 'Pause tracking' },
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'options') setMenuBudget(budget);
            else if (e.nativeEvent.actionName === 'pause') togglePause(budget);
          }}
        >
          <DragToMove immediate onStart={(y) => startDrag(budget, y)} onMove={moveDrag} onEnd={endDrag}>
            <View style={s.dragHandle} accessibilityLabel={`Drag ${name} to another part`}>
              <SixDots color={isDark ? 'rgba(255,255,255,0.32)' : '#B5C2BB'} />
            </View>
          </DragToMove>
          <CategoryIcon category={budget.category} variant="soft" size={36} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[s.planRowName, { color: ink }]} numberOfLines={1}>{name}</Text>
              {budget.isPaused && (
                <View style={[s.pausedPill, { backgroundColor: isDark ? 'rgba(245,159,0,0.18)' : '#FFF1D6' }]}>
                  <Text style={[s.pausedText, { color: isDark ? '#FFD27A' : '#8A5A00' }]}>Paused</Text>
                </View>
              )}
            </View>
            <Text style={[s.catSub, { color: muted }]}>{inr(spent)} of {inr(limit)}</Text>
          </View>
          <Text style={[s.planRowRight, { color: over ? red : ink }]}>{over ? `${inr(spent - limit)} over` : inr(limit - spent)}</Text>
        </Pressable>
        </ReanimatedSwipeable>
        {open && (
          <Animated.View entering={FadeIn.duration(200)} style={s.expand}>
            {spend.matchingTransactions.length === 0 ? (
              <Text style={[s.expandEmpty, { color: muted }]}>No payments here yet.</Text>
            ) : (
              spend.matchingTransactions.map((tx: any, i: number) => TxLine({ tx, last: i === spend.matchingTransactions.length - 1 }))
            )}
          </Animated.View>
        )}
      </View>
    );
  };

  const renderCategoryGroups = () => {
    if (!planOn || !salaryPlan.amounts) return null;
    const buckets = salaryPlan.working.buckets;
    const inSide = (side: Bucket) => monthlyCategoryBudgets.filter((b) => bucketOf(b.category, buckets) === side);
    const { amounts, totals } = salaryPlan;
    const c = bucketColors(isDark);
    // While dragging, the part under the finger gets its colour as an outline and a light tint
    const hoverOf = (side: Bucket) => !!drag && drag.over === side && drag.from !== side;
    const ringOf = (side: Bucket) =>
      hoverOf(side)
        ? {
            borderColor: side === 'need' ? c.need : side === 'want' ? c.want : c.save,
            borderWidth: 2,
            backgroundColor: side === 'need' ? c.needBg : side === 'want' ? c.wantBg : c.saveBg,
          }
        : null;
    const refOf = (side: Bucket) => (r: View | null) => {
      zoneRefs.current[side] = r;
    };
    const slot = (side: Bucket) =>
      hoverOf(side) ? <View style={[s.dropSlot, { borderColor: side === 'need' ? c.need : side === 'want' ? c.want : c.save }]} /> : null;
    // With no budgets in a part, say where its spending went: "Food ₹500 · Shopping ₹260"
    const spentLine = (side: 'need' | 'want') => {
      const rows = salaryPlan.spentBy[side];
      if (!rows.length) return null;
      const name = (cat: string) => getCategoryMeta(cat, false, customCategories.find((c) => c.id === cat)).label;
      const shown = rows.slice(0, 3).map((r) => `${name(r.category)} ${inr(Math.round(r.amount))}`);
      if (rows.length > 3) shown.push(`+${rows.length - 3} more`);
      return shown.join(' · ');
    };
    const card = (side: 'need' | 'want', used: number, planned: number) => {
      const list = inSide(side);
      return (
        <View ref={refOf(side)} collapsable={false} style={[s.partCard, { backgroundColor: surface, borderColor: line }, ringOf(side)]}>
          <PartHeader bucket={side} used={used} planned={planned} dropHint={hoverOf(side)} />
          {list.map((b) => PlanCategoryRow({ budget: b }))}
          {list.length === 0 && !hoverOf(side) && (
            <Text style={[s.partEmpty, { color: muted, borderTopColor: line }]}>
              {spentLine(side) ?? 'No category budgets here yet.'}
            </Text>
          )}
          {slot(side)}
        </View>
      );
    };
    const saves = inSide('save');
    return (
      <View style={{ gap: 12 }}>
        {card('need', totals.needs, amounts.needs)}
        {card('want', totals.wants, amounts.wants)}
        {/* Savings: its category budgets above the goals, in the same card */}
        <SavingsSection
          onOpenGoals={() => navigation.navigate('Goals')}
          categories={
            <>
              {saves.map((b) => PlanCategoryRow({ budget: b }))}
              {slot('save')}
            </>
          }
          zoneRef={refOf('save')}
          highlight={ringOf('save')}
          dropHint={hoverOf('save')}
        />
      </View>
    );
  };

  const renderMonthly = () => {
    if (!monthlyOverallBudget) {
      return (
        <Animated.View entering={FadeInDown.duration(380)} style={[s.empty, { backgroundColor: surface, borderColor: line }]}>
          <View style={[s.emptyIcon, { backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }]}>
            <Feather name="pie-chart" size={24} color={accent} />
          </View>
          <Text style={[s.emptyTitle, { color: ink }, heading]}>Plan this month</Text>
          <Text style={[s.emptyText, { color: muted }]}>Set how much you want to spend, then split it across rent, food and more.</Text>
          <Pressable onPress={() => navigation.navigate('CreateBudget', { initialType: 'monthly', initialScope: 'overall' })} style={[s.primary, { backgroundColor: accent }]}>
            <Text style={[s.primaryText, { color: accentFg }]}>Set a monthly budget</Text>
          </Pressable>
        </Animated.View>
      );
    }

    const h = hierarchy;
    const over = h.totalSpent > h.totalLimit;
    const upcoming = Date.now() < ts(monthlyOverallBudget.startDate);
    const ended = !!monthlyOverallBudget.endDate && Date.now() > ts(monthlyOverallBudget.endDate);
    const daysToStart = Math.ceil((ts(monthlyOverallBudget.startDate) - Date.now()) / 86400000);
    const monthName = budgetMonthLabel(monthlyOverallBudget);
    const unplannedOver = h.unallocatedSpent > h.unallocatedBuffer;

    return (
      <>
        {returnTo && (
          <Pressable onPress={backToHistory} hitSlop={8} style={s.backLink} accessibilityRole="button" accessibilityLabel="Back to History">
            <Feather name="chevron-left" size={16} color={isDark ? LIME : '#0B6B3A'} />
            <Text style={[s.backLinkText, { color: isDark ? LIME : '#0B6B3A' }]}>Back to History</Text>
          </Pressable>
        )}
        {/* Compact Hero Card; with a salary plan on, the plan is a second page to swipe to */}
        <CardPager
          dotOn={accent}
          dotOff={field}
          labels={['Month budget', 'Salary plan']}
          pages={[
        <Animated.View key="month" entering={FadeInDown.duration(380)} style={s.hero}>
          <View pointerEvents="none" style={s.heroRing} />
          <View style={s.heroTop}>
            {allMonthlyOverallBudgets.length > 1 ? (
              <Pressable
                onPress={() => setMonthPickerOpen(true)}
                hitSlop={8}
                style={({ pressed }) => [s.monthPick, pressed && { opacity: 0.8 }]}
                accessibilityRole="button"
                accessibilityLabel={`${monthName} budget. Change month`}
              >
                <Text style={s.monthPickText}>{monthName}</Text>
                <Feather name="chevron-down" size={13} color="#FFFFFF" />
              </Pressable>
            ) : (
              <Text style={s.heroMeta}>{monthName}</Text>
            )}
            <Text style={[s.heroMeta, { flex: 1, marginLeft: 8 }]} numberOfLines={1}>
              {ended
                ? `${format(new Date(ts(monthlyOverallBudget.startDate)), 'd MMM')} – ${format(new Date(ts(monthlyOverallBudget.endDate)), 'd MMM')} · Ended`
                : upcoming
                  ? `in ${daysToStart}d`
                  : `${h.daysRemaining}d left`}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {!ended && <Pressable
                onPress={() => setAffordOpen(true)}
                style={({ pressed }) => [s.affordBtn, pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] }]}
                accessibilityRole="button"
                accessibilityLabel="Can I afford it?"
              >
                <Feather name="zap" size={11} color={FOREST} />
                <Text style={s.affordText}>Afford?</Text>
              </Pressable>}
              <Pressable
                onPress={() => setMenuBudget(monthlyOverallBudget)}
                style={s.heroDots}
                hitSlop={8}
                accessibilityLabel="Month options"
              >
                <Feather name="more-horizontal" size={15} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
          <Text style={[s.heroAmount, heading, { color: over ? '#FFB4A2' : '#FFFFFF' }]} numberOfLines={1} adjustsFontSizeToFit>
            {over ? `${inr(h.totalSpent - h.totalLimit)} over` : `${inr(h.totalRemaining)} ${ended ? 'saved' : 'left'}`}
          </Text>
          <Text style={s.heroSub}>Spent {inr(h.totalSpent)} of {inr(h.totalLimit)}</Text>
          <View style={{ marginTop: 8 }}>
            <Bar
              pct={h.totalLimit > 0 ? (h.totalSpent / h.totalLimit) * 100 : 0}
              color={over ? '#FF8A70' : LIME}
              track="rgba(255,255,255,0.14)"
              height={5}
            />
          </View>
          <View style={s.heroStats}>
            <View style={{ flex: 1 }}>
              <Text style={s.statLabel}>Planned</Text>
              <Text style={s.statValue}>{inr(h.allocatedLimit)}</Text>
            </View>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={s.statLabel}>Unplanned left</Text>
              <Text style={s.statValue}>{inr(h.unallocatedRemaining)}</Text>
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Text style={s.statLabel}>{ended ? 'Unplanned spent' : 'Safe a day'}</Text>
              <Text style={s.statValue}>{inr(ended ? h.unallocatedSpent : h.dailySafeSpend)}</Text>
            </View>
          </View>
        </Animated.View>,
            ...(planOn ? [<SalaryPlanCard key="plan" compact heading={heading} onOpenSplit={() => setSplitOpen(true)} />] : []),
          ]}
        />

        {/* Categories */}
        <View style={s.sectionHead}>
          <Text style={[s.sectionTitle, { color: ink }]}>Categories</Text>
          <Pressable onPress={() => addCategory()} hitSlop={10}>
            <Text style={[s.link, { color: isDark ? LIME : '#0B6B3A' }]}>Add</Text>
          </Pressable>
        </View>

        {planOn ? (
          renderCategoryGroups()
        ) : monthlyCategoryBudgets.length > 0 ? (
          <Animated.View entering={FadeInDown.delay(80).duration(380)} style={[s.group, { backgroundColor: surface, borderColor: line }]}>
            {monthlyCategoryBudgets.map((b, i) => (
              CategoryRow({ budget: b, last: i === monthlyCategoryBudgets.length - 1 })
            ))}
          </Animated.View>
        ) : (
          <View style={[s.note, { borderColor: field }]}>
            <Text style={[s.noteText, { color: muted }]}>No category budgets yet. Everything you spend comes from the month’s total.</Text>
          </View>
        )}

        {/* Not budgeted */}
        {h.unallocatedSpent > 0 && (
          <Animated.View entering={FadeInDown.delay(140).duration(380)} style={[s.group, { backgroundColor: surface, borderColor: line, marginTop: 12 }]}>
            <Pressable onPress={() => toggle('__others')} style={({ pressed }) => [s.catRow, pressed && { opacity: 0.75 }]} accessibilityRole="button" accessibilityState={{ expanded: !!expanded.__others }}>
              <View style={s.catTop}>
                <View style={[s.othersIcon, { backgroundColor: isDark ? 'rgba(224,49,49,0.2)' : '#FFE3E3' }]}>
                  <Feather name="tag" size={18} color={red} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.catName, { color: ink }]}>Not budgeted</Text>
                  <Text style={[s.catSub, { color: muted }]} numberOfLines={1}>
                    {h.unallocatedBreakdown.length} categor{h.unallocatedBreakdown.length === 1 ? 'y' : 'ies'}, from unplanned {inr(h.unallocatedBuffer)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[s.catRight, { color: unplannedOver ? red : ink }]}>
                    {inr(unplannedOver ? h.unallocatedSpent - h.unallocatedBuffer : h.unallocatedSpent)}
                  </Text>
                  <Text style={[s.catSub, { color: muted }]}>{unplannedOver ? 'over' : 'spent'}</Text>
                </View>
                <Feather name={expanded.__others ? 'chevron-up' : 'chevron-down'} size={16} color={muted} style={{ marginLeft: 6 }} />
              </View>
              <View style={{ marginTop: 10 }}>
                <Bar
                  pct={h.unallocatedBuffer > 0 ? (h.unallocatedSpent / h.unallocatedBuffer) * 100 : 100}
                  color={unplannedOver ? redBar : amber}
                  track={track}
                />
              </View>
            </Pressable>
            {expanded.__others && (
              <Animated.View entering={FadeIn.duration(200)} style={s.expand}>
                {h.unallocatedBreakdown.map((g: any) => (
                  <View key={g.category} style={{ marginBottom: 10 }}>
                    <View style={s.groupHead}>
                      <CategoryIcon category={g.category} variant="soft" size={28} />
                      <Text style={[s.groupName, { color: ink }]} numberOfLines={1}>{g.label}</Text>
                      <Text style={[s.groupAmt, { color: ink }]}>{inr(g.totalSpent)}</Text>
                      <Pressable onPress={() => addCategory(g.category)} hitSlop={8} style={[s.miniBtn, { borderColor: field }]}>
                        <Text style={[s.miniBtnText, { color: isDark ? LIME : '#0B6B3A' }]}>Budget it</Text>
                      </Pressable>
                    </View>
                    {g.transactions.map((tx: any, i: number) => TxLine({ tx, last: i === g.transactions.length - 1 }))}
                  </View>
                ))}
              </Animated.View>
            )}
          </Animated.View>
        )}

        {/* Left-out payments */}
        {excludedTransactionIds.length > 0 && (
          <Pressable onPress={() => setExcludedOpen(true)} style={s.leftOut} accessibilityRole="button">
            <Feather name="eye-off" size={15} color={muted} />
            <Text style={[s.leftOutText, { color: muted }]}>
              {excludedTransactionIds.length} payment{excludedTransactionIds.length === 1 ? '' : 's'} left out
            </Text>
            <Text style={[s.link, { color: isDark ? LIME : '#0B6B3A' }]}>Review</Text>
          </Pressable>
        )}

        {planHere && !planOn && !!salaryPlan.plan?.dismissedAt && <SalaryPlanLink />}
      </>
    );
  };

  const renderEvents = () =>
    specialEventBudgets.length === 0 ? (
      <Animated.View entering={FadeInDown.duration(380)} style={[s.empty, { backgroundColor: surface, borderColor: line, marginTop: 16 }]}>
        <View style={[s.emptyIcon, { backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }]}>
          <Feather name="map" size={24} color={accent} />
        </View>
        <Text style={[s.emptyTitle, { color: ink }, heading]}>Budget for a trip or event</Text>
        <Text style={[s.emptyText, { color: muted }]}>A holiday, wedding or festival, with its own dates and limit.</Text>
        <Pressable onPress={() => navigation.navigate('CreateBudget', { initialType: 'custom_event' })} style={[s.primary, { backgroundColor: accent }]}>
          <Text style={[s.primaryText, { color: accentFg }]}>Create an event budget</Text>
        </Pressable>
      </Animated.View>
    ) : (
      <View style={{ marginTop: 16, gap: 12 }}>
        {specialEventBudgets.map((b, i) => {
          const sp = calculateBudgetNetSpend(b, transactions);
          const limit = b.limitAmount || 0;
          const over = sp.netSpend > limit;
          const pct = limit > 0 ? (sp.netSpend / limit) * 100 : 0;
          const status = sp.isUpcoming ? `Starts in ${sp.daysUntilStart} days` : b.isManuallyActivated ? 'Tracking early' : 'Active';
          return (
            <Animated.View key={b.id} entering={FadeInDown.delay(i * 60).duration(380)} style={[s.eventCard, { backgroundColor: surface, borderColor: line }]}>
              <View style={s.catTop}>
                <View style={[s.othersIcon, { backgroundColor: isDark ? 'rgba(59,130,246,0.18)' : '#DCEBFF' }]}>
                  <Feather name="map" size={18} color={isDark ? '#93C5FD' : '#1450A3'} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.catName, { color: ink }]} numberOfLines={1}>{b.name || 'Event'}</Text>
                  <Text style={[s.catSub, { color: muted }]} numberOfLines={1}>{b.period || 'Custom dates'}, {status.toLowerCase()}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[s.catRight, { color: over ? red : ink }]}>{inr(over ? sp.netSpend - limit : limit - sp.netSpend)}</Text>
                  <Text style={[s.catSub, { color: muted }]}>{over ? 'over' : 'left'}</Text>
                </View>
                <Pressable onPress={() => setMenuBudget(b)} hitSlop={12} style={s.dots} accessibilityLabel={`Options for ${b.name || 'event'}`}>
                  <Feather name="more-vertical" size={16} color={muted} />
                </Pressable>
              </View>
              <View style={{ marginTop: 12 }}>
                <Bar pct={pct} color={barColor(pct, over)} track={track} />
              </View>
              <Text style={[s.eventFoot, { color: muted }]}>{inr(sp.netSpend)} of {inr(limit)}</Text>
            </Animated.View>
          );
        })}
      </View>
    );

  const renderHistory = () => (
    <>
      <View style={s.filterRow}>
        {(['all', 'monthly', 'events'] as const).map((f) => {
          const on = historyFilter === f;
          return (
            <Pressable
              key={f}
              onPress={() => setHistoryFilter(f)}
              style={[s.filterChip, on ? { backgroundColor: accent } : { backgroundColor: surface, borderColor: field, borderWidth: 1 }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <Text style={[s.filterText, { color: on ? accentFg === LIME ? '#FFFFFF' : FOREST : ink }, on && { fontWeight: '700' }]}>
                {f === 'all' ? 'All' : f === 'monthly' ? 'Monthly' : 'Events'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {historyBudgets.length === 0 ? (
        <View style={[s.note, { borderColor: field }]}>
          <Text style={[s.noteText, { color: muted }]}>Finished months and events show up here, ready to reuse.</Text>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          {historyBudgets.map((b, i) => {
            const st = getHistoryBudgetStats(b);
            const status = getBudgetStatus(b);
            const over = st.overspent > 0;
            return (
              <Animated.View key={b.id} entering={FadeInDown.delay(i * 50).duration(360)} style={[s.eventCard, { backgroundColor: surface, borderColor: line }]}>
                <Pressable
                  disabled={!b.isOverall}
                  onPress={() => openMonth(b.id)}
                  style={({ pressed }) => pressed && { opacity: 0.7 }}
                  accessibilityRole={b.isOverall ? 'button' : undefined}
                  accessibilityLabel={b.isOverall ? `Open ${budgetMonthLabel(b, true)} budget` : undefined}
                >
                <View style={s.histTop}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[s.catName, { color: ink }]} numberOfLines={1}>
                      {b.name || (b.isOverall ? b.period || 'Monthly budget' : 'Event')}
                    </Text>
                    <Text style={[s.catSub, { color: muted }]} numberOfLines={1}>
                      {historySubtitle(b, status.status)}
                    </Text>
                  </View>
                  <Pressable onPress={() => setMenuBudget(b)} hitSlop={12} style={s.dots} accessibilityLabel="Options">
                    <Feather name="more-vertical" size={16} color={muted} />
                  </Pressable>
                </View>
                <View style={s.histStats}>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.histLabel, { color: muted }]}>Spent</Text>
                    <Text style={[s.histValue, { color: ink }]}>{inr(st.spent)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.histLabel, { color: muted }]}>Budget</Text>
                    <Text style={[s.histValue, { color: ink }]}>{inr(st.limit)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.histLabel, { color: muted }]}>{over ? 'Over by' : 'Saved'}</Text>
                    <Text style={[s.histValue, { color: over ? red : green }]}>{inr(over ? st.overspent : st.remaining)}</Text>
                  </View>
                </View>
                <Bar pct={st.limit > 0 ? (st.spent / st.limit) * 100 : 0} color={over ? redBar : green} track={track} />
                {b.isOverall && (
                  <View style={s.histOpen}>
                    <Text style={[s.histOpenText, { color: isDark ? LIME : '#0B6B3A' }]}>See categories and payments</Text>
                    <Feather name="chevron-right" size={14} color={isDark ? LIME : '#0B6B3A'} />
                  </View>
                )}
                </Pressable>
                <View style={s.histActions}>
                  <Pressable
                    onPress={() => navigation.navigate('CreateBudget', { cloneFromBudgetId: b.id, initialType: b.isOverall ? 'monthly' : 'custom_event' })}
                    style={[s.histPrimary, { backgroundColor: accent }]}
                  >
                    <Feather name="copy" size={14} color={accentFg} />
                    <Text style={[s.histPrimaryText, { color: accentFg }]}>{b.isOverall ? 'Use for next month' : 'Use again'}</Text>
                  </Pressable>
                  {/* A budget whose dates are over has already ended, so there is nothing to close. */}
                  {(b.isDone ? !periodOver(b) : status.status === 'in_progress') && (
                    <Pressable onPress={() => toggleDone(b)} style={[s.histSecondary, { borderColor: field }]}>
                      <Text style={[s.histSecondaryText, { color: ink }]}>{b.isDone ? 'Reopen' : 'End early'}</Text>
                    </Pressable>
                  )}
                </View>
              </Animated.View>
            );
          })}
        </View>
      )}
    </>
  );

  /* ---------------- Render ---------------- */

  const menuMeta = menuBudget
    ? getCategoryMeta(menuBudget.category, false, customCategories.find((c) => c.id === menuBudget.category) || menuBudget.customCategoryDef)
    : null;
  // A monthly category budget (not the month itself, not an event)
  const menuIsCategory = !!menuBudget && !menuBudget.isOverall && (!menuBudget.periodType || menuBudget.periodType === 'monthly');
  // A category runs on its month's dates (pause it with Track spending instead)
  const menuCanEnd = !!menuBudget && !menuIsCategory && (menuBudget.isDone ? !periodOver(menuBudget) : getBudgetStatus(menuBudget).status === 'in_progress');

  return (
    <View style={{ flex: 1, backgroundColor: pageBg }}>
      <RupeeRefreshScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: Math.max(insets.top, 16) + 8,
          paddingBottom: insets.bottom + 100,
        }}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={64}
        onTouchStart={() => {
          if (peekingId.current) stopPeek();
        }}
        onScrollBeginDrag={() => {
          if (peekingId.current) stopPeek();
        }}
        refreshing={refreshing}
        onRefresh={onRefresh}
        indicatorTop={insets.top}
      >
        <View style={s.titleRow}>
          <Text style={[s.pageTitle, { color: ink }, heading]}>Budgets</Text>
          {/* Monthly / Events / History: a chip that opens the view sheet (was segmented tabs) */}
          <Pressable
            onPress={() => setViewPickerOpen(true)}
            hitSlop={8}
            style={({ pressed }) => [s.viewChip, { backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
            accessibilityLabel={`Showing ${VIEW_LABEL[activeTab]}. Change view`}
          >
            <Text style={[s.viewChipText, { color: accent }]}>{VIEW_LABEL[activeTab]}</Text>
            <Feather name="chevron-down" size={14} color={accent} />
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable onPress={newBudget} style={({ pressed }) => [s.plus, { backgroundColor: accent }, pressed && { transform: [{ scale: 0.94 }] }]} accessibilityLabel={activeTab === 'events' ? 'New event budget' : 'New budget'}>
            <Feather name="plus" size={18} color={accentFg} />
          </Pressable>
        </View>

        {activeTab === 'monthly' ? (
          <>
            {renderPlanTop()}
            {renderMonthly()}
          </>
        ) : activeTab === 'events' ? (
          renderEvents()
        ) : (
          renderHistory()
        )}
      </RupeeRefreshScrollView>

      <SplitSheet
        visible={splitOpen}
        onClose={() => setSplitOpen(false)}
        heading={heading}
        // Let the split sheet finish closing first (two modals at once can fail on iOS)
        onOpenSort={() => setTimeout(() => setSortOpen(true), 350)}
      />
      <SortSheet visible={sortOpen} onClose={() => setSortOpen(false)} heading={heading} categories={planCategories} />

      {/* Budget view: Monthly / Events / History */}
      <Sheet visible={viewPickerOpen} onClose={() => setViewPickerOpen(false)} bg={surface} dark={isDark}>
        <Text style={[s.sheetTitle, { color: ink }, heading]}>Show budgets</Text>
        <View style={{ marginTop: 4 }}>
          {(['monthly', 'events', 'history'] as Tab[]).map((t, i, arr) => {
            const on = activeTab === t;
            return (
              <Pressable
                key={t}
                onPress={() => {
                  setReturnTo(null);
                  setActiveTab(t);
                  setViewPickerOpen(false);
                }}
                style={({ pressed }) => [
                  s.monthOption,
                  i < arr.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line },
                  pressed && { opacity: 0.7 },
                ]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={VIEW_LABEL[t]}
              >
                <Text style={[s.monthOptionTitle, { flex: 1, color: ink }, on && { fontWeight: '700' }]}>{VIEW_LABEL[t]}</Text>
                {on ? (
                  <View style={[s.viewRadioOn, { backgroundColor: accent }]}>
                    <Feather name="check" size={13} color={accentFg} />
                  </View>
                ) : (
                  <View style={[s.viewRadioOff, { borderColor: isDark ? colors.border : '#C9D4CE' }]} />
                )}
              </Pressable>
            );
          })}
        </View>
      </Sheet>

      {/* Month picker */}
      <Sheet visible={monthPickerOpen} onClose={() => setMonthPickerOpen(false)} bg={surface} dark={isDark}>
        <Text style={[s.sheetTitle, { color: ink }, heading]}>Choose month</Text>
        <ScrollView style={{ maxHeight: 420, marginTop: 8 }} showsVerticalScrollIndicator={false}>
          {[...allMonthlyOverallBudgets].reverse().map((b, i, arr) => {
            const on = b.id === monthlyOverallBudget?.id;
            const st = getBudgetStatus(b).status;
            const tag = st === 'in_progress' ? 'Now' : st === 'not_started' ? 'Soon' : 'Ended';
            const range = b.startDate && b.endDate ? `${format(new Date(ts(b.startDate)), 'd MMM')} – ${format(new Date(ts(b.endDate)), 'd MMM')}` : '';
            return (
              <Pressable
                key={b.id}
                onPress={() => {
                  setSelectedMonthlyBudgetId(b.id);
                  setMonthPickerOpen(false);
                }}
                style={({ pressed }) => [
                  s.monthOption,
                  i < arr.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line },
                  pressed && { opacity: 0.7 },
                ]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[s.monthOptionTitle, { color: ink }, on && { fontWeight: '700' }]}>{budgetMonthLabel(b, true)}</Text>
                  {!!range && <Text style={[s.monthOptionSub, { color: muted }]}>{range}</Text>}
                </View>
                <View style={[s.monthTag, { backgroundColor: st === 'in_progress' ? (isDark ? 'rgba(184,243,107,0.16)' : '#E3F2E8') : track }]}>
                  {st === 'in_progress' && <View style={[s.liveDot, { backgroundColor: green }]} />}
                  <Text style={[s.monthTagText, { color: st === 'in_progress' ? green : muted }]}>{tag}</Text>
                </View>
                <View style={{ width: 18, marginLeft: 10 }}>{on && <Feather name="check" size={18} color={accent} />}</View>
              </Pressable>
            );
          })}
        </ScrollView>
      </Sheet>

      {/* Can I afford it? */}
      <Sheet visible={affordOpen} onClose={() => setAffordOpen(false)} bg={surface} dark={isDark}>
        <Text style={[s.sheetTitle, { color: ink }, heading]}>Can I afford it?</Text>
        <Text style={[s.sheetText, { color: muted }]}>You have {inr(hierarchy.unallocatedRemaining)} of unplanned money left this month.</Text>
        <View style={[s.amountBox, { borderColor: field, backgroundColor: pageBg }]}>
          <Text style={[s.amountRupee, { color: muted }, heading]}>₹</Text>
          <TextInput
            value={affordAmountStr}
            onChangeText={(t) => setAffordAmountStr(t.replace(/[^0-9.]/g, ''))}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={muted}
            autoFocus
            style={[s.amountInput, { color: ink }, heading]}
            accessibilityLabel="Purchase amount"
          />
        </View>
        {affordImpact && (
          <Animated.View
            entering={FadeIn.duration(200)}
            style={[s.verdict, { backgroundColor: affordImpact.canAfford ? (isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8') : isDark ? 'rgba(224,49,49,0.18)' : '#FFE3E3' }]}
          >
            <Feather name={affordImpact.canAfford ? 'check-circle' : 'alert-circle'} size={18} color={affordImpact.canAfford ? accent : red} />
            <Text style={[s.verdictText, { color: ink }]}>
              {affordImpact.canAfford
                ? `Yes. You’ll still have ${inr(affordImpact.after)} unplanned this month.`
                : `Not without going over. It’s ${inr(affordImpact.amt - affordImpact.free)} more than you have unplanned.`}
            </Text>
          </Animated.View>
        )}
        <Pressable onPress={() => setAffordOpen(false)} style={[s.primary, { backgroundColor: accent, marginTop: 16, alignSelf: 'stretch' }]}>
          <Text style={[s.primaryText, { color: accentFg }]}>Done</Text>
        </Pressable>
      </Sheet>

      {/* Budget options */}
      <Sheet visible={!!menuBudget} onClose={() => setMenuBudget(null)} bg={surface} dark={isDark}>
        {menuBudget && (
          <>
            <View style={s.menuHead}>
              {menuBudget.isOverall ? (
                <View style={[s.othersIcon, { backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }]}>
                  <Feather name="pie-chart" size={18} color={accent} />
                </View>
              ) : (
                <CategoryIcon category={menuBudget.category} variant="soft" size={40} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={[s.menuTitle, { color: ink }]} numberOfLines={1}>
                  {menuBudget.name || (menuBudget.isOverall ? menuBudget.period || 'Monthly budget' : menuMeta?.label)}
                </Text>
                <Text style={[s.catSub, { color: muted }]}>Budget {inr(Number(menuBudget.limitAmount || 0))}</Text>
              </View>
            </View>

            <View style={[s.menuGroup, { borderColor: line }]}>
              <View style={[s.menuRow, { borderBottomColor: line }]}>
                <Feather name="activity" size={18} color={ink} />
                <View style={{ flex: 1 }}>
                  <Text style={[s.menuLabel, { color: ink }]}>Track spending</Text>
                  <Text style={[s.catSub, { color: muted }]}>{menuBudget.isPaused ? 'Paused. Payments don’t count.' : 'Payments count toward this budget.'}</Text>
                </View>
                <Switch
                  value={!menuBudget.isPaused}
                  onValueChange={() => togglePause(menuBudget)}
                  trackColor={{ false: isDark ? '#3A3A3C' : '#D1D5DB', true: '#16A34A' }}
                  thumbColor="#FFFFFF"
                  ios_backgroundColor={isDark ? '#3A3A3C' : '#D1D5DB'}
                />
              </View>

              {isEditingLimit ? (
                <View style={[s.menuRow, { borderBottomColor: line }]}>
                  <View style={[s.limitBox, { borderColor: field, backgroundColor: pageBg }]}>
                    <Text style={[s.limitRupee, { color: muted }]}>₹</Text>
                    <TextInput
                      value={editLimitStr}
                      onChangeText={(t) => setEditLimitStr(t.replace(/[^0-9.]/g, ''))}
                      keyboardType="decimal-pad"
                      autoFocus
                      style={[s.limitInput, { color: ink }]}
                      accessibilityLabel="New budget amount"
                    />
                  </View>
                  <Pressable onPress={saveLimit} disabled={savingEdit} style={[s.limitSave, { backgroundColor: accent }]}>
                    {savingEdit ? <ActivityIndicator size="small" color={accentFg} /> : <Text style={[s.limitSaveText, { color: accentFg }]}>Save</Text>}
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => setIsEditingLimit(true)} style={[s.menuRow, { borderBottomColor: line }, menuIsCategory && !planOn && { borderBottomWidth: 0 }]}>
                  <Feather name="edit-3" size={18} color={ink} />
                  <Text style={[s.menuLabel, { color: ink, flex: 1 }]}>Change amount</Text>
                  <Text style={[s.menuValue, { color: muted }]}>{inr(Number(menuBudget.limitAmount || 0))}</Text>
                </Pressable>
              )}

              {/* With a salary plan on: which part this category counts in */}
              {menuIsCategory && planOn && (
                <View style={[s.menuRow, s.typeMenuRow]}>
                  <View style={s.typeMenuHead}>
                    <Feather name="layers" size={18} color={ink} />
                    <Text style={[s.menuLabel, { color: ink }]}>Counts as</Text>
                  </View>
                  <View style={s.typeRow} accessibilityRole="radiogroup" accessibilityLabel="Counts as">
                    {(['need', 'want', 'save'] as const).map((b) => {
                      const c = bucketColors(isDark);
                      const on = bucketOf(menuBudget.category, salaryPlan.working.buckets) === b;
                      const col = b === 'need' ? c.need : b === 'want' ? c.want : c.save;
                      const bg = b === 'need' ? c.needBg : b === 'want' ? c.wantBg : c.saveBg;
                      const label = b === 'need' ? 'Need' : b === 'want' ? 'Want' : 'Saving';
                      return (
                        <Pressable
                          key={b}
                          onPress={() => setMenuError(salaryPlan.moveCategory(menuBudget.category, b) ?? '')}
                          style={({ pressed }) => [
                            s.typePill,
                            { borderColor: on ? col : line, backgroundColor: on ? bg : 'transparent' },
                            pressed && { opacity: 0.75 },
                          ]}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: on }}
                        >
                          <Text style={[s.typePillText, { color: on ? col : muted }, on && { fontWeight: '800' }]}>{label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Same rule as the History card: nothing to end once the dates are over. */}
              {menuCanEnd && (
                <Pressable
                  onPress={() => {
                    toggleDone(menuBudget);
                    setMenuBudget({ ...menuBudget, isDone: !menuBudget.isDone });
                  }}
                  style={[s.menuRow, { borderBottomColor: line }]}
                >
                  <Feather name={menuBudget.isDone ? 'rotate-ccw' : 'stop-circle'} size={18} color={ink} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.menuLabel, { color: ink }]}>{menuBudget.isDone ? 'Reopen' : 'End early'}</Text>
                    <Text style={[s.catSub, { color: muted }]}>
                      {menuBudget.isDone ? 'Start tracking this budget again.' : 'Stop this budget before its end date.'}
                    </Text>
                  </View>
                </Pressable>
              )}

              {/* A category budget is part of its month, so only months and events can be copied */}
              {!menuIsCategory && (
                <Pressable
                  onPress={() => {
                    const b = menuBudget;
                    setMenuBudget(null);
                    navigation.navigate('CreateBudget', { cloneFromBudgetId: b.id, initialType: b.isOverall ? 'monthly' : 'custom_event' });
                  }}
                  style={[s.menuRow, { borderBottomWidth: 0 }]}
                >
                  <Feather name="copy" size={18} color={ink} />
                  <Text style={[s.menuLabel, { color: ink, flex: 1 }]}>Use as a template</Text>
                  <Feather name="chevron-right" size={16} color={muted} />
                </Pressable>
              )}
            </View>

            {menuError ? <Text style={[s.menuError, { color: red }]}>{menuError}</Text> : null}

            <Pressable
              onPress={() => {
                const b = menuBudget;
                setMenuBudget(null);
                deleteBudget(b);
              }}
              style={[s.deleteRow, { borderColor: line }]}
            >
              <Feather name="trash-2" size={18} color={red} />
              <Text style={[s.menuLabel, { color: red }]}>Delete budget</Text>
            </Pressable>
          </>
        )}
      </Sheet>

      {/* Left-out payments */}
      <Sheet visible={excludedOpen} onClose={() => setExcludedOpen(false)} bg={surface} dark={isDark}>
        <Text style={[s.sheetTitle, { color: ink }, heading]}>Left out of budget</Text>
        <Text style={[s.sheetText, { color: muted }]}>These payments don’t count toward your budget. They still show on Home and in your bank history.</Text>
        <ScrollView style={{ maxHeight: 340, marginTop: 8 }} showsVerticalScrollIndicator={false}>
          {excludedTransactionsList.length === 0 ? (
            <Text style={[s.expandEmpty, { color: muted, paddingVertical: 20, textAlign: 'center' }]}>Nothing left out right now.</Text>
          ) : (
            excludedTransactionsList.map((tx: any, i: number) => (
              <View key={tx.id} style={[s.txLine, i < excludedTransactionsList.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}>
                <CategoryIcon category={tx.category} variant="soft" size={36} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.txName, { color: ink }]} numberOfLines={1}>{counterpartyName(tx) || tx.merchant || 'Payment'}</Text>
                  <Text style={[s.txDate, { color: muted }]}>{format(new Date(Number(tx.timestamp || tx.date)), 'd MMM')}</Text>
                </View>
                <Text style={[s.txAmt, { color: ink }]}>{inr(Math.abs(parseFloat(tx.amount || 0)))}</Text>
                <Pressable onPress={() => restoreTx(tx.id)} style={[s.miniBtn, { borderColor: field }]}>
                  <Text style={[s.miniBtnText, { color: isDark ? LIME : '#0B6B3A' }]}>Count it</Text>
                </Pressable>
              </View>
            ))
          )}
        </ScrollView>
        {excludedTransactionsList.length > 1 && (
          <Pressable
            onPress={() => {
              restoreAll();
              setExcludedOpen(false);
            }}
            style={[s.primary, { backgroundColor: accent, marginTop: 16, alignSelf: 'stretch' }]}
          >
            <Text style={[s.primaryText, { color: accentFg }]}>Count all again</Text>
          </Pressable>
        )}
      </Sheet>

      {/* A refused move: rises from the bottom, stays 4 seconds, then fades */}
      {dragNote && (
        <WarningToast
          key={dragNote.title + dragNote.body}
          title={dragNote.title}
          body={dragNote.body}
          bottom={insets.bottom + 96}
          onClose={() => setDragNote(null)}
        />
      )}

      {/* The category being dragged, following the finger */}
      {drag && (
        <View pointerEvents="none" style={[s.dragCard, { top: drag.y - 34, backgroundColor: surface, borderColor: drag.over ? accent : line }]}>
          <CategoryIcon category={drag.budget.category} variant="soft" size={36} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.catName, { color: ink }]} numberOfLines={1}>
              {drag.budget.name || getCategoryMeta(drag.budget.category, false, drag.budget.customCategoryDef).label}
            </Text>
            <Text style={[s.catSub, { color: muted }]}>
              {drag.over && drag.over !== drag.from
                ? `Move to ${drag.over === 'need' ? 'Needs' : drag.over === 'want' ? 'Wants' : 'Savings'}`
                : 'Drag onto Needs, Wants or Savings'}
            </Text>
          </View>
          <Text style={[s.catRight, { color: ink }]}>{inr(Number(drag.budget.limitAmount || 0))}</Text>
        </View>
      )}
    </View>
  );
};

/**
 * A warning that rises from the bottom, shows a lime line running out over 4 seconds, then
 * fades. Tap to dismiss early.
 */
const WarningToast: React.FC<{ title: string; body: string; bottom: number; onClose: () => void }> = ({ title, body, bottom, onClose }) => {
  const left = useSharedValue(100);
  useEffect(() => {
    left.value = withTiming(0, { duration: 4000, easing: Easing.linear });
  }, []);
  const line = useAnimatedStyle(() => ({ width: `${left.value}%` }));
  return (
    <Animated.View entering={FadeInDown.duration(260)} exiting={FadeOut.duration(320)} style={[s.toast, { bottom }]}>
      <Pressable onPress={onClose} accessibilityRole="alert" accessibilityLabel={`${title}. ${body}`}>
        <View style={s.toastRow}>
          <View style={s.toastIcon}>
            <Feather name="alert-circle" size={15} color="#0B1F17" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.toastTitle}>{title}</Text>
            <Text style={s.toastBody}>{body}</Text>
          </View>
        </View>
        <View style={s.toastTrack}>
          <Animated.View style={[s.toastLine, line]} />
        </View>
      </Pressable>
    </Animated.View>
  );
};

/**
 * Hold a row, then drag it. The gesture is made once per row and reads the latest handlers
 * from a ref: a gesture rebuilt on every render (the screen re-renders on each finger move)
 * cancels the drag in progress, and the row under the finger then starts a new one.
 */
const DragToMove: React.FC<{
  /** Starts at once (a drag handle) instead of after a long press. */
  immediate?: boolean;
  onStart: (y: number) => void;
  onMove: (y: number) => void;
  onEnd: (dropped: boolean) => void;
  children: React.ReactElement;
}> = ({ immediate, onStart, onMove, onEnd, children }) => {
  const handlers = useRef({ onStart, onMove, onEnd });
  handlers.current = { onStart, onMove, onEnd };
  const active = useRef(false);
  const gesture = useMemo(
    () =>
      (immediate ? Gesture.Pan().minDistance(3) : Gesture.Pan().activateAfterLongPress(320))
        .runOnJS(true)
        .onStart((e) => {
          active.current = true;
          handlers.current.onStart(e.absoluteY);
        })
        .onUpdate((e) => handlers.current.onMove(e.absoluteY))
        .onEnd(() => {
          active.current = false;
          handlers.current.onEnd(true);
        })
        .onFinalize(() => {
          if (active.current) {
            active.current = false;
            handlers.current.onEnd(false);
          }
        }),
    [immediate]
  );
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
};

/**
 * Cards side by side, one at a time: swipe (or tap a dot) to move. No auto-slide. Every card
 * gets the first card's height, so they look the same size. One card = no pager.
 *
 * Moved by a gesture-handler pan, not a horizontal ScrollView: the bottom tabs also swipe
 * sideways, and Android hands them any swipe a ScrollView can't use (past the last card). A
 * pan that has started keeps the touch, so swiping on the cards never changes the app tab.
 */
const CardPager: React.FC<{ pages: React.ReactNode[]; labels: string[]; dotOn: string; dotOff: string }> = ({
  pages,
  labels,
  dotOn,
  dotOff,
}) => {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const [height, setHeight] = useState(0);
  const offset = useRef(new RNAnimated.Value(0)).current;
  const pageRef = useRef(0);
  const count = pages.length;

  const settle = useCallback(
    (target: number) => {
      const next = Math.max(0, Math.min(count - 1, target));
      pageRef.current = next;
      setPage(next);
      RNAnimated.spring(offset, { toValue: -next * width, useNativeDriver: true, speed: 18, bounciness: 2 }).start();
    },
    [count, offset, width]
  );

  // Keep the shown card in place when the width changes (rotation, first layout)
  useEffect(() => {
    offset.setValue(-pageRef.current * width);
  }, [offset, width]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX([-8, 8])
        .failOffsetY([-12, 12])
        .onUpdate((e) => {
          const at = pageRef.current;
          let dx = e.translationX;
          // Past the first or last card: a little give, then it springs back
          if ((at === 0 && dx > 0) || (at === count - 1 && dx < 0)) dx *= 0.25;
          offset.setValue(-at * width + dx);
        })
        .onEnd((e) => {
          const at = pageRef.current;
          if (e.translationX < -width * 0.2 || e.velocityX < -500) settle(at + 1);
          else if (e.translationX > width * 0.2 || e.velocityX > 500) settle(at - 1);
          else settle(at);
        })
        .onFinalize((_e, success) => {
          if (!success) settle(pageRef.current);
        }),
    [count, offset, settle, width]
  );

  if (count < 2) return <>{pages}</>;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <GestureDetector gesture={pan}>
          <View style={[{ overflow: 'hidden' }, height ? { height } : null]}>
            <RNAnimated.View style={{ flexDirection: 'row', alignItems: 'flex-start', width: width * count, transform: [{ translateX: offset }] }}>
              {pages.map((node, i) => (
                <View
                  key={i}
                  // The first card sets the height; the others fill it
                  style={i === 0 ? { width } : { width, height: height || undefined }}
                  onLayout={i === 0 ? (e) => setHeight(e.nativeEvent.layout.height) : undefined}
                  accessibilityElementsHidden={i !== page}
                  importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}
                >
                  {node}
                </View>
              ))}
            </RNAnimated.View>
          </View>
        </GestureDetector>
      )}
      <View style={s.pagerDots}>
        {pages.map((_, i) => (
          <Pressable
            key={i}
            onPress={() => settle(i)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Show ${labels[i] ?? `card ${i + 1}`}`}
            accessibilityState={{ selected: page === i }}
          >
            <View style={[s.pagerDot, { backgroundColor: page === i ? dotOn : dotOff, width: page === i ? 18 : 6 }]} />
          </Pressable>
        ))}
      </View>
    </View>
  );
};

const s = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 2 },
  viewChip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingLeft: 12, paddingRight: 10, borderRadius: 15 },
  viewChipText: { fontSize: 13, fontWeight: '700' },
  viewRadioOn: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  viewRadioOff: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
  pageTitle: { fontSize: 24, letterSpacing: -0.5 },
  plus: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },


  monthPick: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 10, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.12)' },
  monthPickText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  monthOption: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  monthOptionTitle: { fontSize: 15, fontWeight: '600' },
  monthOptionSub: { fontSize: 12, marginTop: 2 },
  monthTag: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 22, borderRadius: 11 },
  monthTagText: { fontSize: 11, fontWeight: '700' },
  liveDot: { width: 6, height: 6, borderRadius: 3 },

  pagerDots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: 10 },
  pagerDot: { height: 6, borderRadius: 3 },
  hero: { marginTop: 10, borderRadius: 20, backgroundColor: FOREST, paddingHorizontal: 16, paddingVertical: 14, overflow: 'hidden' },
  heroRing: { position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 1, borderColor: 'rgba(184,243,107,0.14)', right: -60, top: -80 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroMeta: { color: '#B5CEC1', fontSize: 12, fontWeight: '600' },
  heroDots: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroAmount: { fontSize: 25, letterSpacing: -0.6, marginTop: 4, fontVariant: ['tabular-nums'] },
  heroSub: { color: '#D9E7DF', fontSize: 12, marginTop: 1 },
  heroStats: { flexDirection: 'row', marginTop: 10 },
  statLabel: { color: '#B5CEC1', fontSize: 11 },
  statValue: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', marginTop: 1, fontVariant: ['tabular-nums'] },
  affordBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 10, borderRadius: 13, backgroundColor: LIME },
  affordText: { color: FOREST, fontSize: 11, fontWeight: '700' },

  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingTop: 16, paddingBottom: 8 },
  sectionTitle: { fontSize: 14, fontWeight: '700' },
  link: { fontSize: 13, fontWeight: '600' },

  group: { borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  catRow: { paddingHorizontal: 16, paddingVertical: 14 },
  catTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  catName: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  catSub: { fontSize: 12, marginTop: 2 },
  catRight: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dots: { width: 28, alignItems: 'center', marginRight: -6 },
  pausedPill: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 },
  pausedText: { fontSize: 11, fontWeight: '700' },
  othersIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },

  expand: { paddingHorizontal: 16, paddingBottom: 8 },
  expandEmpty: { fontSize: 13, paddingVertical: 8 },
  txLine: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  txName: { fontSize: 14, fontWeight: '600' },
  txDate: { fontSize: 12, marginTop: 1 },
  txAmt: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  txOut: { width: 30, alignItems: 'center' },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  groupName: { flex: 1, fontSize: 14, fontWeight: '700' },
  groupAmt: { fontSize: 14, fontWeight: '700' },
  miniBtn: { height: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, justifyContent: 'center' },
  miniBtnText: { fontSize: 12, fontWeight: '700' },

  note: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, padding: 16 },
  noteText: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  leftOut: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingVertical: 16 },
  leftOutText: { flex: 1, fontSize: 13 },

  empty: { borderWidth: 1, borderRadius: 26, padding: 24, alignItems: 'center', marginTop: 16 },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 22, letterSpacing: -0.4, marginTop: 16, textAlign: 'center' },
  emptyText: { fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: 'center', maxWidth: 290 },
  primary: { height: 52, paddingHorizontal: 22, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  primaryText: { fontSize: 15, fontWeight: '700' },

  eventCard: { borderWidth: 1, borderRadius: 22, padding: 16 },
  eventFoot: { fontSize: 12, marginTop: 8 },

  filterRow: { flexDirection: 'row', gap: 8, paddingTop: 16, paddingBottom: 12 },
  filterChip: { height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center' },
  filterText: { fontSize: 13, fontWeight: '600' },
  histTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  histStats: { flexDirection: 'row', paddingVertical: 14 },
  histLabel: { fontSize: 12 },
  histValue: { fontSize: 15, fontWeight: '700', marginTop: 2, fontVariant: ['tabular-nums'] },
  backLink: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 2, paddingTop: 12 },
  backLinkText: { fontSize: 13, fontWeight: '600' },
  histOpen: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 10 },
  histOpenText: { fontSize: 13, fontWeight: '600' },
  histActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  histPrimary: { flex: 1, flexDirection: 'row', gap: 6, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  histPrimaryText: { fontSize: 13, fontWeight: '700' },
  histSecondary: { height: 42, paddingHorizontal: 16, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  histSecondaryText: { fontSize: 13, fontWeight: '600' },

  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 18 },
  sheetTitle: { fontSize: 22, letterSpacing: -0.4 },
  sheetText: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  amountBox: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 66, borderRadius: 18, borderWidth: 1, paddingHorizontal: 16, marginTop: 16 },
  amountRupee: { fontSize: 22 },
  amountInput: { flex: 1, fontSize: 30, letterSpacing: -0.6, paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  verdict: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 16, padding: 14, marginTop: 12 },
  verdictText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600' },

  menuHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  menuTitle: { fontSize: 17, fontWeight: '700' },
  menuGroup: { borderWidth: 1, borderRadius: 20, overflow: 'hidden' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
  menuLabel: { fontSize: 15, fontWeight: '600' },
  menuValue: { fontSize: 14, fontWeight: '600' },
  menuError: { fontSize: 13, fontWeight: '600', marginTop: 10 },
  dragCard: {
    position: 'absolute',
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1.5,
    shadowColor: '#0B1F17',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 12,
    transform: [{ scale: 1.03 }],
  },
  partCard: { borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  partEmpty: { fontSize: 13, paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth },
  dropSlot: { marginHorizontal: 12, marginBottom: 12, marginTop: 4, height: 52, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', backgroundColor: 'rgba(255,255,255,0.6)' },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 4, paddingRight: 16, paddingVertical: 12 },
  dragHandle: { width: 28, height: 40, alignItems: 'center', justifyContent: 'center' },
  planRowName: { fontSize: 14.5, fontWeight: '600', flexShrink: 1 },
  planRowRight: { fontSize: 14.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  toast: { position: 'absolute', left: 16, right: 16, borderRadius: 20, backgroundColor: '#0B3D2C', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, shadowColor: '#0B1F17', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.3, shadowRadius: 24, elevation: 14 },
  toastRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  toastIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#F59F00', alignItems: 'center', justifyContent: 'center' },
  toastTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  toastBody: { color: '#D9E7DF', fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  toastTrack: { marginTop: 12, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  toastLine: { height: 3, backgroundColor: '#B8F36B' },
  swipeAction: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  swipeActionText: { fontSize: 11.5, fontWeight: '700' },
  typeMenuRow: { flexDirection: 'column', alignItems: 'stretch', gap: 10, borderBottomWidth: 0 },
  typeMenuHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  typeRow: { flexDirection: 'row', gap: 8 },
  typePill: { flex: 1, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  typePillText: { fontSize: 13.5, fontWeight: '600' },
  limitBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12 },
  limitRupee: { fontSize: 16, fontWeight: '700' },
  limitInput: { flex: 1, fontSize: 17, fontWeight: '700', paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  limitSave: { height: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  limitSaveText: { fontSize: 14, fontWeight: '700' },
  deleteRow: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 56, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, marginTop: 12 },
});

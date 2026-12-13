// src/navigation/GoalDetailModal.tsx
//
// One goal in full: photo that fills with colour as you save, a milestone path,
// your monthly plan, linked account, history, and one big "Add money" button.
// Every sub-sheet (add, take out, history item, options, edit plan, account,
// move money) opens inside this one modal so the keyboard behaves on Android.

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useGoalAccounts } from '../features/goals/useGoalAccounts';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
  FlatList,
  Platform,
  useWindowDimensions,
  Image,
  ActivityIndicator,
  Keyboard,
  BackHandler,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeOut, SlideInDown, ZoomIn, useSharedValue, useAnimatedStyle, withTiming, Easing } from 'react-native-reanimated';
import { Feather, Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { useTheme, Goal, SavingsEntry, useGoalsStore, showGlobalConfirm, useIncomeStore, useTransactionStore } from '../store';
import { useNavigation } from '@react-navigation/native';
import { CategoryIcon } from '../components/CategoryIcon';
import { getCategory } from '../constants/categories';
import { banksThenCash } from '../services/cashService';
import { NOT_LINKED, heldByPlace, normalizePlaces, placeIncreases, placesOf, primaryAccount } from '../features/goals/goalAccounts';
import {
  getGoalPacing,
  goalService,
  GOAL_CATEGORIES,
  calculateRequiredMonthly,
  calculateRequiredMonths,
  longestPlanMonths,
  getStrategyRecommendation,
} from '../services/goalService';
import { getBankAllocationSummary, validateBankDeposit, formatBankOptionSubtitle } from '../features/goals/services/goalBankAllocationService';
import { formatIndianFullRupees, formatIndianCompactRupees } from '../features/goals/services/goalNudgeTemplates';
import { GoalImagePickerModal } from '../features/goals/components/GoalImagePickerModal';
import { actualDateLabel, finishMonth, milestoneStops, savingMonthsUntil, stopDateLabel, thisMonthCovered } from '../features/goals/milestones';

/** yyyy-mm-dd, `months` calendar months from today (local date, same day of the month). */
/** The plan's target date: the month the last saving lands, this month counted as the first. */
const finishDateFor = (months: number, covered: boolean): string => {
  const now = new Date();
  const f = finishMonth(months, now, covered);
  const d = new Date(f.getFullYear(), f.getMonth(), Math.min(now.getDate(), 28), 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
import { getCoverImageUri } from '../features/goals/services/goalIllustrationMap';
import { getGoalPacing as getTicketPacing, normalizeTargetYearMonth } from '../features/goals/services/goalPacingService';
import { MetroLine, Perforation, goalStatusLabel, shortBankName, toneColor } from '../features/goals/components/ticketParts';
import { GoalIcon } from '../features/goals/components/GoalIcon';
import { BankIcon, hasBankLogo } from '../components/BankIcon';
import { getBankCode } from '../constants/bankBrand';

const FOREST = '#0B3D2C';
/** Edit sheet's month ruler: one tick per month, as long as the plan still asks ₹1 a month. */
const RULER_TICK = 14;
/** Short names for the goal types on the Move sheet's icon strip. */
const GOAL_SHORT: Record<string, string> = {
  bike: 'Bike', car: 'Car', home: 'Home', travel: 'Travel', wedding: 'Wedding', education: 'Study',
  emergency: 'Emergency', gadget: 'Gadget', gold: 'Gold', business: 'Business', fire: 'Retire', custom: 'Other',
};
const LIME = '#B8F36B';
const MILESTONES = [25, 50, 75, 100];

type Sheet = null | 'deposit' | 'withdraw' | 'entry' | 'options' | 'edit' | 'bank' | 'deploy';

const toDate = (v: string | number | undefined) => {
  if (!v) return null;
  const raw = String(v).trim();
  const d = new Date(raw.length === 10 ? `${raw}T00:00:00` : raw.length === 7 ? `${raw}-01T00:00:00` : raw);
  return isNaN(d.getTime()) ? null : d;
};
const shortDate = (v: any) => toDate(v)?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) || '';
const longDate = (v: any) => toDate(v)?.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) || '';
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

interface GoalDetailModalProps {
  goal: Goal | null;
  visible: boolean;
  onClose: () => void;
  onUpdated?: () => void;
  /** Leaving to open one of its payments: hide, but come back to this goal afterwards. */
  onOpenPayment?: () => void;
}

export const GoalDetailModal: React.FC<GoalDetailModalProps> = ({ goal, visible, onClose, onUpdated, onOpenPayment }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };

  const bankProfiles = useGoalAccounts();
  const allGoals = useGoalsStore((s) => s.goals);
  const updateGoal = useGoalsStore((s) => s.updateGoal);

  const [sheet, setSheet] = useState<Sheet>(null);
  const [sheetError, setSheetError] = useState('');
  const [busy, setBusy] = useState(false);
  const [heroWidth, setHeroWidth] = useState(0);
  const [imagePickerOpen, setImagePickerOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const [celebrate, setCelebrate] = useState<null | { title: string; text: string }>(null);

  // Add / take out
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');
  // Add / take out: which of the goal's places the money goes to or comes from
  const [moneyPlace, setMoneyPlace] = useState<string>(NOT_LINKED);
  // Kept in sheet: the places being picked
  const [draftPlaces, setDraftPlaces] = useState<string[]>([]);
  // History item
  const [selectedEntry, setSelectedEntry] = useState<SavingsEntry | null>(null);
  // Edit plan
  const [editName, setEditName] = useState('');
  const [editTarget, setEditTarget] = useState('');
  const [editMode, setEditMode] = useState<'by_date' | 'by_monthly'>('by_date');
  const [editMonths, setEditMonths] = useState(12);
  const [editMonthly, setEditMonthly] = useState('');
  const [editPriority, setEditPriority] = useState<'high' | 'medium' | 'low'>('medium');
  // Edit sheet (canvas: Plan · Ticket + timeline): the month ruler and whether Each month is being typed
  const rulerRef = useRef<FlatList<number>>(null);
  const rulerDragging = useRef(false);
  const [rulerWidth, setRulerWidth] = useState(0);
  const [editTypingMonthly, setEditTypingMonthly] = useState(false);
  // Move money (wealth stash)
  const [deployAmount, setDeployAmount] = useState('');
  const [deployName, setDeployName] = useState('');
  const [deployCategory, setDeployCategory] = useState('travel');
  const [deployTarget, setDeployTarget] = useState('');

  const activeGoal = useMemo(() => (goal ? allGoals.find((g) => g.id === goal.id) || goal : null), [goal, allGoals]);
  // History rows that came from a tagged payment show that payment (docs/plans/payment-to-goal.md)
  const navigation = useNavigation<any>();
  const incomes = useIncomeStore((st) => st.incomeRecords) as any[];
  const txns = useTransactionStore((st) => st.transactions) as any[];

  // Sync history from the server when opened
  useEffect(() => {
    if (!visible || !activeGoal?.id) return;
    goalService
      .getGoalHistory(activeGoal.id)
      .then((history: any[]) => {
        setOpenedAt(Date.now());
        if (Array.isArray(history) && history.length > 0) {
          updateGoal(activeGoal.id, {
            entries: history.map((h: any) => ({
              id: h.id,
              amount: parseFloat(String(h.amount || 0)),
              at: h.at,
              type: h.type,
              note: h.note || undefined,
              ...(h.sourceTxnId ? { sourceTxnId: h.sourceTxnId, sourceKind: h.sourceKind || undefined } : {}),
              ...(h.bankId ? { bankId: h.bankId } : {}),
            })),
          });
        }
      })
      .catch((err: any) => console.warn('[GoalDetail] History fetch failed:', err));
  }, [visible, activeGoal?.id]);

  // Android back closes the top sheet first
  useEffect(() => {
    if (!visible || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (celebrate) {
        setCelebrate(null);
        return true;
      }
      if (sheet) {
        Keyboard.dismiss();
        setSheet(null);
        setSheetError('');
        setSelectedEntry(null);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [visible, sheet, celebrate]);

  // Where the money is kept: one place, several, or none. `linkedBank` is the first account.
  const places = useMemo(() => (activeGoal ? placesOf(activeGoal) : []), [activeGoal]);
  const bankOf = (id: string) => bankProfiles.find((b) => b.id === id) || null;
  const placeBanks = useMemo(() => places.filter((p) => p !== NOT_LINKED).map((p) => bankProfiles.find((b) => b.id === p)).filter(Boolean) as any[], [places, bankProfiles]);
  const linkedBank = placeBanks[0] || null;
  // The account the check card talks about: one that's short, else the first
  const bankSummary = useMemo(() => {
    const sums = placeBanks.map((b) => getBankAllocationSummary(b, allGoals));
    return sums.find((x) => x.isOverallocated) || sums[0] || null;
  }, [placeBanks, allGoals]);
  const summaryBank = bankSummary ? bankOf(bankSummary.bankId) : null;
  const heldHere = useMemo(() => (activeGoal ? heldByPlace(activeGoal) : {}), [activeGoal]);
  const freeIn = (id: string) => (id === NOT_LINKED || !bankOf(id) ? Infinity : validateBankDeposit(bankOf(id)!, allGoals, 0).maxAllowed);
  const placeName = (id: string) => (id === NOT_LINKED ? 'Not linked' : shortBankName(bankOf(id)?.bankName || 'Account'));
  const coverUri = useMemo(() => (activeGoal ? getCoverImageUri(activeGoal) : ''), [activeGoal]);
  const pacing = useMemo(() => (activeGoal ? getGoalPacing(activeGoal) : null), [activeGoal]);

  const fill = useSharedValue(0);
  useEffect(() => {
    fill.value = withTiming(Math.min(100, pacing?.progressPercent || 0), { duration: 900, easing: Easing.out(Easing.cubic) });
  }, [pacing?.progressPercent]);
  const pathStyle = useAnimatedStyle(() => ({ width: `${fill.value}%` }));

  // Edit plan maths (unchanged)
  const parsedEditTarget = Math.max(1000, parseFloat(editTarget) || 0);
  const editSaved = activeGoal?.currentAmount || 0;
  const editStrategy = useMemo(
    () => (activeGoal ? getStrategyRecommendation(editMonths, activeGoal.category) : { title: 'Balanced', expectedReturn: 8.5 }),
    [editMonths, activeGoal?.category]
  );
  // The one rule on a plan: at least ₹1 a month. That sets how far out it can go.
  const editMaxMonths = useMemo(
    () => longestPlanMonths(parsedEditTarget, editSaved, editStrategy.expectedReturn),
    [parsedEditTarget, editSaved, editStrategy.expectedReturn]
  );
  const editMonthsInRange = Math.min(Math.max(1, editMonths), editMaxMonths);
  const editSolvedMonthly = useMemo(
    () => calculateRequiredMonthly(parsedEditTarget, editSaved, editMonthsInRange, editStrategy.expectedReturn),
    [parsedEditTarget, editSaved, editMonthsInRange, editStrategy.expectedReturn]
  );
  const typedEditMonthly = parseFloat(editMonthly) || 0;
  const editMonthlyTooLow = editMode === 'by_monthly' && typedEditMonthly < 1;
  const parsedEditMonthly = typedEditMonthly >= 1 ? typedEditMonthly : Math.max(1, editSolvedMonthly);
  const editSolvedMonths = useMemo(
    () => calculateRequiredMonths(parsedEditTarget, editSaved, parsedEditMonthly, editStrategy.expectedReturn),
    [parsedEditTarget, editSaved, parsedEditMonthly, editStrategy.expectedReturn]
  );
  const effectiveMonths = editMode === 'by_date' ? editMonthsInRange : editSolvedMonths;
  const effectiveMonthly = editMode === 'by_date' ? editSolvedMonthly : parsedEditMonthly;
  // This month's saving already in? Then the plan's savings start next month.
  const editCovered = thisMonthCovered(activeGoal?.entries, effectiveMonthly);
  const effectiveDateLabel = finishMonth(effectiveMonths, new Date(), editCovered).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  // Ruler follows the plan when Each month drives it (or the sheet opens); a drag sets the months
  useEffect(() => {
    if (sheet !== 'edit' || !rulerWidth || rulerDragging.current) return;
    rulerRef.current?.scrollToOffset({ offset: (Math.min(editMaxMonths, Math.max(1, effectiveMonths)) - 1) * RULER_TICK, animated: true });
  }, [sheet, rulerWidth, effectiveMonths, editMaxMonths]);

  if (!activeGoal || !pacing) return null;

  /* ---------------- Derived ---------------- */

  const pct = Math.min(100, Math.max(0, pacing.progressPercent));
  const remaining = Math.max(0, activeGoal.targetAmount - activeGoal.currentAmount);
  const requiredMonthly = remaining > 0 ? Math.ceil(remaining / Math.max(1, pacing.monthsLeft)) : 0;
  // The plan you set on Change target or plan; the simple split is only a fallback for goals without one
  const planMonthly = activeGoal.committedMonthly || activeGoal.monthlyContribution || requiredMonthly;
  // The plan ticket's own maths (months to the target date, growth at that horizon's rate), so the
  // stations on the line and the ticket's ARRIVES land on the same month
  const planTargetTime = toDate(activeGoal.targetDate)?.getTime();
  const planMonthsLeft = planTargetTime ? savingMonthsUntil(new Date(planTargetTime), new Date(), thisMonthCovered(activeGoal.entries, planMonthly)) : 12;
  const planRate = getStrategyRecommendation(planMonthsLeft, activeGoal.category).expectedReturn;
  const planMonthsTo = (amount: number, pace: number) => calculateRequiredMonths(amount, activeGoal.currentAmount || 0, pace, planRate);
  const isStash = activeGoal.category === 'wealth_stash' || !!activeGoal.isMilestoneBased;
  const done = pct >= 100;
  const targetDateLabel = toDate(activeGoal.targetDate)?.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) || null;
  const ticketPacing = getTicketPacing(activeGoal as any);
  const status = goalStatusLabel(ticketPacing.status, ticketPacing.monthsDelta);
  const statusTone = toneColor(done ? 'gold' : status.tone, isDark);
  const arrivalShort = (() => {
    const [y, m] = normalizeTargetYearMonth(activeGoal.targetDate).split('-').map(Number);
    return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} \u2019${String(y).slice(2)}`;
  })();
  const checkedAgo = (() => {
    const t = Number(linkedBank?.lastSyncTimestamp || 0);
    if (!t) return '';
    const mins = Math.max(0, Math.round((openedAt - t) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} h ago`;
    return `${Math.round(hrs / 24)} d ago`;
  })();
  const entries = [...(activeGoal.entries || [])].sort((a, b) => (toDate(b.at)?.getTime() || 0) - (toDate(a.at)?.getTime() || 0));
  const anyLinked = entries.some((e) => !!e.sourceTxnId);

  /* ---------------- Theme ---------------- */

  const ink = colors.text;
  const muted = colors.textSecondary;
  const pageBg = isDark ? colors.background : '#F3F6F4';
  const surface = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const field = isDark ? colors.border : '#DCE5E0';
  const accent = isDark ? LIME : FOREST;
  const accentFg = isDark ? FOREST : LIME;
  const accentInk = isDark ? FOREST : '#FFFFFF';
  const green = isDark ? LIME : '#0B6B3A';
  const red = isDark ? '#FFA8A8' : '#C92A2A';
  const softGreen = isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8';

  /* ---------------- Actions ---------------- */

  const closeSheet = () => {
    Keyboard.dismiss();
    setSheet(null);
    setSheetError('');
    setSelectedEntry(null);
  };
  const openSheet = (s: Sheet) => {
    setSheetError('');
    setSheet(s);
  };
  const refresh = () => onUpdated?.();

  const openAdd = (preset?: number) => {
    setAmountStr(preset ? String(preset) : '');
    setNote('');
    // The first place with money free, else the first place
    const list = places.length ? places : [NOT_LINKED];
    setMoneyPlace(list.find((p) => freeIn(p) > 0) || list[0]);
    openSheet('deposit');
  };
  const openWithdraw = () => {
    setAmountStr('');
    setNote('');
    const list = places.length ? places : [NOT_LINKED];
    setMoneyPlace(list.find((p) => (heldHere[p] || 0) > 0) || list[0]);
    openSheet('withdraw');
  };
  const openPlaces = () => {
    setDraftPlaces(places);
    openSheet('bank');
  };

  const confirmMoney = async () => {
    const value = parseFloat(amountStr);
    if (!value || value <= 0) return;
    setBusy(true);
    setSheetError('');
    try {
      // With one place (or none) the server puts it there; with several, the one picked
      const placeArg = places.length > 1 ? (moneyPlace === NOT_LINKED ? NOT_LINKED : moneyPlace) : undefined;
      if (sheet === 'deposit') {
        const bank = bankOf(moneyPlace);
        if (bank) {
          const v = validateBankDeposit(bank, allGoals, value);
          if (!v.valid) throw new Error(v.errorMessage || `${bank.bankName} doesn’t have that much free.`);
        }
        const before = pct;
        const after = Math.min(100, ((activeGoal.currentAmount + value) / activeGoal.targetAmount) * 100);
        await goalService.contribute(activeGoal.id, value, note.trim() || undefined, placeArg);
        closeSheet();
        refresh();
        const crossed = [...MILESTONES].reverse().find((m) => before < m && after >= m);
        if (crossed === 100) setCelebrate({ title: 'Goal reached', text: `You saved the full ${inr(activeGoal.targetAmount)} for ${activeGoal.name}.` });
        else if (crossed) setCelebrate({ title: `${crossed}% there`, text: `${inr(activeGoal.targetAmount - activeGoal.currentAmount - value)} left for ${activeGoal.name}. Keep going.` });
      } else {
        const there = places.length > 1 ? heldHere[moneyPlace] || 0 : activeGoal.currentAmount;
        if (value > there) throw new Error(places.length > 1 ? `You can take out up to ${inr(there)} from ${placeName(moneyPlace)}.` : `You can take out up to ${inr(there)}.`);
        await goalService.withdraw(activeGoal.id, value, note.trim() || undefined, placeArg);
        closeSheet();
        refresh();
      }
    } catch (e: any) {
      setSheetError(e?.message || 'That didn’t go through. Try again.');
    } finally {
      setBusy(false);
    }
  };

  /** The payment a History entry came from (tagged into this goal), if it's on this phone. */
  const paymentOf = (e: SavingsEntry): any | null => {
    if (!e.sourceTxnId) return null;
    const pool: any[] = e.sourceKind === 'transaction' ? txns : e.sourceKind === 'income' ? incomes : [...incomes, ...txns];
    const row = pool.find((r) => r.id === e.sourceTxnId);
    if (!row) return null;
    return { ...row, type: row.type || (incomes.includes(row) ? 'credit' : 'debit') };
  };

  const openPayment = (e: SavingsEntry) => {
    const tx = paymentOf(e);
    if (!tx) return;
    closeSheet();
    if (onOpenPayment) onOpenPayment();
    else onClose();
    navigation?.navigate?.('TransactionDetail', { transaction: tx });
  };

  /** Takes a tagged payment off the goal; the payment keeps its tag. */
  const unlinkEntry = (entry: SavingsEntry) => {
    const amt = inr(Number(entry.amount));
    showGlobalConfirm({
      title: 'Remove from goal?',
      message: entry.type === 'withdraw' ? `${amt} goes back into ${activeGoal.name}.` : `${amt} comes off ${activeGoal.name}.`,
      confirmText: 'Remove',
      cancelText: 'Keep it',
      isDestructive: true,
      icon: 'minus-circle',
      onConfirm: async () => {
        await goalService.linkPayment(entry.sourceTxnId!, entry.sourceKind || (paymentOf(entry)?.type === 'credit' ? 'income' : 'transaction'), null);
        closeSheet();
        refresh();
      },
    });
  };

  const deleteEntry = (entry: SavingsEntry) => {
    const amt = inr(Number(entry.amount));
    showGlobalConfirm({
      title: 'Delete this entry?',
      message: entry.type === 'withdraw' ? `${amt} goes back into ${activeGoal.name}.` : `${amt} comes off ${activeGoal.name}.`,
      confirmText: 'Delete',
      cancelText: 'Keep it',
      isDestructive: true,
      icon: 'trash-2',
      onConfirm: async () => {
        await goalService.deleteEntry(activeGoal.id, entry.id);
        closeSheet();
        refresh();
      },
    });
  };

  const openEdit = () => {
    setEditName(activeGoal.name);
    setEditTarget(String(Math.round(activeGoal.targetAmount)));
    setEditMonths(planMonthsLeft);
    const m = planMonthly;
    setEditMonthly(m > 0 ? String(m) : '');
    setEditMode(isStash ? 'by_monthly' : 'by_date');
    setEditPriority((activeGoal.priority as any) || 'medium');
    setEditTypingMonthly(false);
    openSheet('edit');
  };

  const saveEdit = async () => {
    if (!editName.trim()) return setSheetError('Give your goal a name.');
    if (parsedEditTarget < editSaved) return setSheetError(`The target can’t be less than the ${inr(editSaved)} you’ve already saved.`);
    setBusy(true);
    setSheetError('');
    try {
      if (editMonthlyTooLow) {
        setBusy(false);
        return setSheetError('Each month needs to be at least ₹1.');
      }
      const finalMonths = editMode === 'by_date' ? editMonthsInRange : editSolvedMonths;
      await goalService.updateGoal(activeGoal.id, {
        name: editName.trim(),
        targetAmount: parsedEditTarget,
        targetDate: finishDateFor(finalMonths, editCovered),
        committedMonthly: effectiveMonthly,
        monthlyContribution: effectiveMonthly,
        priority: editPriority,
      }, { mustSave: true });
      closeSheet();
      refresh();
    } catch (e: any) {
      setSheetError(e?.message || 'Couldn’t save your plan. Try again.');
    } finally {
      setBusy(false);
    }
  };

  /** Kept in sheet: tick or untick a place. Ticking keeps the order, new ones go last. */
  const togglePlace = (id: string) => {
    setSheetError('');
    setDraftPlaces((cur) => (cur.includes(id) ? cur.filter((p) => p !== id) : [...cur, id]));
  };

  const savePlaces = async () => {
    setSheetError('');
    const next = normalizePlaces(draftPlaces);
    // Money that would move into an account must fit in what's free there
    for (const [id, more] of Object.entries(placeIncreases(activeGoal, next))) {
      const bank = bankOf(id);
      if (!bank) continue;
      const v = validateBankDeposit(bank, allGoals, more);
      if (!v.valid) return setSheetError(`${inr(more)} of this goal would move to ${shortBankName(bank.bankName)}, but only ${inr(v.maxAllowed)} is free there.`);
    }
    setBusy(true);
    try {
      await goalService.updateGoal(activeGoal.id, { keptIn: next, linkedBankId: primaryAccount(next) }, { mustSave: true });
      closeSheet();
      refresh();
    } catch (e: any) {
      setSheetError(e?.message || 'Couldn’t change where it’s kept. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const giveUp = () => {
    closeSheet();
    showGlobalConfirm({
      title: `Delete ${activeGoal.name}?`,
      message: 'The goal and its history will be removed. Money in your bank isn’t affected.',
      confirmText: 'Delete goal',
      cancelText: 'Keep goal',
      isDestructive: true,
      icon: 'trash-2',
      onConfirm: async () => {
        await goalService.deleteGoal(activeGoal.id);
        onClose();
        refresh();
      },
    });
  };

  const levelUp = async () => {
    try {
      await goalService.advanceMilestone(activeGoal.id, 100000);
      refresh();
    } catch (e: any) {
      console.warn('[GoalDetail] Milestone failed:', e);
    }
  };

  const deploy = async () => {
    const amt = parseFloat(deployAmount);
    if (!amt || amt <= 0) return setSheetError('Enter an amount to move.');
    if (amt > activeGoal.currentAmount) return setSheetError(`You can move up to ${inr(activeGoal.currentAmount)}.`);
    if (!deployName.trim()) return setSheetError('Name the new goal.');
    const cat = GOAL_CATEGORIES.find((c: any) => c.id === deployCategory) || GOAL_CATEGORIES[0];
    setBusy(true);
    setSheetError('');
    try {
      await goalService.deployCapital(activeGoal.id, amt, {
        name: deployName.trim(),
        category: deployCategory,
        targetAmount: parseFloat(deployTarget) || Math.max(amt, cat.defaultAmount),
        targetMonths: cat.typicalMonths,
        color: cat.color,
        icon: cat.icon,
      });
      setDeployAmount('');
      setDeployName('');
      setDeployTarget('');
      closeSheet();
      refresh();
    } catch (e: any) {
      setSheetError(e?.message || 'Couldn’t move the money. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const saveCover = async (patch: Partial<Goal>) => {
    updateGoal(activeGoal.id, patch);
    setImagePickerOpen(false);
    try {
      await goalService.updateGoal(activeGoal.id, patch);
    } catch (e) {
      console.warn('[GoalDetail] Cover save failed:', e);
    }
    refresh();
  };

  /* ---------------- Pieces ---------------- */

  const Label = ({ children }: { children: React.ReactNode }) => <Text style={[s.label, { color: muted }]}>{children}</Text>;

  const Chip = ({ label, on, onPress, key }: { label: string; on?: boolean; onPress: () => void; key?: React.Key }) => (
    <Pressable key={key} onPress={onPress} style={[s.chip, on ? { backgroundColor: accent, borderColor: accent } : { backgroundColor: surface, borderColor: field }]} accessibilityState={{ selected: !!on }}>
      <Text style={[s.chipText, { color: on ? accentInk : ink }, on && { fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  );

  const AmountBox = ({ value, onChange, autoFocus, placeholder = '0' }: { value: string; onChange: (t: string) => void; autoFocus?: boolean; placeholder?: string }) => (
    <View style={[s.amountBox, { backgroundColor: pageBg, borderColor: field }]}>
      <Text style={[s.rupee, { color: muted }, heading]}>₹</Text>
      <TextInput
        value={value}
        onChangeText={(t) => {
          onChange(t.replace(/[^0-9.]/g, ''));
          if (sheetError) setSheetError('');
        }}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={muted}
        autoFocus={autoFocus}
        style={[s.amountInput, { color: ink }, heading]}
      />
    </View>
  );

  const Primary = ({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) => (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.primary, { backgroundColor: danger ? '#E03131' : accent, opacity: disabled ? 0.5 : 1 }, pressed && !disabled && { transform: [{ scale: 0.98 }] }]}
    >
      {busy ? <ActivityIndicator color={danger ? '#FFFFFF' : accentFg} /> : <Text style={[s.primaryText, { color: danger ? '#FFFFFF' : accentFg }]}>{label}</Text>}
    </Pressable>
  );

  const ErrorLine = () =>
    sheetError ? (
      <Animated.View entering={FadeIn.duration(200)} style={s.errorRow}>
        <Feather name="alert-circle" size={14} color={red} />
        <Text style={[s.errorText, { color: red }]}>{sheetError}</Text>
      </Animated.View>
    ) : null;

  /* ---------------- Sheets ---------------- */

  const renderSheet = () => {
    if (!sheet) return null;
    let title = '';
    let sub = '';
    let body: React.ReactNode = null;

    if (sheet === 'deposit' || sheet === 'withdraw') {
      const isDep = sheet === 'deposit';
      const v = parseFloat(amountStr) || 0;
      // Kept in an account: this sets aside money already in it (no payment, balance unchanged).
      // With several places the chips pick which one; everything below follows that pick.
      const multi = places.length > 1;
      const placeBank = bankOf(moneyPlace);
      const free = placeBank ? freeIn(moneyPlace) : Infinity;
      const there = multi ? heldHere[moneyPlace] || 0 : activeGoal.currentAmount;
      title = isDep ? (placeBank ? `Set aside from ${shortBankName(placeBank.bankName)}` : 'Add money') : 'Take money out';
      sub = isDep
        ? placeBank
          ? free > 0
            ? `${inr(free)} free in ${shortBankName(placeBank.bankName)}`
            : `Nothing free in ${shortBankName(placeBank.bankName)}`
          : `To ${activeGoal.name}`
        : multi
          ? `${inr(there)} of ${activeGoal.name} in ${placeName(moneyPlace)}`
          : `From ${activeGoal.name}, ${inr(activeGoal.currentAmount)} saved`;
      const placeChips = multi ? (
        <View style={[s.chipRow, { marginTop: 0, marginBottom: 12 }]}>
          {places.map((p) =>
            Chip({
              key: p,
              // Adding: what's free in each account. Taking out: what this goal keeps there.
              label: isDep
                ? bankOf(p) ? `${placeName(p)} · ${formatIndianCompactRupees(freeIn(p))} free` : placeName(p)
                : `${placeName(p)} · ${formatIndianCompactRupees(heldHere[p] || 0)}`,
              on: moneyPlace === p,
              onPress: () => {
                setMoneyPlace(p);
                setSheetError('');
              },
            }),
          )}
        </View>
      ) : null;
      const quick = isDep
        ? Array.from(new Set([planMonthly, 500, 1000, 5000].filter((n) => n > 0 && n <= Math.max(remaining, 1000) && n <= free))).slice(0, 3)
        : [];
      // "Rest" fills the goal; when the account can't cover that, the chip offers all that's free
      const fill = Math.min(remaining, free);
      // More than the account has free: say so here, not after tapping
      const overFree = isDep && v > free;
      if (isDep && placeBank && free <= 0) {
        body = (
          <>
            {placeChips}
            <Text style={[s.preview, { color: muted, paddingTop: 4 }]}>
              All of {shortBankName(placeBank.bankName)}’s {inr(placeBank.currentBalance || 0)} is already set aside for goals. Money that comes in can be added from its payment.
            </Text>
            {Primary({ label: 'Done', onPress: closeSheet })}
          </>
        );
      } else {
      // Taking out: no more than the goal keeps in the picked place
      const overThere = !isDep && v > there;
      body = (
        <>
          {placeChips}
          {AmountBox({ value: amountStr, onChange: setAmountStr, autoFocus: true })}
          {isDep && (
            <View style={s.chipRow}>
              {quick.map((n) => Chip({ key: n, label: n === planMonthly ? `${inr(n)} plan` : inr(n), on: v === n, onPress: () => setAmountStr(String(n)) }))}
              {fill > 0 && Chip({ label: fill === remaining ? `Rest ${formatIndianCompactRupees(remaining)}` : `All ${formatIndianCompactRupees(fill)} free`, on: v === fill, onPress: () => setAmountStr(String(fill)) })}
            </View>
          )}
          {overFree && (
            <View style={s.errorRow}>
              <Feather name="alert-circle" size={14} color={red} />
              <Text style={[s.errorText, { color: red }]}>Only {inr(free)} is free in {shortBankName(placeBank!.bankName)}.</Text>
            </View>
          )}
          {overThere && (
            <View style={s.errorRow}>
              <Feather name="alert-circle" size={14} color={red} />
              <Text style={[s.errorText, { color: red }]}>Only {inr(there)} {multi ? `is in ${placeName(moneyPlace)}` : 'is saved'}.</Text>
            </View>
          )}
          {isDep && v > 0 && remaining > 0 && !overFree && (
            <Text style={[s.preview, { color: muted }]}>
              {v >= remaining ? 'This reaches your goal.' : `Takes you to ${Math.min(99, Math.floor(((activeGoal.currentAmount + v) / activeGoal.targetAmount) * 100))}%, ${inr(remaining - v)} left.`}
            </Text>
          )}
          {Label({ children: isDep ? 'Note (optional)' : 'Reason (optional)' })}
          <View style={[s.textBox, { backgroundColor: pageBg, borderColor: field }]}>
            <TextInput value={note} onChangeText={setNote} placeholder={isDep ? 'Like salary or bonus' : 'Like an emergency'} placeholderTextColor={muted} style={[s.textInput, { color: ink }]} />
          </View>
          {ErrorLine()}
          {Primary({
            label: v > 0 ? `${isDep ? (placeBank ? 'Set aside' : 'Add') : 'Take out'} ${inr(v)}` : isDep ? (placeBank ? 'Set aside' : 'Add money') : 'Take money out',
            onPress: confirmMoney,
            disabled: !(v > 0) || overFree || overThere,
            danger: !isDep,
          })}
        </>
      );
      }
    }

    if (sheet === 'entry' && selectedEntry && selectedEntry.sourceTxnId) {
      const e = selectedEntry;
      const out = e.type === 'withdraw';
      const pay = paymentOf(e);
      title = out ? 'Taken out' : 'Added';
      sub = [pay ? getCategory(pay.category).label : null, longDate(e.at)].filter(Boolean).join(' · ');
      body = (
        <>
          <Text style={[s.entryAmount, { color: out ? red : green }, heading]}>
            {out ? '−' : '+'}
            {inr(Number(e.amount))}
          </Text>
          <View style={[s.infoCard, { borderColor: line }]}>
            <Text style={[s.infoKey, { color: muted }]}>Payment</Text>
            <Text style={[s.infoVal, { color: ink }]} numberOfLines={1}>
              {pay?.merchant || pay?.source || e.note || (out ? 'Money out' : 'Money in')}
            </Text>
          </View>
          {pay ? Primary({ label: 'Open payment', onPress: () => openPayment(e) }) : null}
          <Pressable onPress={() => unlinkEntry(e)} style={[s.dangerRow, { borderColor: line }]}>
            <Feather name="minus-circle" size={18} color={red} />
            <Text style={[s.dangerText, { color: red }]}>Remove from goal</Text>
          </Pressable>
        </>
      );
    } else if (sheet === 'entry' && selectedEntry) {
      const e = selectedEntry;
      const out = e.type === 'withdraw';
      title = out ? 'Taken out' : e.type === 'opening' ? 'Starting amount' : 'Added';
      sub = longDate(e.at);
      body = (
        <>
          <Text style={[s.entryAmount, { color: out ? red : green }, heading]}>
            {out ? '−' : '+'}
            {inr(Number(e.amount))}
          </Text>
          <View style={[s.infoCard, { borderColor: line }]}>
            <Text style={[s.infoKey, { color: muted }]}>Note</Text>
            <Text style={[s.infoVal, { color: e.note ? ink : muted }]}>{e.note || 'No note'}</Text>
          </View>
          <Pressable onPress={() => deleteEntry(e)} style={[s.dangerRow, { borderColor: line }]}>
            <Feather name="trash-2" size={18} color={red} />
            <Text style={[s.dangerText, { color: red }]}>Delete entry</Text>
          </Pressable>
        </>
      );
    }

    if (sheet === 'options') {
      title = activeGoal.name;
      // Target, plan and account are changed from To go, Monthly and Kept in on the ticket,
      // so they aren't repeated here.
      const rows: [keyof typeof Feather.glyphMap, string, () => void][] = [
        ['image', 'Change photo', () => { closeSheet(); setImagePickerOpen(true); }],
      ];
      body = (
        <>
          <View style={[s.group, { borderColor: line }]}>
            {rows.map(([icon, label, fn], i) => (
              <Pressable key={label} onPress={fn} style={[s.groupRow, i < rows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}>
                <Feather name={icon} size={18} color={ink} />
                <Text style={[s.groupText, { color: ink }]}>{label}</Text>
                <Feather name="chevron-right" size={16} color={muted} />
              </Pressable>
            ))}
          </View>
          <Pressable onPress={giveUp} style={[s.dangerRow, { borderColor: line }]}>
            <Feather name="trash-2" size={18} color={red} />
            <Text style={[s.dangerText, { color: red }]}>Delete goal</Text>
          </Pressable>
        </>
      );
    }

    if (sheet === 'edit') {
      // Ticket + timeline: the goal as a ticket (name, target; then each month and when it
      // arrives), a ruler of months to swipe, and priority. Swiping sets the months and
      // Each month follows; typing Each month sets it and the ruler follows.
      title = '';
      sub = '';
      const ticketBg = isDark ? '#123A2B' : FOREST;
      const now = new Date();
      const step = parsedEditTarget >= 500000 ? 50000 : 10000;
      const pad = Math.max(0, rulerWidth / 2 - RULER_TICK / 2);
      const rulerMonths = Array.from({ length: editMaxMonths }, (_, i) => i + 1);
      const onRulerScroll = (x: number) => {
        if (!rulerDragging.current) return;
        const m = Math.min(editMaxMonths, Math.max(1, Math.round(x / RULER_TICK) + 1));
        if (editMode !== 'by_date') setEditMode('by_date');
        if (editTypingMonthly) setEditTypingMonthly(false);
        if (m !== editMonths) setEditMonths(m);
      };
      body = (
        <>
          <View style={[s.ticket, { backgroundColor: ticketBg }]}>
            <View style={s.ticketTop}>
              <View style={s.ticketHead}>
                <View style={s.ticketIcon}>
                  <GoalIcon category={activeGoal.category} size={19} tone="forest" />
                </View>
                <TextInput
                  value={editName}
                  onChangeText={setEditName}
                  placeholder="Name"
                  placeholderTextColor="rgba(255,255,255,0.4)"
                  multiline
                  blurOnSubmit
                  style={[s.textInput, s.ticketName]}
                  accessibilityLabel="Goal name"
                />
                <Feather name="edit-2" size={13} color="rgba(255,255,255,0.45)" />
              </View>
              <View style={s.ticketCapRow}>
                <Text style={[s.ticketCap, { marginTop: 0 }]}>TARGET</Text>
                <Feather name="edit-2" size={11} color="#9DB2A7" />
              </View>
              <View style={s.ticketTargetRow}>
                <Text style={[s.ticketRupee, heading]}>₹</Text>
                <TextInput
                  value={editTarget ? Number(editTarget).toLocaleString('en-IN') : ''}
                  onChangeText={(t) => {
                    setEditTarget(t.replace(/[^0-9]/g, ''));
                    if (sheetError) setSheetError('');
                  }}
                  keyboardType="number-pad"
                  style={[s.textInput, s.ticketTarget, heading]}
                  accessibilityLabel="Target"
                />
                <Pressable onPress={() => setEditTarget(String(Math.max(editSaved, 1000, parsedEditTarget - step)))} hitSlop={6} style={s.ticketMinus} accessibilityLabel="Lower target">
                  <Feather name="minus" size={16} color="#FFFFFF" />
                </Pressable>
                <Pressable onPress={() => setEditTarget(String(parsedEditTarget + step))} hitSlop={6} style={s.ticketPlus} accessibilityLabel="Raise target">
                  <Feather name="plus" size={16} color={FOREST} />
                </Pressable>
              </View>
            </View>
            <View style={s.ticketTear}>
              <View style={[s.ticketNotch, { left: -11, backgroundColor: surface }]} />
              <View style={s.ticketDash} />
              <View style={[s.ticketNotch, { right: -11, backgroundColor: surface }]} />
            </View>
            <View style={s.ticketBottom}>
              <Pressable onPress={() => { setEditMode('by_monthly'); setEditTypingMonthly(true); setEditMonthly(String(Math.round(effectiveMonthly))); }} style={{ flex: 1 }} accessibilityLabel={`Each month ${inr(effectiveMonthly)}. Tap to set`}>
                <View style={s.ticketCapRow}>
                  <Text style={[s.ticketCap, { marginTop: 0 }]}>EACH MONTH</Text>
                  <Feather name="edit-2" size={11} color="#9DB2A7" />
                </View>
                {editTypingMonthly ? (
                  <View style={s.ticketTargetRow}>
                    <Text style={[s.ticketSmallRupee, heading]}>₹</Text>
                    <TextInput
                      value={editMonthly}
                      onChangeText={(t) => setEditMonthly(t.replace(/[^0-9.]/g, ''))}
                      keyboardType="decimal-pad"
                      autoFocus
                      style={[s.textInput, s.ticketMonthly, heading]}
                      accessibilityLabel="Each month"
                    />
                  </View>
                ) : (
                  <Text style={[s.ticketMonthly, heading]}>{inr(effectiveMonthly)}</Text>
                )}
              </Pressable>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.ticketCap}>ARRIVES</Text>
                <Text style={[s.ticketArrives, heading]}>{effectiveDateLabel}</Text>
              </View>
            </View>
          </View>

          {editMonthlyTooLow && (
            <View style={s.errorRow}>
              <Feather name="alert-circle" size={14} color={red} />
              <Text style={[s.errorText, { color: red }]}>Each month needs to be at least ₹1.</Text>
            </View>
          )}
          <View style={s.ruler} onLayout={(e) => setRulerWidth(e.nativeEvent.layout.width)}>
            <FlatList
              ref={rulerRef}
              horizontal
              data={rulerMonths}
              extraData={`${effectiveMonths}-${isDark}`}
              keyExtractor={(m) => String(m)}
              getItemLayout={(_, i) => ({ length: RULER_TICK, offset: RULER_TICK * i, index: i })}
              initialNumToRender={60}
              windowSize={7}
              showsHorizontalScrollIndicator={false}
              snapToInterval={RULER_TICK}
              decelerationRate="fast"
              scrollEventThrottle={16}
              contentContainerStyle={{ paddingHorizontal: pad, alignItems: 'flex-start' }}
              onScrollBeginDrag={() => {
                rulerDragging.current = true;
              }}
              onScroll={(e) => onRulerScroll(e.nativeEvent.contentOffset.x)}
              onMomentumScrollEnd={(e) => {
                onRulerScroll(e.nativeEvent.contentOffset.x);
                rulerDragging.current = false;
              }}
              onScrollEndDrag={(e) => {
                onRulerScroll(e.nativeEvent.contentOffset.x);
                // A slow drag has no momentum: let go here; a fling ends in onMomentumScrollEnd
                const v = e.nativeEvent.velocity?.x ?? 0;
                if (Math.abs(v) < 0.05) rulerDragging.current = false;
              }}
              accessibilityLabel={`Months: ${effectiveMonths}. Swipe to change`}
              renderItem={({ item: m }) => {
                const cal = now.getMonth() + m;
                const yearMark = cal % 12 === 0;
                return (
                  <View key={m} style={s.rulerTick}>
                    <View style={[s.rulerLine, { height: yearMark ? 30 : m % 3 === 0 ? 20 : 12, backgroundColor: m <= effectiveMonths ? accent : line }]} />
                    <Text style={[s.rulerYear, { color: muted }]} numberOfLines={1}>{yearMark ? String(now.getFullYear() + cal / 12) : ''}</Text>
                  </View>
                );
              }}
            />
            <View pointerEvents="none" style={[s.rulerNeedle, { backgroundColor: ink }]} />
            <View pointerEvents="none" style={[s.rulerNeedleDot, { backgroundColor: LIME, borderColor: ink }]} />
          </View>

          <View style={s.priRow}>
            {(['high', 'medium', 'low'] as const).map((p) => {
              const on = editPriority === p;
              return (
                <Pressable key={p} onPress={() => setEditPriority(p)} style={[s.priPill, on ? { backgroundColor: accent, borderColor: accent } : { backgroundColor: surface, borderColor: field }]} accessibilityState={{ selected: on }}>
                  <Text style={[s.priText, { color: on ? accentFg : ink }]}>{p[0].toUpperCase() + p.slice(1)}</Text>
                </Pressable>
              );
            })}
          </View>
          {ErrorLine()}
          {Primary({ label: 'Save', onPress: saveEdit, disabled: !editName.trim() || editMonthlyTooLow })}
        </>
      );
    }

    if (sheet === 'bank') {
      title = 'Where is this money kept?';
      sub = 'Pick one or more. Goals never add up to more than an account holds.';
      const items: { id: string; name: string; sub: string; warn?: boolean; bank?: any }[] = [
        { id: NOT_LINKED, name: 'Not linked', sub: 'Track without checking a balance' },
        ...banksThenCash(bankProfiles).map((b) => {
          const sum = getBankAllocationSummary(b, allGoals);
          const mine = heldHere[b.id] || 0;
          return {
            id: b.id,
            name: `${b.bankName}${b.accountNumberSuffix ? ` •• ${b.accountNumberSuffix}` : ''}`,
            sub: mine > 0 ? `${inr(mine)} of this goal · ${formatBankOptionSubtitle(sum)}` : formatBankOptionSubtitle(sum),
            warn: sum.isOverallocated,
            bank: b,
          };
        }),
      ];
      const picked = (id: string) => (id === NOT_LINKED ? draftPlaces.length === 0 || draftPlaces.includes(NOT_LINKED) : draftPlaces.includes(id));
      const changed = normalizePlaces(draftPlaces).join('|') !== places.join('|');
      body = (
        <>
          <View style={[s.group, { borderColor: line }]}>
            {items.map((it, i) => {
              const on = picked(it.id);
              return (
                <Pressable
                  key={it.id}
                  onPress={() => togglePlace(it.id)}
                  style={[s.groupRow, i < items.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  {it.bank ? (
                    <BankIcon code={getBankCode(it.bank.bankName)} name={it.bank.bankName} size={36} />
                  ) : (
                    <View style={[s.noBank, { width: 36, height: 36, borderRadius: 18, backgroundColor: pageBg }]}>
                      <Feather name="slash" size={16} color={muted} />
                    </View>
                  )}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[s.groupText, { color: ink, flex: 0 }]} numberOfLines={1}>{it.name}</Text>
                    <Text style={[s.groupSub, { color: it.warn ? red : muted }]} numberOfLines={1}>{it.sub}</Text>
                  </View>
                  <View style={[s.tick, { borderColor: on ? accent : field, backgroundColor: on ? accent : 'transparent' }]}>
                    {on && <Feather name="check" size={14} color={accentFg} />}
                  </View>
                </Pressable>
              );
            })}
          </View>
          {ErrorLine()}
          {Primary({ label: 'Save', onPress: savePlaces, disabled: !changed || busy })}
        </>
      );
    }

    if (sheet === 'deploy') {
      // Flow card: what leaves this goal, what the new goal starts with (canvas: Move A)
      const saved = Number(activeGoal.currentAmount) || 0;
      const moving = Math.max(0, parseFloat(deployAmount) || 0);
      const left = Math.max(0, saved - moving);
      const cat = GOAL_CATEGORIES.find((c: any) => c.id === deployCategory) || GOAL_CATEGORIES[0];
      const autoTarget = Math.max(moving, cat.defaultAmount);
      title = 'Move to a new goal';
      sub = '';
      body = (
        <>
          <View style={[s.flowCard, { borderColor: line }]}>
            <View style={s.flowRow}>
              <View style={[s.flowIcon, { backgroundColor: FOREST }]}>
                <GoalIcon category={activeGoal.category} size={19} tone="forest" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.flowName, { color: ink }]} numberOfLines={1}>{activeGoal.name}</Text>
                <Text style={[s.flowSub, { color: muted }]}>{inr(left)} left</Text>
              </View>
              <Text style={[s.flowAmt, { color: moving > 0 ? red : muted }]}>−{inr(moving)}</Text>
            </View>
            <View style={[s.flowDivider, { backgroundColor: line }]}>
              <View style={[s.flowArrow, { borderColor: line, backgroundColor: surface }]}>
                <Feather name="arrow-down" size={13} color={ink} />
              </View>
            </View>
            <View style={[s.flowRow, { backgroundColor: isDark ? 'rgba(184,243,107,0.06)' : '#F7FBF5' }]}>
              <View style={[s.flowIcon, { backgroundColor: LIME }]}>
                <GoalIcon category={deployCategory} size={19} tone="lime" />
              </View>
              <TextInput
                value={deployName}
                onChangeText={(t) => {
                  setDeployName(t);
                  if (sheetError) setSheetError('');
                }}
                placeholder="Name it, like Europe trip"
                placeholderTextColor={muted}
                style={[s.textInput, s.flowName, { flex: 1, color: ink }]}
                accessibilityLabel="New goal name"
              />
              <Text style={[s.flowAmt, { color: moving > 0 ? green : muted }]}>+{inr(moving)}</Text>
            </View>
          </View>

          <View style={s.moveAmountRow}>
            <Text style={[s.moveRupee, { color: muted }, heading]}>₹</Text>
            <TextInput
              value={deployAmount}
              onChangeText={(t) => {
                setDeployAmount(t.replace(/[^0-9.]/g, ''));
                if (sheetError) setSheetError('');
              }}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={muted}
              autoFocus
              style={[s.moveAmount, { color: ink }, heading]}
              accessibilityLabel="Amount to move"
            />
          </View>
          <View style={s.pctRow}>
            {[25, 50, 75, 100].map((p) => {
              const v = Math.round((saved * p) / 100);
              const on = moving > 0 && moving === v;
              return (
                <Pressable
                  key={p}
                  onPress={() => {
                    setDeployAmount(String(v));
                    setSheetError('');
                  }}
                  style={[s.pctChip, on ? { backgroundColor: accent, borderColor: accent } : { backgroundColor: surface, borderColor: field }]}
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[s.pctText, { color: on ? accentFg : ink }]}>{p === 100 ? 'All' : `${p}%`}</Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.typeStrip} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }} keyboardShouldPersistTaps="handled">
            {GOAL_CATEGORIES.filter((c: any) => c.id !== 'wealth_stash').map((c: any) => {
              const on = deployCategory === c.id;
              return (
                <Pressable key={c.id} onPress={() => setDeployCategory(c.id)} style={s.typeItem} accessibilityRole="button" accessibilityLabel={c.name} accessibilityState={{ selected: on }}>
                  <View style={[s.typeIcon, { backgroundColor: on ? FOREST : pageBg }, on && { borderWidth: 2, borderColor: LIME }]}>
                    <GoalIcon category={c.id} size={21} tone={on ? 'forest' : 'plain'} />
                  </View>
                  <Text style={[s.typeLabel, { color: ink }, on && { fontWeight: '700' }]} numberOfLines={1}>{GOAL_SHORT[c.id] || c.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={[s.targetRow, { backgroundColor: pageBg }]}>
            <Text style={[s.targetLabel, { color: muted }]}>Target</Text>
            <Text style={[s.targetRupee, { color: deployTarget ? ink : muted }]}>₹</Text>
            <TextInput
              value={deployTarget}
              onChangeText={(t) => setDeployTarget(t.replace(/[^0-9.]/g, ''))}
              keyboardType="decimal-pad"
              placeholder={autoTarget.toLocaleString('en-IN')}
              placeholderTextColor={muted}
              style={[s.textInput, s.targetInput, { color: ink }]}
              accessibilityLabel="Target"
            />
          </View>
          {ErrorLine()}
          {Primary({ label: moving > 0 ? `Move ${inr(moving)}` : 'Move', onPress: deploy, disabled: !(moving > 0) || !deployName.trim() })}
        </>
      );
    }

    return (
      <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} style={[StyleSheet.absoluteFill, s.backdrop]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeSheet} accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior="padding" style={{ width: '100%' }}>
          <Animated.View entering={SlideInDown.duration(260)} style={[s.sheet, { backgroundColor: surface, maxHeight: windowHeight * 0.9, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#D5DED9' }]} />
            {!!title && <Text style={[s.sheetTitle, { color: ink }, heading]}>{title}</Text>}
            {!!sub && <Text style={[s.sheetSub, { color: muted }]}>{sub}</Text>}
            <ScrollView key={String(sheet)} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 6 }}>
              {body}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </Animated.View>
    );
  };

  /* ---------------- Main ---------------- */

  return (
    <>
      <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => (celebrate ? setCelebrate(null) : sheet ? closeSheet() : onClose())}>
        <View style={s.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close goal" />
          <View style={[s.container, { backgroundColor: pageBg, height: windowHeight * 0.94 }]}>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
              {/* Top bar: close, status, options */}
              <View style={s.topBar}>
                <View style={[s.topGrabber, { backgroundColor: line }]} />
                <Pressable onPress={onClose} style={[s.roundBtn, { borderColor: line, backgroundColor: surface }]} accessibilityLabel="Close goal">
                  <Feather name="chevron-down" size={18} color={ink} />
                </Pressable>
                <View style={[s.statusChip, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EAF2EC' }]}>
                  <View style={[s.statusDot, { backgroundColor: statusTone }]} />
                  <Text style={[s.statusText, { color: statusTone }]}>{done ? 'Reached' : status.label}</Text>
                </View>
                <Pressable onPress={() => openSheet('options')} style={[s.roundBtn, { borderColor: line, backgroundColor: surface }]} accessibilityLabel="Goal options">
                  <Feather name="more-horizontal" size={18} color={ink} />
                </Pressable>
              </View>

              <View style={{ paddingHorizontal: 16 }}>
                {/* Boarding pass */}
                <Animated.View entering={FadeIn.duration(350)} style={[s.pass, { backgroundColor: surface }]}>
                  <Pressable onLongPress={() => setImagePickerOpen(true)} style={s.hero} onLayout={(e) => setHeroWidth(e.nativeEvent.layout.width)} accessibilityLabel="Goal cover. Long press to change it.">
                    <Image
                      source={{ uri: coverUri }}
                      blurRadius={Platform.OS === 'web' ? undefined : 2}
                      style={[s.heroImg, (Platform.OS === 'web' ? { filter: 'blur(2px) grayscale(100%) brightness(0.7)' } : {}) as any]}
                      resizeMode="cover"
                    />
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(30,38,34,0.35)' }]} />
                    {heroWidth > 0 && pct > 0 && (
                      <View style={[s.reveal, { width: `${pct}%` }]}>
                        <Image source={{ uri: coverUri }} style={{ width: heroWidth, height: '100%' }} resizeMode="cover" />
                      </View>
                    )}
                    <LinearGradient colors={['rgba(11,61,44,0)', 'rgba(11,61,44,0.92)']} locations={[0.35, 1]} style={StyleSheet.absoluteFill} />
                    <Text style={[s.heroName, heading]} numberOfLines={1}>{activeGoal.name}</Text>
                  </Pressable>

                  <View style={s.passBody}>
                    <View style={s.passRow}>
                      <View style={{ flexShrink: 1 }}>
                        <Text style={[s.key, { color: muted }]}>SAVED</Text>
                        <Text style={[s.passBig, { color: ink }, heading]} numberOfLines={1} adjustsFontSizeToFit>{inr(activeGoal.currentAmount)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[s.key, { color: muted }]}>{done ? 'REACHED' : isStash ? 'MILESTONE' : 'ARRIVES'}</Text>
                        <Text style={[s.passBig, { color: ink }, heading]}>{isStash ? `#${activeGoal.milestoneStep || 1}` : arrivalShort}</Text>
                      </View>
                    </View>
                    <MetroLine
                      pct={pct}
                      savedLabel={formatIndianCompactRupees(activeGoal.currentAmount)}
                      stops={milestoneStops(activeGoal, planMonthly, new Date(), ticketPacing.actualMonthlyPace, planMonthsTo).map((st) => ({
                        label: st.pct === 100 ? formatIndianCompactRupees(activeGoal.targetAmount) : `${st.pct}%`,
                        date: stopDateLabel(st),
                        reached: st.reached,
                        late: actualDateLabel(st),
                      }))}
                      line={isDark ? 'rgba(255,255,255,0.14)' : '#E1E9E4'}
                      fill={accent}
                      stationOn={accent}
                      stationOnText={ink}
                      stationOff={surface}
                      stationOffText={isDark ? muted : '#9DB2A7'}
                      train={LIME}
                      trainIcon={FOREST}
                      muted={isDark ? muted : '#9DB2A7'}
                      good={green}
                      bad={red}
                    />
                  </View>

                  <Perforation notch={pageBg} line={line} />

                  <View style={s.stubRow}>
                    <Pressable onPress={openEdit} style={s.stubCell} accessibilityRole="button" accessibilityLabel="Change target">
                      <View style={s.keyRow}>
                        <Text style={[s.key, { color: muted }]}>TO GO</Text>
                        <Feather name="edit-2" size={10} color={muted} />
                      </View>
                      <Text style={[s.stubVal, { color: ink }]} numberOfLines={1}>{done ? '₹0' : inr(remaining)}</Text>
                    </Pressable>
                    <Pressable onPress={openEdit} disabled={done} style={s.stubCell} accessibilityRole="button" accessibilityLabel="Change plan">
                      <View style={s.keyRow}>
                        <Text style={[s.key, { color: muted }]}>MONTHLY</Text>
                        {!done && <Feather name="edit-2" size={10} color={muted} />}
                      </View>
                      <Text style={[s.stubVal, { color: ink }]} numberOfLines={1}>{done ? '—' : inr(planMonthly)}</Text>
                    </Pressable>
                    <Pressable onPress={openPlaces} style={s.stubCell} accessibilityRole="button" accessibilityLabel={linkedBank ? 'Change account' : 'Link an account'}>
                      <View style={s.keyRow}>
                        <Text style={[s.key, { color: muted }]}>KEPT IN</Text>
                        {!!linkedBank && <Feather name="edit-2" size={10} color={muted} />}
                      </View>
                      {places.length > 1 ? (
                        // Several places: their icons side by side
                        <View style={s.keptRow} accessibilityLabel={places.map((p) => placeName(p)).join(', ')}>
                          {places.slice(0, 4).map((p) => {
                            const b = bankOf(p);
                            return b ? (
                              <BankIcon key={p} code={getBankCode(b.bankName)} name={b.bankName} size={22} />
                            ) : (
                              <View key={p} style={[s.noBank, { width: 22, height: 22, borderRadius: 11, backgroundColor: pageBg }]}>
                                <Feather name="slash" size={11} color={muted} />
                              </View>
                            );
                          })}
                          {places.length > 4 && <Text style={[s.stubVal, { color: muted, marginTop: 0 }]}>+{places.length - 4}</Text>}
                        </View>
                      ) : linkedBank && hasBankLogo(getBankCode(linkedBank.bankName), linkedBank.bankName) ? (
                        // The logo says which bank; the name would repeat it
                        <View style={s.keptRow} accessibilityLabel={`${linkedBank.bankName}${linkedBank.accountNumberSuffix ? ` ending ${linkedBank.accountNumberSuffix}` : ''}`}>
                          <BankIcon code={getBankCode(linkedBank.bankName)} name={linkedBank.bankName} size={22} />
                          {!!linkedBank.accountNumberSuffix && <Text style={[s.stubVal, { color: ink, marginTop: 0 }]} numberOfLines={1}>••{linkedBank.accountNumberSuffix}</Text>}
                        </View>
                      ) : (
                        <Text style={[s.stubVal, { color: ink }]} numberOfLines={1}>
                          {linkedBank ? `${shortBankName(linkedBank.bankName)}${linkedBank.accountNumberSuffix ? ` ••${linkedBank.accountNumberSuffix}` : ''}` : 'Any account'}
                        </Text>
                      )}
                      {!linkedBank && <Text style={[s.stubLink, { color: green }]}>Link</Text>}
                    </Pressable>
                  </View>
                </Animated.View>

                {/* Is the money really there? Only shown when it isn't (or can't be checked) */}
                {(!linkedBank || bankSummary?.isOverallocated) && (
                <Pressable
                  onPress={openPlaces}
                  style={({ pressed }) => [s.check, { backgroundColor: surface, borderColor: line }, pressed && { opacity: 0.8 }]}
                  accessibilityRole="button"
                >
                  {summaryBank ? (
                    <BankIcon code={getBankCode(summaryBank.bankName)} name={summaryBank.bankName} size={32} />
                  ) : (
                    <View style={[s.noBank, { backgroundColor: pageBg }]}>
                      <Feather name="link" size={15} color={muted} />
                    </View>
                  )}
                  <Text style={[s.checkText, { color: bankSummary?.isOverallocated ? red : ink }]} numberOfLines={2}>
                    {bankSummary?.isOverallocated
                      ? `Goals need ${formatIndianCompactRupees(bankSummary.deficitAmount)} more than ${summaryBank?.bankName || 'this account'} holds`
                      : linkedBank
                        ? <><Text style={{ fontWeight: '700' }}>{inr(linkedBank.currentBalance || 0)}</Text> in {shortBankName(linkedBank.bankName)} covers it</>
                        : 'Link an account to check the money is there'}
                  </Text>
                  {linkedBank && !bankSummary?.isOverallocated ? (
                    <View style={s.checkRight}>
                      <Feather name="check-circle" size={16} color={green} />
                      {!!checkedAgo && <Text style={[s.checkAgo, { color: muted }]}>{checkedAgo}</Text>}
                    </View>
                  ) : (
                    <Text style={[s.link, { color: bankSummary?.isOverallocated ? red : green }]}>{linkedBank ? 'Fix' : 'Link'}</Text>
                  )}
                </Pressable>
                )}

                {/* Stash milestone reached */}
                {isStash && done && (
                  <View style={[s.card, { backgroundColor: softGreen, borderColor: 'transparent', marginTop: 12 }]}>
                    <Text style={[s.cardTitle, { color: ink }]}>Milestone {activeGoal.milestoneStep || 1} reached</Text>
                    <Text style={[s.cardText, { color: muted }]}>Raise the bar, or move some of it into a specific goal.</Text>
                    <View style={[s.chipRow, { marginTop: 12 }]}>
                      {Chip({ label: "Next milestone +₹1L", on: true, onPress: levelUp })}
                      {Chip({ label: "Move money", onPress: () => openSheet('deploy') })}
                    </View>
                  </View>
                )}

                {/* History */}
                <Text style={[s.section, { color: ink }]}>History</Text>
                {entries.length === 0 ? (
                  <View style={[s.empty, { borderColor: field }]}>
                    <Text style={[s.cardText, { color: muted, textAlign: 'center' }]}>Nothing added yet. Your first amount shows up here.</Text>
                  </View>
                ) : (
                  <View style={{ paddingLeft: 4 }}>
                    {entries.map((e, i) => {
                      const out = e.type === 'withdraw';
                      const opening = e.type === 'opening';
                      const lastRow = i === entries.length - 1;
                      const pay = paymentOf(e);
                      return (
                        <Pressable
                          key={e.id || i}
                          onPress={() => {
                            setSelectedEntry(e);
                            openSheet('entry');
                          }}
                          style={s.histRow}
                        >
                          <View style={[s.histRail, anyLinked && { width: 28 }]}>
                            {pay ? (
                              <CategoryIcon category={pay.category} size={28} />
                            ) : (
                              <View style={[s.histDot, anyLinked && { marginTop: 4 }, { backgroundColor: out ? red : opening ? surface : accent, borderColor: out ? red : accent }]} />
                            )}
                            {!lastRow && <View style={[s.histLine, { backgroundColor: field }]} />}
                          </View>
                          <View style={[s.histBody, !lastRow && { paddingBottom: 14 }]}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={[s.histTitle, { color: ink }]} numberOfLines={1}>
                                {pay ? pay.merchant || pay.source || e.note : e.note || (out ? 'Taken out' : opening ? 'Starting amount' : 'Added')}
                              </Text>
                              <Text style={[s.histDate, { color: muted }]}>
                                {pay ? `${getCategory(pay.category).label} · ${shortDate(e.at)}` : shortDate(e.at)}
                              </Text>
                            </View>
                            <Text style={[s.histAmt, { color: out ? red : green }]}>
                              {out ? '−' : '+'}
                              {inr(Number(e.amount))}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            </ScrollView>

            {/* Footer */}
            <View style={[s.footer, { borderTopColor: line, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
              {isStash && activeGoal.currentAmount > 0 ? (
                <Pressable onPress={() => openSheet('deploy')} style={[s.roundAction, { borderColor: field, backgroundColor: surface }]} accessibilityLabel="Move money to a new goal">
                  <Feather name="share" size={18} color={ink} />
                </Pressable>
              ) : null}
              <Pressable onPress={() => openAdd()} style={({ pressed }) => [s.addBtn, { backgroundColor: accent }, pressed && { transform: [{ scale: 0.98 }] }]} accessibilityRole="button">
                <Feather name="plus" size={18} color={accentFg} />
                <Text style={[s.addText, { color: accentFg }]}>{linkedBank ? 'Set aside' : 'Add money'}</Text>
              </Pressable>
              <Pressable
                onPress={openWithdraw}
                disabled={activeGoal.currentAmount <= 0}
                style={[s.roundAction, { borderColor: field, backgroundColor: surface, opacity: activeGoal.currentAmount > 0 ? 1 : 0.4 }]}
                accessibilityLabel="Take money out"
              >
                <Feather name="minus" size={18} color={ink} />
              </Pressable>
            </View>
          </View>

          {renderSheet()}

          {/* Milestone celebration */}
          {celebrate && (
            <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={[StyleSheet.absoluteFill, s.celebrateWrap]}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setCelebrate(null)} accessibilityLabel="Close" />
              <Animated.View entering={ZoomIn.springify().damping(12)} style={[s.celebrateCard, { backgroundColor: surface }]}>
                <View style={[s.celebrateIcon, { backgroundColor: FOREST }]}>
                  <Feather name="award" size={34} color={LIME} />
                </View>
                <Text style={[s.celebrateTitle, { color: ink }, heading]}>{celebrate.title}</Text>
                <Text style={[s.celebrateText, { color: muted }]}>{celebrate.text}</Text>
                <Pressable onPress={() => setCelebrate(null)} style={[s.primary, { backgroundColor: accent, alignSelf: 'stretch', marginTop: 18 }]}>
                  <Text style={[s.primaryText, { color: accentFg }]}>Nice</Text>
                </Pressable>
              </Animated.View>
            </Animated.View>
          )}
        </View>
      </Modal>

      <GoalImagePickerModal
        goal={activeGoal}
        visible={imagePickerOpen}
        onClose={() => setImagePickerOpen(false)}
        onSelectPreset={(_id: string, key: string) => saveCover({ coverPresetKey: key, coverImageUri: undefined })}
        onCustomImagePicked={(_id: string, uri: string) => saveCover({ coverImageUri: uri, coverPresetKey: undefined })}
        onResetToAuto={() => saveCover({ coverImageUri: undefined, coverPresetKey: undefined })}
      />
    </>
  );
};

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  container: { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', width: '100%', maxWidth: 640, alignSelf: 'center' },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 22, paddingBottom: 14 },
  topGrabber: { position: 'absolute', top: 8, left: '50%', marginLeft: -20, width: 40, height: 5, borderRadius: 3 },
  roundBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 12, borderRadius: 14 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 12, fontWeight: '700' },

  pass: { borderRadius: 26, shadowColor: '#0B1F17', shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  hero: { height: 132, width: '100%', overflow: 'hidden', borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: '#124B37' },
  heroImg: { width: '100%', height: '100%' },
  reveal: { position: 'absolute', top: 0, left: 0, bottom: 0, overflow: 'hidden' },
  heroName: { position: 'absolute', left: 18, right: 18, bottom: 12, color: '#FFFFFF', fontSize: 24, letterSpacing: -0.5 },
  passBody: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12 },
  passRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 },
  key: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6 },
  passBig: { fontSize: 26, letterSpacing: -0.6, marginTop: 1, fontVariant: ['tabular-nums'] },
  stubRow: { flexDirection: 'row', paddingHorizontal: 18, paddingTop: 6, paddingBottom: 16, gap: 8 },
  stubCell: { flex: 1, minWidth: 0 },
  keptRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  stubVal: { fontSize: 15, fontWeight: '700', marginTop: 3, fontVariant: ['tabular-nums'] },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stubLink: { fontSize: 12, fontWeight: '700', marginTop: 2 },

  check: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 12, marginTop: 12 },
  checkText: { flex: 1, fontSize: 13, lineHeight: 18 },
  checkRight: { alignItems: 'flex-end', gap: 2 },
  checkAgo: { fontSize: 11 },
  noBank: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  link: { fontSize: 13, fontWeight: '700' },

  card: { borderWidth: 1, borderRadius: 24, padding: 16 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  cardText: { fontSize: 14, lineHeight: 20, marginTop: 4 },

  section: { fontSize: 15, fontWeight: '700', paddingHorizontal: 4, paddingTop: 22, paddingBottom: 10 },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, padding: 18 },
  histRow: { flexDirection: 'row', gap: 12 },
  histRail: { width: 14, alignItems: 'center', paddingTop: 4 },
  histDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  histLine: { flex: 1, width: 2, marginTop: 2 },
  histBody: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  histTitle: { fontSize: 15, fontWeight: '600' },
  histDate: { fontSize: 12, marginTop: 2 },
  histAmt: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },

  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  addBtn: { flex: 1, height: 56, borderRadius: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addText: { fontSize: 16, fontWeight: '700' },
  roundAction: { width: 56, height: 56, borderRadius: 28, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },

  backdrop: { backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 22, letterSpacing: -0.4 },
  sheetSub: { fontSize: 14, lineHeight: 20, marginTop: 4 },

  label: { fontSize: 13, fontWeight: '700', paddingHorizontal: 4, paddingTop: 16, paddingBottom: 8 },
  amountBox: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 64, borderRadius: 18, borderWidth: 1, paddingHorizontal: 16, marginTop: 10 },
  rupee: { fontSize: 22 },
  amountInput: { flex: 1, fontSize: 30, letterSpacing: -0.6, paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontSize: 13, fontWeight: '600' },
  preview: { fontSize: 13, marginTop: 10, paddingHorizontal: 4 },
  // No overflow clipping: on Android a clipped, rounded view can come up blank when the sheet's
  // content is swapped in (from Goal options). The notches are the sheet's colour, so need none.
  ticket: { borderRadius: 26, marginTop: 8 },
  ticketTop: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16 },
  ticketHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ticketIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(184,243,107,0.14)', alignItems: 'center', justifyContent: 'center' },
  ticketName: { flex: 1, color: '#FFFFFF', fontSize: 15, fontWeight: '700', lineHeight: 20 },
  ticketCapRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 16 },
  ticketCap: { color: '#9DB2A7', fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginTop: 16 },
  ticketTargetRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  ticketRupee: { color: 'rgba(255,255,255,0.6)', fontSize: 28, marginRight: 4 },
  ticketTarget: { flex: 1, color: '#FFFFFF', fontSize: 38, letterSpacing: -1 },
  ticketMinus: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  ticketPlus: { width: 36, height: 36, borderRadius: 18, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  ticketTear: { height: 22, justifyContent: 'center', marginHorizontal: 0 },
  ticketDash: { marginHorizontal: 18, borderTopWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.18)' },
  ticketNotch: { position: 'absolute', top: 0, width: 22, height: 22, borderRadius: 11 },
  ticketBottom: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingBottom: 18 },
  ticketSmallRupee: { color: LIME, fontSize: 20, marginRight: 2 },
  ticketMonthly: { color: LIME, fontSize: 26, fontVariant: ['tabular-nums'], minWidth: 60, paddingVertical: 0 },
  ticketArrives: { color: '#FFFFFF', fontSize: 22, marginTop: 2 },
  ruler: { height: 70, marginHorizontal: -20, marginTop: 18, justifyContent: 'flex-start' },
  rulerTick: { width: RULER_TICK, alignItems: 'center', paddingTop: 8 },
  rulerLine: { width: 2, borderRadius: 1 },
  rulerYear: { fontSize: 11, fontWeight: '700', marginTop: 6, width: 40, textAlign: 'center' },
  rulerNeedle: { position: 'absolute', left: '50%', top: 4, height: 40, width: 2, marginLeft: -1 },
  rulerNeedleDot: { position: 'absolute', left: '50%', top: 0, width: 10, height: 10, marginLeft: -5, borderRadius: 5, borderWidth: 2 },
  priRow: { flexDirection: 'row', gap: 8, marginTop: 6, marginBottom: 16 },
  priPill: { flex: 1, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  priText: { fontSize: 14, fontWeight: '700' },
  flowCard: { borderWidth: 1, borderRadius: 22, overflow: 'hidden', marginTop: 4 },
  flowRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  flowIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  flowName: { fontSize: 15, fontWeight: '700' },
  flowSub: { fontSize: 13, marginTop: 1 },
  flowAmt: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  flowDivider: { height: 1 },
  flowArrow: { position: 'absolute', left: 26, top: -12, width: 24, height: 24, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  moveAmountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  moveRupee: { fontSize: 30, marginRight: 4 },
  moveAmount: { fontSize: 42, letterSpacing: -1, paddingVertical: 0, minWidth: 40, textAlign: 'center', ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  pctRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 10 },
  pctChip: { height: 36, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pctText: { fontSize: 14, fontWeight: '700' },
  typeStrip: { marginHorizontal: -20, marginTop: 20, flexGrow: 0 },
  typeItem: { width: 64, alignItems: 'center', gap: 6 },
  typeIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  typeLabel: { fontSize: 12, fontWeight: '600' },
  targetRow: { flexDirection: 'row', alignItems: 'center', height: 52, borderRadius: 16, paddingHorizontal: 16, marginTop: 18, marginBottom: 14 },
  targetLabel: { flex: 1, fontSize: 15 },
  targetRupee: { fontSize: 15, fontWeight: '700', marginRight: 2 },
  targetInput: { fontSize: 15, fontWeight: '700', minWidth: 60, textAlign: 'right' },
  textBox: { height: 50, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, justifyContent: 'center' },
  textInput: { fontSize: 15, paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  primary: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  primaryText: { fontSize: 16, fontWeight: '700' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  errorText: { flex: 1, fontSize: 13, fontWeight: '600' },

  entryAmount: { fontSize: 40, letterSpacing: -1, marginTop: 12 },
  infoCard: { borderWidth: 1, borderRadius: 18, padding: 14, marginTop: 14 },
  infoKey: { fontSize: 12 },
  infoVal: { fontSize: 15, marginTop: 2 },
  dangerRow: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 56, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, marginTop: 12 },
  dangerText: { fontSize: 15, fontWeight: '600' },

  group: { borderWidth: 1, borderRadius: 20, overflow: 'hidden', marginTop: 12 },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 56 },
  groupText: { flex: 1, fontSize: 15, fontWeight: '600' },
  groupSub: { fontSize: 12, marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  tick: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },

  segment: { flexDirection: 'row', borderRadius: 14, padding: 4 },
  segBtn: { flex: 1, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 13, fontWeight: '600' },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: 16, padding: 6, marginTop: 10 },
  stepBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 15, fontWeight: '700' },
  result: { borderRadius: 18, padding: 16, marginTop: 14 },
  resultBig: { fontSize: 24, letterSpacing: -0.4 },
  resultText: { fontSize: 13, lineHeight: 19, marginTop: 4 },

  celebrateWrap: { backgroundColor: 'rgba(7, 17, 13, 0.6)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  celebrateCard: { width: '100%', maxWidth: 360, borderRadius: 28, padding: 24, alignItems: 'center' },
  celebrateIcon: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  celebrateTitle: { fontSize: 26, letterSpacing: -0.5, marginTop: 18, textAlign: 'center' },
  celebrateText: { fontSize: 15, lineHeight: 22, marginTop: 6, textAlign: 'center' },
});
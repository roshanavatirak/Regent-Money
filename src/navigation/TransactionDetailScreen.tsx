// src/navigation/TransactionDetailScreen.tsx
//
// One transaction at a glance: who, how much, when, which account.
// Edit the amount, category, who it was with, or the note in place. Fits on one screen, no scrolling.

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  Platform,
  BackHandler,
  Modal,
  ScrollView,
  Keyboard,
} from 'react-native';
import { ToggleSquash } from '../components/ToggleSquash';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  FadeIn,
  FadeInDown,
  ZoomIn,
} from 'react-native-reanimated';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as Font from 'expo-font';
import { format } from 'date-fns';
import { useTheme, showGlobalConfirm, useBankStore, useTransactionStore, useIncomeStore, usePeerStore, useAuthStore, useGoalsStore } from '../store';
import { goalService } from '../services/goalService';
import { currentLink, sameGoalLink, type PaymentGoalLink } from '../features/goals/goalLink';
import { authService } from '../services/authService';
import { syncService } from '../services/syncService';
import { outbox, isOutboxEnabled } from '../db/outbox';
import { SourceLogo } from '../components/SourceLogo';
import { transactionSource } from '../utils/transactionSource';
import { getBackendUrl } from '../config/api';
import { SuccessCheck } from '../components/SuccessCheck';
import { TagPaymentModal } from '../components/TagPaymentModal';
import { DateTimePickerSheet } from '../components/DateTimePickerSheet';
import { CategoryIcon } from '../components/CategoryIcon';
import { MerchantLogo } from '../components/MerchantLogo';
import { BankIcon } from '../components/BankIcon';
import { getCashProfile } from '../services/cashService';
import { getCategory } from '../constants/categories';
import { tagLearningService } from '../services/tagLearningService';
import { SplitBillSheet } from '../features/split/SplitBillSheet';
import { ForgotSplitSheet, type ForgotBill } from '../features/split/ForgotSplitSheet';
import { billCandidates } from '../features/split/forgotSplit';
import { splitOwedIndex } from '../features/split/splitModel';
import { computeContactSummary } from '../services/peerLedgerSelectors';
import { myShareRupees } from '../features/split/splitModel';
import {
  deleteTransfer,
  markPickedAccount,
  otherAccountId,
  pairWithCash,
  previewOtherSide,
  transferChoice,
} from '../features/transfers/linkSelfTransfer';
import { DeleteTransferSheet, OtherSideRow, TransferRoute } from '../features/transfers/TransferParts';
import { accountLabel, shortBankName } from '../features/transfers/selfTransfer';
import { AddBankModal } from './AddBankModal';
import { PersonPickerSheet, Avatar } from '../components/PersonPickerSheet';
import { LinkSimilarSheet, type SimilarItem } from '../components/LinkSimilarSheet';
import {
  useCounterpartyIndex,
  getCounterpartyIndex,
  linkRowToCounterparty,
  linkRowsToCounterparty,
  unlinkRowCounterparty,
  createCounterparty,
  allLedgerRows,
} from '../services/counterpartyService';
import { resolveCounterparty, findSimilarRows, countRecognisedRows, normalizeName } from '../services/counterpartyResolver';
import { getBankCode } from '../constants/bankBrand';
import { isNeedsReview, reviewHint, answerWords, MONEY_IN_CATEGORIES } from '../features/needsReview/needsReviewModel';
import { answerReviews } from '../features/needsReview/answerReview';

const BACKEND_URL = getBackendUrl();
const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

export interface TransactionItem {
  id: string;
  amount: number;
  category?: string;
  merchant?: string;
  timestamp?: number;
  type: 'credit' | 'debit';
  bankProfileId?: string;
}

export interface TransactionDetailScreenProps {
  transaction?: TransactionItem;
  bankName?: string;
  accountNumberSuffix?: string;
  onBack?: () => void;
  onSuccess?: (action: 'updated' | 'deleted', data?: any) => void;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** "UTTARAYAN PURE VEG R" → "Uttarayan Pure Veg R"; leaves mixed-case names alone. */
const niceName = (s?: string) => {
  const t = (s || '').trim();
  if (!t) return '';
  if (t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
};

const firstWord = (s: string) => s.split(/\s+/)[0] || s;

const formatWhen = (ts?: number) => {
  if (!ts) return null;
  const d = new Date(ts);
  const dateOnly = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  if (dateOnly) return format(d, sameYear ? 'd MMM' : 'd MMM yyyy');
  return format(d, sameYear ? 'd MMM, HH:mm' : 'd MMM yyyy, HH:mm');
};


const sanitizeAmount = (text: string) => {
  let t = text.replace(/[^0-9.]/g, '');
  const dot = t.indexOf('.');
  if (dot !== -1) {
    t = t.slice(0, dot + 1) + t.slice(dot + 1).replace(/\./g, '');
    const [i, d] = t.split('.');
    t = `${i.slice(0, 10)}.${d.slice(0, 2)}`;
  } else {
    t = t.slice(0, 10);
  }
  return t.replace(/^0+(?=\d)/, '');
};

const formatAmount = (raw: string) => {
  if (!raw) return '0';
  const [i, d] = raw.split('.');
  const grouped = Number(i || 0).toLocaleString('en-IN');
  return d !== undefined ? `${grouped}.${d}` : grouped;
};

const inr = (n: number) =>
  `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export const TransactionDetailScreen: React.FC<TransactionDetailScreenProps> = (props) => {
  const insets = useSafeAreaInsets();
  let navigation: any = null;
  let route: any = null;
  try {
    navigation = useNavigation<any>();
  } catch {}
  try {
    route = useRoute<any>();
  } catch {}
  const { colors, isDark } = useTheme();

  const transaction: TransactionItem = props.transaction || route?.params?.transaction;
  const bankProfiles = useBankStore((s) => s.bankProfiles);
  const hasCashWallet = !!getCashProfile(bankProfiles);

  const matchedBank = useMemo(() => {
    if (transaction?.bankProfileId) return bankProfiles.find((b) => b.id === transaction.bankProfileId);
    const name = (props.bankName || route?.params?.bankName || '').toLowerCase();
    return name ? bankProfiles.find((b) => b.bankName.toLowerCase() === name) : null;
  }, [bankProfiles, transaction?.bankProfileId, props.bankName, route?.params?.bankName]);

  const initialBankProfileId = transaction?.bankProfileId || matchedBank?.id || null;
  const [selectedBankProfileId, setSelectedBankProfileId] = useState<string | null>(initialBankProfileId);
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [addBankModalOpen, setAddBankModalOpen] = useState(false);

  const selectedBank = useMemo(() => {
    if (selectedBankProfileId) {
      return bankProfiles.find((b) => b.id === selectedBankProfileId) || null;
    }
    return null;
  }, [bankProfiles, selectedBankProfileId]);

  const bankName: string | undefined =
    selectedBank?.bankName ||
    (selectedBankProfileId === null ? undefined : (props.bankName || route?.params?.bankName || matchedBank?.bankName));
  const accountSuffix: string | undefined =
    selectedBank?.accountNumberSuffix ||
    (selectedBankProfileId === null ? undefined : (props.accountNumberSuffix || route?.params?.accountNumberSuffix || matchedBank?.accountNumberSuffix));

  const originalAmount = Number(transaction?.amount || 0);
  const rawCat = (transaction?.category || '').toLowerCase();
  const originalCategory = getCategory(
    (rawCat && rawCat !== 'income')
      ? rawCat
      : (transaction?.type === 'credit' ? 'money_received' : 'miscellaneous')
  ).id;
  const originalNote = transaction?.merchant || '';
  const originalTimestamp = Number(transaction?.timestamp) || Date.now();

  const initialMerchant = originalNote.trim() || transaction?.merchant || '';
  const cleanMerchant = initialMerchant.replace(/\s*\([^)]*\)/g, '').trim();
  const initialSavedRuleTag = initialMerchant
    ? tagLearningService.getLearnedTag(initialMerchant) ||
      tagLearningService.getLearnedTag(firstWord(niceName(initialMerchant))) ||
      (cleanMerchant ? tagLearningService.getLearnedTag(cleanMerchant) : null)
    : null;
  const initialHasActiveRule = Boolean(
    initialSavedRuleTag &&
    getCategory(initialSavedRuleTag).id === getCategory(originalCategory).id
  );

  const [amountStr, setAmountStr] = useState(originalAmount ? String(originalAmount) : '');
  const [category, setCategory] = useState(originalCategory);
  // Optional return date picked when tagging Lent or Borrowed (undefined = not touched).
  const [loanDue, setLoanDue] = useState<string | null | undefined>(undefined);
  // Self transfer: the other account. A linked transfer starts on the account it's linked to.
  // The stored row (not the route copy) carries the server's link: group, other account, origin
  const storedRow: any = useMemo(() => {
    const pool: any[] =
      transaction?.type === 'credit' ? useIncomeStore.getState().incomeRecords : useTransactionStore.getState().transactions;
    return { ...transaction, ...(pool.find((r) => r.id === transaction?.id) || {}), type: transaction?.type };
  }, [transaction?.id, transaction?.type]);
  const linkedGroupId: string | undefined = storedRow.transferGroupId || undefined;
  const linkedOtherId = useMemo(() => otherAccountId(storedRow), [storedRow]);
  const [transferTo, setTransferTo] = useState<string | null>(linkedOtherId);
  // Goal: the goal this payment added to or took out of (docs/plans/payment-to-goal.md)
  const goals = useGoalsStore((s) => s.goals);
  const [initialGoalLink] = useState(() => currentLink(useGoalsStore.getState().goals, transaction?.id));
  const [goalLink, setGoalLink] = useState<PaymentGoalLink | null>(initialGoalLink);
  // Split bill: friends' shares of this payment live in Borrow & Lend (source 'split')
  const [splitOpen, setSplitOpen] = useState(false);
  // "Was this for a shared bill?" after tagging money in as Friend repaid
  const [forgot, setForgot] = useState<{ contactId: string; name: string; bills: ForgotBill[] } | null>(null);
  const peerEntries = usePeerStore((s) => s.entries);
  const peerContacts = usePeerStore((s) => s.contacts);
  const splitShares = useMemo(
    () =>
      peerEntries.filter(
        (e) => !e.deletedAt && e.kind === 'LEND' && e.source.type === 'split' && e.source.txnId === transaction.id,
      ),
    [peerEntries, transaction.id],
  );
  const [note, setNote] = useState(originalNote);
  const [timestamp, setTimestamp] = useState<number>(originalTimestamp);
  const [rememberRule, setRememberRule] = useState<boolean>(initialHasActiveRule);

  // Sync rules from backend on mount so devices always have latest rules
  useEffect(() => {
    let isMounted = true;
    tagLearningService.syncWithBackend().then(() => {
      if (!isMounted) return;
      const merchantToCheck = note.trim() || transaction?.merchant || '';
      const clean = merchantToCheck.replace(/\s*\([^)]*\)/g, '').trim();
      const tag =
        tagLearningService.getLearnedTag(merchantToCheck) ||
        tagLearningService.getLearnedTag(firstWord(niceName(merchantToCheck))) ||
        (clean ? tagLearningService.getLearnedTag(clean) : null);
      if (tag && getCategory(tag).id === getCategory(category).id) {
        setRememberRule(true);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [initialMerchant, category]);
  const [editingAmount, setEditingAmount] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tagSheet, setTagSheet] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [saved, setSaved] = useState(false);

  const amountRef = useRef<TextInput>(null);
  const display =
    typeof Font?.isLoaded === 'function' && Font.isLoaded('BricolageGrotesque_800ExtraBold')
      ? 'BricolageGrotesque_800ExtraBold'
      : undefined;

  const caret = useSharedValue(1);
  useEffect(() => {
    caret.value = withRepeat(withSequence(withTiming(1, { duration: 450 }), withTiming(0, { duration: 450 })), -1);
  }, []);
  const caretStyle = useAnimatedStyle(() => ({ opacity: caret.value }));

  const handleGoBack = () => {
    if (props.onBack) {
      props.onBack();
      return;
    }
    // Only reopen a bank's history when the caller explicitly came from it.
    // Falling back to the transaction's own bank sent Home/All-transactions users
    // to a bank history screen they never opened.
    const returnToBankId = route?.params?.returnToBankId;
    if (returnToBankId) useBankStore.getState().setActiveBankModalId(returnToBankId);
    navigation?.goBack?.();
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleGoBack();
      return true;
    });
    return () => sub.remove();
  }, [props.onBack, route?.params?.returnToBankId]);

  // Who it was with. The stored row (not the route copy) carries the SMS key and any link.
  const ledger: 'transaction' | 'income' = transaction?.type === 'credit' ? 'income' : 'transaction';
  const storedTx = useTransactionStore((s) => (ledger === 'transaction' ? s.transactions.find((t: any) => t.id === transaction?.id) : undefined));
  const storedInc = useIncomeStore((s) => (ledger === 'income' ? s.incomeRecords.find((r) => r.id === transaction?.id) : undefined));
  // Self transfer, live: the group and the other side as sync brings them in
  const liveGroupId: string | undefined = (storedTx as any)?.transferGroupId ?? storedInc?.transferGroupId ?? linkedGroupId;
  const otherTx = useTransactionStore((s) =>
    ledger === 'income' && liveGroupId ? s.transactions.find((r: any) => r.transferGroupId === liveGroupId) : undefined,
  );
  const otherInc = useIncomeStore((s) =>
    ledger === 'transaction' && liveGroupId ? s.incomeRecords.find((r) => r.transferGroupId === liveGroupId) : undefined,
  );
  const otherSide: any = otherTx ?? otherInc ?? null;
  const [deleteSheet, setDeleteSheet] = useState(false);
  // Needs review: apply the answer to every SMS of the same template (on unless unticked)
  const [rememberTemplate, setRememberTemplate] = useState(true);
  const reviewRow: any = ledger === 'income' ? (storedInc ? { ...storedInc, type: 'credit' } : null) : storedTx ? { ...storedTx, type: 'debit' } : null;
  const reviewWords = answerWords({ type: ledger === 'income' ? 'credit' : 'debit' });
  const contacts = usePeerStore((s) => s.contacts);
  const counterpartyIndex = useCounterpartyIndex();
  const [whoSheet, setWhoSheet] = useState(false);
  const [similar, setSimilar] = useState<{ contactId: string; items: SimilarItem[]; recognised: number } | null>(null);
  const [linkNote, setLinkNote] = useState('');

  if (!transaction) {
    handleGoBack();
    return null;
  }

  /* ---------------- Derived ---------------- */

  const currentMerchant = note.trim() || transaction?.merchant || '';
  const cleanCurrentMerchant = currentMerchant.replace(/\s*\([^)]*\)/g, '').trim();
  const currentSavedRuleTag = currentMerchant
    ? tagLearningService.getLearnedTag(currentMerchant) ||
      tagLearningService.getLearnedTag(firstWord(niceName(currentMerchant))) ||
      (cleanCurrentMerchant ? tagLearningService.getLearnedTag(cleanCurrentMerchant) : null)
    : null;

  const isCredit = transaction.type === 'credit';
  const parsedAmount = parseFloat(amountStr) || 0;
  const diff = parsedAmount - originalAmount;
  // A smaller amount also shrinks what it put in (or took out of) the goal
  const goalToSave: PaymentGoalLink | null = goalLink ? { ...goalLink, amount: Math.min(goalLink.amount, parsedAmount) } : null;
  const goalChanged = !sameGoalLink(goalToSave, initialGoalLink);
  const saveGoalLink = (payeeName: string) => {
    if (!goalChanged || !transaction.id) return;
    goalService
      .linkPayment(transaction.id, isCredit ? 'income' : 'transaction', goalToSave ? { ...goalToSave, at: format(new Date(timestamp), 'yyyy-MM-dd'), note: payeeName } : null)
      .catch(() => {});
  };
  const linkedGoalName = goalToSave ? goals.find((g) => g.id === goalToSave.goalId)?.name : undefined;
  const dropGoalLink = () => {
    if (initialGoalLink && transaction.id) useGoalsStore.getState().linkPayment(transaction.id, null);
  };
  const dirty =
    Math.abs(diff) > 0.001 ||
    getCategory(category).id !== getCategory(originalCategory).id ||
    note.trim() !== originalNote.trim() ||
    Math.abs(timestamp - originalTimestamp) > 60000 ||
    rememberRule !== initialHasActiveRule ||
    selectedBankProfileId !== initialBankProfileId ||
    goalChanged ||
    (getCategory(category).id === 'self_transfer' && transferTo !== linkedOtherId);

  const payee = niceName(note.trim() || transaction.merchant) || (isCredit ? 'Money received' : 'Payment');
  const catLabel = getCategory(category).label;
  // Split bill: a spend (not a loan, repayment or transfer) can be shared with friends
  const catId = getCategory(category).id;
  const canSplit = !isCredit && !!transaction.id && !catId.startsWith('peer_') && catId !== 'self_transfer';
  const splitOwedPaise = splitShares.reduce((n, e) => n + (e.notExpectedBack ? 0 : e.amount), 0);
  const splitOwedTotal = splitShares.reduce((n, e) => n + e.amount, 0) / 100;
  const splitMine = myShareRupees(Number(transaction.amount) || 0, splitOwedPaise);
  const splitNames = splitShares
    .map((e) => peerContacts.find((c) => c.id === e.contactId)?.displayName || 'Friend')
    .join(', ');
  const when = formatWhen(timestamp);

  // Balance effect of an edited amount
  const balanceEffect = isCredit ? diff : -diff;

  const ink = colors.text;
  const muted = colors.textSecondary;
  const pageBg = isDark ? colors.background : '#F3F6F4';
  const band = isCredit ? (isDark ? '#0F2A1E' : '#E4F4EA') : isDark ? '#2A1512' : '#FFEFEA';
  const accentText = isCredit ? (isDark ? LIME : '#0B6B3A') : isDark ? '#FFA8A8' : '#B42318';
  const chip = isDark ? 'rgba(255,255,255,0.08)' : '#FFFFFF';
  const line = isDark ? colors.border : '#E1E9E4';
  const red = isDark ? '#FFA8A8' : '#C92A2A';

  const row: any = { ...transaction, ...(storedTx || storedInc || {}) };
  // A self transfer's side the app added itself came from wherever the other side did
  const source = transactionSource(row) ?? transactionSource(otherSide);
  const who = resolveCounterparty(row, counterpartyIndex);
  const whoContact = who ? contacts.find((c) => c.id === who.contactId) : undefined;
  const printedName: string = row.merchant ?? row.source ?? '';
  const keyText: string | undefined = row.counterpartyKey
    ? String(row.counterpartyKey).startsWith('vpa:')
      ? String(row.counterpartyKey).slice(4)
      : `Account ••${String(row.counterpartyKey).slice(5)}`
    : undefined;
  // One name for the payment: the person or shop it belongs to, else what the note says.
  // Only shown: the stored name stays as the bank printed it, so "Not Kartik" can still undo a
  // wrong match (the bank's spelling is how the payment is told apart).
  const shownName = whoContact?.displayName || niceName(note.trim() || transaction.merchant);

  // Self transfer: route chips, the Other side row and the delete sheet
  const isTransferNow = catId === 'self_transfer';
  const liveOtherId: string | null = row.counterAccountId ?? otherSide?.bankProfileId ?? null;
  const shownOtherId = transferTo ?? liveOtherId;
  const otherAccount = shownOtherId ? bankProfiles.find((b) => b.id === shownOtherId) ?? null : null;
  const transferPalette = { ink, muted, chip, line, isDark };
  // The app's own "From SBI ••4020" label is not a note: the route says it already
  const noteName = isTransferNow && !whoContact && /^(from|to) .+|^self transfer$/i.test(shownName.trim()) ? '' : shownName;

  /** Link this payment, then offer other payments that look like the same person. */
  const linkTo = (contactId: string) => {
    try {
      linkRowToCounterparty(row, ledger, contactId);
    } catch (e: any) {
      setErrorText(e?.message || 'Could not link this payment.');
      return;
    }
    const contact = usePeerStore.getState().contacts.find((c) => c.id === contactId);
    if (!contact) return;
    syncService.flushOutbox().catch(() => {});
    const index = getCounterpartyIndex();
    const others = allLedgerRows().filter((r) => r.id !== row.id);
    const recognised = countRecognisedRows(contactId, others, index);
    const items = findSimilarRows(contact, others, index) as SimilarItem[];
    if (items.length > 0) {
      setLinkNote('');
      // Let the picker finish closing before the next sheet slides up
      setTimeout(() => setSimilar({ contactId, items, recognised }), 350);
    } else {
      setLinkNote(
        recognised > 0
          ? `${recognised} other payment${recognised > 1 ? 's' : ''} now show ${contact.displayName} too.`
          : `Their next payment will show ${contact.displayName}.`,
      );
    }
  };

  /**
   * Borrow & Lend side of a save. A loan goes to the person this payment is known to be with,
   * not to whoever matches the printed name. When no one was known yet, the payment is linked
   * to the person the loan was filed under, so their next payment is recognised.
   * "Always tag" also remembers the category as this person's usual one.
   */
  const syncPeerLedger = (dateStr: string, payeeName: string) => {
    const entry = usePeerStore.getState().syncWithTransactionTag(
      transaction.id,
      category,
      parsedAmount,
      dateStr,
      payeeName,
      {
        ...(loanDue !== undefined ? { dueDate: loanDue } : {}),
        ...(whoContact ? { contactId: whoContact.id } : {}),
      },
    );
    const filedUnder = entry ? usePeerStore.getState().contacts.find((c) => c.id === entry.contactId) : undefined;
    // Not the catch-all "Friend" a loan with no name goes to: that would claim strangers' UPI IDs
    if (entry && !whoContact && filedUnder && normalizeName(filedUnder.displayName)) {
      try {
        linkRowToCounterparty(row, ledger, entry.contactId);
      } catch {}
    }
    const usual = whoContact ?? (entry ? usePeerStore.getState().contacts.find((c) => c.id === entry.contactId) : undefined);
    if (usual && rememberRule && usual.defaultTag !== category) {
      usePeerStore.getState().updateContact(usual.id, { defaultTag: category });
    } else if (usual && !rememberRule && initialHasActiveRule && usual.defaultTag === category) {
      usePeerStore.getState().updateContact(usual.id, { defaultTag: undefined });
    }
    return entry;
  };

  /**
   * Money in tagged Friend repaid from someone with nothing open: probably their share of a
   * bill the user forgot to split. Returns what to ask, or null.
   */
  const forgotSplitFor = (entry: any): { contactId: string; name: string; bills: ForgotBill[] } | null => {
    if (!entry || entry.kind !== 'REPAY_RECEIVED' || getCategory(originalCategory).id === 'peer_lent_repaid') return null;
    const st = usePeerStore.getState();
    const contact = st.contacts.find((c) => c.id === entry.contactId);
    if (!contact) return null;
    const others = st.entries.filter((e) => e.id !== entry.id);
    const open = computeContactSummary(contact, others, st.storedAllocations).totalLentPending;
    if (open >= entry.amount) return null;
    const bills = billCandidates(
      useTransactionStore.getState().transactions as any[],
      { amount: entry.amount, timestamp },
      splitOwedIndex(st.entries),
    ) as ForgotBill[];
    return bills.length ? { contactId: contact.id, name: contact.displayName, bills } : null;
  };

  /* ---------------- Actions ---------------- */

  const save = async () => {
    if (!dirty || saving) return;
    if (parsedAmount <= 0) {
      setErrorText('Enter an amount above ₹0.');
      return;
    }
    // Close the keyboard now, so it doesn't sit over the "Saved" tick
    Keyboard.dismiss();
    setSaving(true);
    setErrorText('');
    try {
      if (isOutboxEnabled()) {
        const user = useAuthStore.getState().user;
        if (!user) throw new Error('Sign in again to edit transactions.');

        const idemKey = `op_edit_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        const payeeName = note.trim() || transaction.merchant || (transaction as any).source || (category.startsWith('peer_') ? 'Friend' : category);

        // Self transfer: a newly picked account goes to the server, which links the entry saved
        // there or adds that side (the cash wallet is paired here). Changing the amount, date or
        // tag of a linked transfer needs nothing extra: the server keeps the other side in line.
        const isTransfer = getCategory(category).id === 'self_transfer';
        const choice = isTransfer
          ? transferChoice({ pickedAccountId: transferTo, ownAccountId: selectedBankProfileId, currentOtherId: liveOtherId })
          : ({ kind: 'none' } as const);
        const groupPatch = choice.kind === 'cash' ? { transferGroupId: choice.groupId } : {};
        const accountPatch = choice.kind === 'server' ? choice.payload : {};

        outbox.enqueue({
          idemKey,
          userId: user.id,
          entity: isCredit ? 'income' : 'transaction',
          op: 'upsert',
          entityId: transaction.id,
          payload: {
            amount: parsedAmount,
            category,
            [isCredit ? 'source' : 'merchant']: payeeName,
            timestamp,
            bankProfileId: selectedBankProfileId || null,
            ...groupPatch,
            ...accountPatch,
            updatedAt: Date.now(),
          },
        });

        // Update local state immediately. A credit tagged as a loan or repayment stays in the
        // list with its new category (as it comes back from the server): removing it made the
        // Borrow & Lend reconcile think the payment was deleted and drop the entry just made.
        if (isCredit) {
          useIncomeStore.getState().updateIncomeRecordState(transaction.id, {
            amount: parsedAmount,
            category,
            merchant: payeeName,
            source: payeeName,
            timestamp,
            bankProfileId: selectedBankProfileId || null,
          });
        } else {
          useTransactionStore.getState().updateTransactionState(transaction.id, {
            amount: parsedAmount,
            category,
            merchant: payeeName,
            timestamp,
            bankProfileId: selectedBankProfileId || null,
          });
        }

        if (choice.kind === 'cash') {
          const patch = { transferGroupId: choice.groupId };
          if (isCredit) useIncomeStore.getState().updateIncomeRecordState(transaction.id, patch);
          else useTransactionStore.getState().updateTransactionState(transaction.id, patch);
          pairWithCash({
            userId: user.id,
            groupId: choice.groupId,
            direction: isCredit ? 'in' : 'out',
            sourceId: transaction.id,
            amount: parsedAmount,
            timestamp,
            own: bankProfiles.find((b) => b.id === selectedBankProfileId) || null,
            other: choice.other,
          });
        } else if (choice.kind === 'server') {
          markPickedAccount(ledger, transaction.id, choice.payload.transferAccountId);
        }

        const dateStr = format(new Date(timestamp), 'yyyy-MM-dd');
        const peerEntry = syncPeerLedger(dateStr, payeeName);
        const askForgot = isCredit ? forgotSplitFor(peerEntry) : null;

        if (payeeName && rememberRule) {
          tagLearningService.saveLearnedTag(payeeName, category).catch(() => {});
        } else if (payeeName && initialHasActiveRule && !rememberRule) {
          tagLearningService.removeLearnedTag(payeeName).catch(() => {});
        }

        // A transfer's other side changes on the server: fetch it once the edit is in
        if (isTransfer || linkedGroupId) {
          syncService
            .flushOutbox()
            .then(() => syncService.syncAfterWrite())
            .catch(() => {});
        } else {
          syncService.flushOutbox().catch(() => {});
        }

        const payload = {
          id: transaction.id,
          type: transaction.type,
          newAmount: parsedAmount,
          category,
          merchant: payeeName,
          timestamp,
          bankProfileId: selectedBankProfileId || null,
        };
        saveGoalLink(payeeName);
        if (typeof props.onSuccess === 'function') props.onSuccess('updated', payload);
        else if (typeof route?.params?.onSuccess === 'function') route.params.onSuccess('updated', payload);

        if (askForgot) {
          setForgot(askForgot);
          return;
        }
        setSaved(true);
        setTimeout(handleGoBack, 1100);
        return;
      }

      const token = authService.getAccessToken();
      if (!token) throw new Error('Sign in again to edit transactions.');

      const response = await fetch(`${BACKEND_URL}/sync/transaction-entry`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: transaction.id,
          type: transaction.type,
          amount: parsedAmount,
          category,
          note: note.trim() || undefined,
          timestamp,
          bankProfileId: selectedBankProfileId || null,
          updateMerchantRule: rememberRule,
        }),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.message || 'Could not save your changes. Try again.');
      }
      const res = await response.json();

      const activeBankId = selectedBankProfileId || transaction.bankProfileId;
      if (activeBankId && res.updatedBalance !== undefined) {
        useBankStore.getState().updateBankBalance(activeBankId, res.updatedBalance);
      }

      const payeeName = note.trim() || transaction.merchant || (transaction as any).source || (category.startsWith('peer_') ? 'Friend' : category);
      // Kept with its new category, as above
      if (isCredit) {
        useIncomeStore.getState().updateIncomeRecordState(transaction.id, {
          amount: parsedAmount,
          category,
          merchant: payeeName,
          source: payeeName,
          timestamp,
        });
      } else {
        useTransactionStore.getState().updateTransactionState(transaction.id, {
          amount: parsedAmount,
          category,
          merchant: payeeName,
          timestamp,
        });
      }

      // Sync with Peer Ledger
      const dateStr = format(new Date(timestamp), 'yyyy-MM-dd');
      syncPeerLedger(dateStr, payeeName);

      if (payeeName && rememberRule) {
        await tagLearningService.saveLearnedTag(payeeName, category).catch(() => {});
      } else if (payeeName && initialHasActiveRule && !rememberRule) {
        await tagLearningService.removeLearnedTag(payeeName).catch(() => {});
      }

      saveGoalLink(payeeName);
      const payload = {
        ...res,
        id: transaction.id,
        type: transaction.type,
        newAmount: parsedAmount,
        category,
        merchant: payeeName,
        timestamp,
      };
      if (typeof props.onSuccess === 'function') props.onSuccess('updated', payload);
      else if (typeof route?.params?.onSuccess === 'function') route.params.onSuccess('updated', payload);

      setSaved(true);
      setTimeout(handleGoBack, 1100);
    } catch (e: any) {
      setErrorText(e?.message || 'Could not save your changes. Try again.');
    } finally {
      setSaving(false);
    }
  };

  /** Linked self transfer: "Delete both sides" or "Only this side" (queued; the server does the same). */
  const removeTransfer = (scope: 'both' | 'this') => {
    const user = useAuthStore.getState().user;
    if (!user) {
      setErrorText('Sign in again to delete transactions.');
      return;
    }
    setDeleteSheet(false);
    deleteTransfer({ userId: user.id, ledger, row: { ...row, transferGroupId: liveGroupId, amount: originalAmount }, scope });
    syncService
      .flushOutbox()
      .then(() => syncService.syncAfterWrite())
      .catch(() => {});
    const payload = { id: transaction.id, type: transaction.type, amount: originalAmount };
    if (typeof props.onSuccess === 'function') props.onSuccess('deleted', payload);
    else if (typeof route?.params?.onSuccess === 'function') route.params.onSuccess('deleted', payload);
    handleGoBack();
  };

  const remove = () => {
    if (liveGroupId && isOutboxEnabled()) {
      setDeleteSheet(true);
      return;
    }
    const accountId: string | null = reviewRow ? reviewRow.bankProfileId : transaction.bankProfileId ?? (transaction as any).bank_profile_id ?? null;
    const account = bankProfiles.find((b) => b.id === accountId)?.bankName || matchedBank?.bankName || 'your account';
    const canAdjust = !!accountId && !(isCredit && storedInc?.status === 'needs_review');
    showGlobalConfirm({
      title: `Delete this ${inr(originalAmount)} ${isCredit ? 'income' : 'expense'}?`,
      message: !canAdjust
        ? 'It will be removed. Your account balances will stay the same.'
        : isCredit
        ? `It will be removed and ${account} balance goes down by ${inr(originalAmount)}.`
        : `It will be removed and ${inr(originalAmount)} goes back to ${account} balance.`,
      // The balance may already be right (e.g. it was corrected by hand): let the person keep it
      ...(canAdjust
        ? { toggle: { label: `Change ${shortBankName(account)} balance`, value: true, messageWhenOff: `It will be removed. ${account} balance stays as it is.` } }
        : {}),
      confirmText: 'Delete',
      cancelText: 'Keep it',
      isDestructive: true,
      icon: 'trash-2',
      onConfirm: async (changeBalance) => {
        const keepBalance = changeBalance === false;
        if (isOutboxEnabled()) {
          const user = useAuthStore.getState().user;
          if (user) {
            const idemKey = `op_del_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
            outbox.enqueue({
              idemKey,
              userId: user.id,
              entity: isCredit ? 'income' : 'transaction',
              op: 'delete',
              entityId: transaction.id,
              payload: { updatedAt: Date.now(), ...(keepBalance ? { keepBalance: true } : {}) },
            });
            syncService.flushOutbox().catch(() => {});
          }

          // Mirror the server: a deleted spend goes back to the account, a deleted income comes off it.
          if (accountId && canAdjust && !keepBalance) {
            const acct = useBankStore.getState().bankProfiles.find((b) => b.id === accountId);
            if (acct) {
              const cur = Number(acct.currentBalance) || 0;
              const amt = Math.abs(Number(originalAmount) || 0);
              useBankStore.getState().updateBankBalance(accountId, Math.round((isCredit ? cur - amt : cur + amt) * 100) / 100);
            }
          }

          if (isCredit) useIncomeStore.getState().removeIncomeRecordState(transaction.id);
          else useTransactionStore.getState().removeTransactionState(transaction.id);
          dropGoalLink();

          const payload = { id: transaction.id, type: transaction.type, amount: originalAmount };
          if (typeof props.onSuccess === 'function') props.onSuccess('deleted', payload);
          else if (typeof route?.params?.onSuccess === 'function') route.params.onSuccess('deleted', payload);

          handleGoBack();
          return;
        }

        const token = authService.getAccessToken();
        if (!token) throw new Error('Sign in again to delete transactions.');
        const response = await fetch(
          `${BACKEND_URL}/sync/transaction-entry/${transaction.id}?type=${transaction.type}${keepBalance ? '&keepBalance=1' : ''}`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }
        );
        if (!response.ok) {
          const err = await response.json().catch(() => ({}));
          setErrorText(err.message || 'Could not delete this transaction. Try again.');
          return;
        }
        const res = await response.json();
        if (accountId && res.updatedBalance != null) {
          useBankStore.getState().updateBankBalance(accountId, res.updatedBalance);
        }
        if (isCredit) useIncomeStore.getState().removeIncomeRecordState(transaction.id);
        else useTransactionStore.getState().removeTransactionState(transaction.id);
        dropGoalLink();

        const payload = { id: transaction.id, type: transaction.type, amount: originalAmount, updatedBalance: res.updatedBalance };
        if (typeof props.onSuccess === 'function') props.onSuccess('deleted', payload);
        else if (typeof route?.params?.onSuccess === 'function') route.params.onSuccess('deleted', payload);

        handleGoBack();
      },
    });
  };

  /* ---------------- Render ---------------- */

  const dateChip = when ? (
    <Pressable
      onPress={() => setDatePickerOpen(true)}
      style={({ pressed }) => [
        styles.metaChip,
        { backgroundColor: chip },
        pressed && { opacity: 0.75 },
      ]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`Date and time ${when}. Tap to edit`}
    >
      <Feather name="calendar" size={13} color={ink} />
      <Text style={[styles.metaText, { color: ink }]}>{when}</Text>
      <Feather name="edit-2" size={11} color={muted} style={{ marginLeft: 3 }} />
    </Pressable>
  ) : null;

  // The two sides as the route shows them: from → to
  const ownAccount = selectedBank;
  const routeFrom = isCredit ? otherAccount : ownAccount;
  const routeTo = isCredit ? ownAccount : otherAccount;
  const otherSideAccount = otherSide ? bankProfiles.find((b) => b.id === otherSide.bankProfileId) ?? null : null;

  return (
    <View style={{ flex: 1, backgroundColor: pageBg }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        {/* Hero */}
        <Animated.View
          entering={FadeIn.duration(300)}
          style={[styles.band, { backgroundColor: band, paddingTop: Math.max(insets.top, 12) + 4 }]}
        >
          <View style={styles.headerRow}>
            {/* Android goes back with its own button; elsewhere the arrow is the way out */}
            {Platform.OS === 'android' ? (
              <SourceLogo source={source} isDark={isDark} />
            ) : (
              <Pressable onPress={handleGoBack} style={[styles.roundBtn, { backgroundColor: chip }]} accessibilityLabel="Back">
                <Feather name="arrow-left" size={20} color={ink} />
              </Pressable>
            )}
            <View style={styles.typeTag}>
              <Feather name={isCredit ? 'arrow-down-left' : 'arrow-up-right'} size={14} color={accentText} />
              <Text style={[styles.typeText, { color: accentText }]}>{isCredit ? 'Money in' : 'Money out'}</Text>
            </View>
            <Pressable onPress={remove} style={[styles.roundBtn, { backgroundColor: chip }]} accessibilityLabel="Delete transaction">
              <Feather name="trash-2" size={18} color={red} />
            </Pressable>
          </View>

          {/* Small entrance: fades in while growing from 90% to full size, no bounce */}
          <Animated.View entering={FadeIn.duration(200)} style={{ marginTop: 12 }}>
            <Animated.View entering={ZoomIn.duration(200).withInitialValues({ scale: 0.9 })}>
              <MerchantLogo
                names={isTransferNow ? [] : [transaction.merchant, shownName, (transaction as any).upiId, (transaction as any).vpa]}
                category={category}
                size={60}
              />
            </Animated.View>
          </Animated.View>

          <Text style={[styles.payee, { color: ink }]} numberOfLines={1}>
            {isTransferNow ? 'Self transfer' : shownName || payee}
          </Text>

          {/* Amount, tap to edit */}
          <Pressable
            onPress={() => {
              setEditingAmount(true);
              setTimeout(() => amountRef.current?.focus(), 30);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Amount ${inr(parsedAmount)}. Tap to edit`}
          >
            <View style={styles.amountRow}>
              <Text style={[styles.amountSign, { color: accentText, fontFamily: display }]}>{isCredit ? '+₹' : '−₹'}</Text>
              <Text
                style={[styles.amount, { color: accentText, fontFamily: display, fontWeight: display ? undefined : '800' }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatAmount(amountStr)}
              </Text>
              {editingAmount ? (
                <Animated.View style={[styles.caret, { backgroundColor: accentText }, caretStyle]} />
              ) : (
                <View style={[styles.editDot, { backgroundColor: chip }]}>
                  <Feather name="edit-2" size={12} color={ink} />
                </View>
              )}
            </View>
            <TextInput
              ref={amountRef}
              value={amountStr}
              onChangeText={(t) => {
                setAmountStr(sanitizeAmount(t));
                if (errorText) setErrorText('');
              }}
              onBlur={() => setEditingAmount(false)}
              keyboardType="decimal-pad"
              caretHidden
              style={styles.hiddenInput}
              accessibilityLabel="Amount in rupees"
            />
          </Pressable>

          {Math.abs(diff) > 0.001 ? (
            <Animated.Text entering={FadeIn.duration(200)} style={[styles.impact, { color: muted }]}>
              Balance will go {balanceEffect >= 0 ? 'up' : 'down'} by {inr(balanceEffect)}
            </Animated.Text>
          ) : null}

          {splitShares.length > 0 && !isCredit ? (
            <Pressable
              onPress={() => setSplitOpen(true)}
              style={[styles.shareChip, { backgroundColor: isDark ? LIME : FOREST }]}
              accessibilityRole="button"
              accessibilityLabel={`Your share ${inr(splitMine)}. Change split`}
            >
              <Feather name="users" size={13} color={isDark ? FOREST : LIME} />
              <Text style={[styles.shareChipText, { color: isDark ? FOREST : LIME }]}>Your share {inr(splitMine)}</Text>
            </Pressable>
          ) : null}

          {isTransferNow ? (
            <>
              <TransferRoute
                own={selectedBank}
                other={otherAccount}
                direction={isCredit ? 'in' : 'out'}
                onOwnPress={() => setBankModalOpen(true)}
                onLinkPress={() => setTagSheet(true)}
                p={transferPalette}
              />
              <View style={[styles.metaRow, { marginTop: 8 }]}>{dateChip}</View>
            </>
          ) : (
          <View style={styles.metaRow}>
            {dateChip}
            {bankName ? (
              <Pressable
                onPress={() => setBankModalOpen(true)}
                style={({ pressed }) => [
                  styles.metaChip,
                  { backgroundColor: chip, paddingLeft: 4 },
                  pressed && { opacity: 0.75 },
                ]}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Bank account ${bankName}. Tap to change`}
              >
                <BankIcon code={getBankCode(bankName)} name={bankName} size={26} />
                <Text style={[styles.metaText, { color: ink }]} numberOfLines={1}>
                  {firstWord(bankName)}
                  {accountSuffix ? ` •• ${accountSuffix}` : ''}
                </Text>
                <Feather name="chevron-down" size={12} color={muted} style={{ marginLeft: 2 }} />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => setBankModalOpen(true)}
                style={({ pressed }) => [
                  styles.metaChip,
                  {
                    backgroundColor: isDark ? 'rgba(234, 179, 8, 0.15)' : '#FEF3C7',
                    borderColor: isDark ? 'rgba(234, 179, 8, 0.4)' : '#FDE68A',
                    borderWidth: 1,
                  },
                  pressed && { opacity: 0.75 },
                ]}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="No bank account linked. Tap to link bank account"
              >
                <Feather name="plus-circle" size={13} color={isDark ? '#FACC15' : '#D97706'} />
                <Text style={[styles.metaText, { color: isDark ? '#FEF08A' : '#B45309', fontWeight: '700' }]}>
                  Link Bank
                </Text>
              </Pressable>
            )}
          </View>
          )}
        </Animated.View>

        {/* A payment we weren't sure about (money in, or an older spend): not counted until answered */}
        {reviewRow && isNeedsReview(reviewRow) ? (
          <Animated.View
            entering={FadeInDown.delay(80).duration(380)}
            style={[styles.group, { backgroundColor: colors.card, borderColor: line, padding: 14 }]}
          >
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
              <View style={[styles.reviewIcon, { backgroundColor: isDark ? 'rgba(245,159,0,0.18)' : '#FFF1D6' }]}>
                <Feather name="help-circle" size={18} color={isDark ? '#FFD27A' : '#8A5A00'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.reviewTitle, { color: ink }]}>{reviewWords.question}</Text>
                <Text style={[styles.reviewWhy, { color: muted }]}>
                  Not counted in {isCredit ? 'Money in' : 'Money out'} yet. {reviewHint(reviewRow).why}
                </Text>
              </View>
            </View>
            {reviewRow.templateKey ? (
              <Pressable
                onPress={() => setRememberTemplate((v) => !v)}
                style={styles.reviewRemember}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: rememberTemplate }}
              >
                <Text style={[styles.reviewRememberText, { color: ink }]}>Treat messages like this the same way</Text>
                <View
                  style={[
                    styles.reviewCheck,
                    rememberTemplate
                      ? { backgroundColor: isDark ? LIME : FOREST, borderColor: isDark ? LIME : FOREST }
                      : { borderColor: isDark ? colors.border : '#DCE5E0' },
                  ]}
                >
                  {rememberTemplate && <Feather name="check" size={13} color={isDark ? FOREST : LIME} />}
                </View>
              </Pressable>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Pressable
                onPress={() => {
                  try {
                    answerReviews([{ row: reviewRow, answer: 'not_money_in', remember: rememberTemplate }]);
                  } catch (e: any) {
                    setErrorText(e?.message || 'Could not save. Try again.');
                    return;
                  }
                  const payload = { id: transaction.id, type: transaction.type, amount: originalAmount };
                  if (typeof props.onSuccess === 'function') props.onSuccess('deleted', payload);
                  else if (typeof route?.params?.onSuccess === 'function') route.params.onSuccess('deleted', payload);
                  handleGoBack();
                }}
                style={({ pressed }) => [styles.reviewBtn, { borderColor: isDark ? colors.border : '#DCE5E0', backgroundColor: colors.card }, pressed && { opacity: 0.75 }]}
                accessibilityRole="button"
                accessibilityLabel={`${reviewWords.no}. Removes this entry`}
              >
                <Text style={[styles.reviewBtnText, { color: ink }]}>{reviewWords.no}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  try {
                    const picked = getCategory(category).id;
                    answerReviews([
                      {
                        row: reviewRow,
                        answer: 'money_in',
                        category: isCredit && MONEY_IN_CATEGORIES.includes(picked) ? picked : null,
                        remember: rememberTemplate,
                      },
                    ]);
                  } catch (e: any) {
                    setErrorText(e?.message || 'Could not save. Try again.');
                  }
                }}
                style={({ pressed }) => [styles.reviewBtn, { borderWidth: 0, backgroundColor: isDark ? LIME : FOREST }, pressed && { opacity: 0.85 }]}
                accessibilityRole="button"
                accessibilityLabel={`Yes, ${reviewWords.yes.toLowerCase()}. Counts it in ${isCredit ? 'Money in' : 'Money out'}`}
              >
                <Text style={[styles.reviewBtnText, { color: isDark ? FOREST : LIME }]}>Yes, {reviewWords.yes.toLowerCase()}</Text>
              </Pressable>
            </View>
          </Animated.View>
        ) : null}

        {/* Details */}
        <Animated.View
          entering={FadeInDown.delay(120).duration(380)}
          style={[styles.group, { backgroundColor: colors.card, borderColor: line }]}
        >
          {isTransferNow && otherSide ? (
            <OtherSideRow
              account={otherSideAccount}
              direction={isCredit ? 'out' : 'in'}
              amountText={`${isCredit ? '−' : '+'}${inr(Number(otherSide.amount) || 0)}`}
              when={formatWhen(Number(otherSide.timestamp)) || ''}
              onPress={() => {
                const next = { ...otherSide, type: isCredit ? 'debit' : 'credit' };
                if (typeof navigation?.push === 'function') navigation.push('TransactionDetail', { transaction: next });
                else navigation?.navigate?.('TransactionDetail', { transaction: next });
              }}
              p={transferPalette}
            />
          ) : null}
          <Pressable
            onPress={() => setTagSheet(true)}
            style={({ pressed }) => [styles.row, { borderBottomColor: line, borderBottomWidth: StyleSheet.hairlineWidth }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={`Category ${catLabel}. Change`}
          >
            <CategoryIcon category={category} size={38} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, { color: muted }]}>Category</Text>
              <Text style={[styles.rowValue, { color: ink }]} numberOfLines={1}>{catLabel}</Text>
              {linkedGoalName && goalToSave ? (
                <Text style={[styles.rowLabel, { color: goalToSave.direction === 'take' ? '#C92A2A' : isDark ? LIME : '#16753F', marginTop: 2, fontWeight: '600' }]} numberOfLines={1}>
                  {goalToSave.direction === 'take' ? `−${inr(goalToSave.amount)} from ` : `+${inr(goalToSave.amount)} to `}
                  {linkedGoalName}
                </Text>
              ) : null}
            </View>
            <Text style={[styles.rowAction, { color: muted }]}>Change</Text>
            <Feather name="chevron-right" size={16} color={muted} />
          </Pressable>

          {/* Their payments usually get one category ("Always tag" on an earlier one) */}
          {whoContact?.defaultTag && getCategory(whoContact.defaultTag).id !== getCategory(category).id ? (
            <View style={[styles.row, { borderBottomColor: line, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 52 }]}>
              <CategoryIcon category={whoContact.defaultTag} size={30} />
              <Text style={[styles.ruleText, { color: ink }]} numberOfLines={2}>
                {whoContact.displayName} is usually {getCategory(whoContact.defaultTag).label}
              </Text>
              <Pressable
                onPress={() => {
                  setCategory(getCategory(whoContact.defaultTag!).id);
                  setRememberRule(true);
                }}
                hitSlop={8}
                style={({ pressed }) => [styles.useChip, { backgroundColor: isDark ? LIME : FOREST }, pressed && { opacity: 0.8 }]}
                accessibilityRole="button"
                accessibilityLabel={`Use ${getCategory(whoContact.defaultTag).label}`}
              >
                <Text style={[styles.useChipText, { color: isDark ? FOREST : LIME }]}>Use</Text>
              </Pressable>
            </View>
          ) : null}

          {/* The payment's name: pick a person or shop, or type a new one */}
          <Pressable
            onPress={() => setWhoSheet(true)}
            style={({ pressed }) => [styles.row, { borderBottomColor: line, borderBottomWidth: StyleSheet.hairlineWidth }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={noteName ? `Note: ${noteName}. Change` : 'Add a note'}
          >
            {whoContact ? (
              <Avatar name={whoContact.displayName} kind={whoContact.kind} size={38} />
            ) : (
              <View style={[styles.noteIcon, { backgroundColor: pageBg }]}>
                <Feather name="edit-3" size={16} color={muted} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, { color: muted }]}>Note</Text>
              <Text style={[styles.rowValue, { color: noteName ? ink : muted }]} numberOfLines={1}>
                {noteName || (isTransferNow ? 'Add a note' : isCredit ? 'Who sent it' : 'Where you paid')}
              </Text>
            </View>
            <Text style={[styles.rowAction, { color: muted }]}>Change</Text>
            <Feather name="chevron-right" size={16} color={muted} />
          </Pressable>

          {/* Split this bill: only the user's share counts as spending */}
          {canSplit ? (
            <Pressable
              onPress={() => setSplitOpen(true)}
              style={({ pressed }) => [styles.row, shownName ? { borderBottomColor: line, borderBottomWidth: StyleSheet.hairlineWidth } : null, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={splitShares.length ? `Split with ${splitNames}. Change` : 'Split this bill'}
            >
              {splitShares.length === 1 ? (
                <Avatar name={splitNames} size={38} />
              ) : (
                <View style={[styles.noteIcon, { backgroundColor: isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8' }]}>
                  <Feather name="users" size={16} color={isDark ? LIME : FOREST} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowLabel, { color: muted }]}>{splitShares.length ? 'Split with' : 'Shared with friends?'}</Text>
                <Text style={[styles.rowValue, { color: ink }]} numberOfLines={1}>
                  {splitShares.length ? splitNames : 'Split this bill'}
                </Text>
                {splitShares.length ? (
                  <Text style={[styles.splitOwed, { color: isDark ? LIME : '#0B6B3A' }]} numberOfLines={1}>
                    {splitShares.length === 1 ? 'Owes you' : 'Owe you'} {inr(splitOwedTotal)} · Borrow &amp; Lend
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.rowAction, { color: muted }]}>{splitShares.length ? 'Change' : 'Add'}</Text>
              <Feather name="chevron-right" size={16} color={muted} />
            </Pressable>
          ) : null}

          {shownName && !isTransferNow ? (
            <View style={styles.row}>
              <Text style={[styles.ruleText, { color: ink }]} numberOfLines={2}>
                Always tag {firstWord(shownName)} as {catLabel}
              </Text>
              <ToggleSquash
                value={rememberRule}
                onValueChange={setRememberRule}
              />
            </View>
          ) : null}
        </Animated.View>

        {linkNote ? (
          <Animated.View entering={FadeIn.duration(200)} style={styles.errorRow}>
            <Feather name="check-circle" size={14} color={isDark ? LIME : '#0B6B3A'} />
            <Text style={[styles.errorText, { color: muted }]}>{linkNote}</Text>
          </Animated.View>
        ) : null}

        {errorText ? (
          <Animated.View entering={FadeIn.duration(200)} style={styles.errorRow}>
            <Feather name="alert-circle" size={14} color={red} />
            <Text style={[styles.errorText, { color: red }]}>{errorText}</Text>
          </Animated.View>
        ) : null}

        <View style={{ flex: 1 }} />

        {/* Save */}
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
          <Pressable
            onPress={save}
            disabled={!dirty || saving}
            style={({ pressed }) => [
              styles.cta,
              { backgroundColor: isDark ? LIME : FOREST, opacity: dirty ? 1 : 0.5 },
              pressed && dirty && { transform: [{ scale: 0.98 }] },
            ]}
            accessibilityRole="button"
          >
            {saving ? (
              <ActivityIndicator color={isDark ? FOREST : LIME} />
            ) : (
              <Text style={[styles.ctaText, { color: isDark ? FOREST : LIME }]}>
                {dirty ? 'Save changes' : 'No changes yet'}
              </Text>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {saved && (
        <Animated.View entering={FadeIn.duration(180)} style={[StyleSheet.absoluteFill, styles.savedWrap, { backgroundColor: pageBg }]}>
          <SuccessCheck size={88} circleColor={FOREST} checkColor={LIME} />
          <Animated.Text
            entering={FadeInDown.delay(380).duration(320)}
            style={[styles.savedText, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}
          >
            Saved
          </Animated.Text>
        </Animated.View>
      )}

      <TagPaymentModal
        visible={tagSheet}
        onClose={() => setTagSheet(false)}
        selectedTag={category}
        onSelectTag={(tag, updateRule, extra) => {
          setLoanDue(extra ? extra.dueDate : undefined);
          setCategory(tag);
          setTransferTo(tag === 'self_transfer' ? extra?.transferAccountId ?? null : null);
          if (extra && 'goal' in extra) setGoalLink(extra.goal ?? null);
          if (updateRule !== undefined) {
            setRememberRule(Boolean(updateRule));
          } else {
            const matchesRule =
              currentSavedRuleTag &&
              getCategory(currentSavedRuleTag).id === getCategory(tag).id;
            setRememberRule(Boolean(matchesRule));
          }
        }}
        merchantName={
          (isTransferNow ? noteName || (otherAccount ? accountLabel(otherAccount) : '') : shownName) || undefined
        }
        transactionType={transaction.type}
        isDark={isDark}
        colors={colors}
        goal={{ goals, ownAccountId: selectedBankProfileId || null, amount: parsedAmount, initial: goalLink, txnId: transaction.id }}
        transfer={{
          accounts: bankProfiles,
          ownAccountId: selectedBankProfileId || null,
          initialOtherId: shownOtherId,
          describe: (otherId) => {
            if (liveGroupId && otherId === liveOtherId) return 'Already connected.';
            const other = bankProfiles.find((b) => b.id === otherId);
            return other ? previewOtherSide(isCredit ? 'in' : 'out', other, parsedAmount, timestamp, transaction.id) : '';
          },
        }}
      />

      <DeleteTransferSheet
        visible={deleteSheet}
        from={routeFrom}
        to={routeTo}
        detail={`${inr(originalAmount)}${when ? ` · ${when}` : ''}`}
        onBoth={() => removeTransfer('both')}
        onThis={() => removeTransfer('this')}
        onClose={() => setDeleteSheet(false)}
        p={transferPalette}
        cardBg={pageBg}
        titleFont={display}
      />

      {forgot ? (
        <ForgotSplitSheet
          visible
          friendName={forgot.name}
          amount={parsedAmount}
          bills={forgot.bills}
          onSkip={() => {
            setForgot(null);
            setSaved(true);
            setTimeout(handleGoBack, 1100);
          }}
          onPick={(bill) => {
            // Split the bill after the fact: this friend's share = the money they sent back
            const st = usePeerStore.getState();
            const existing = st.entries
              .filter((e) => !e.deletedAt && e.kind === 'LEND' && e.source.type === 'split' && e.source.txnId === bill.id)
              .map((e) => ({ contactId: e.contactId, amount: e.amount }));
            st.splitBill(
              bill.id,
              format(new Date(bill.timestamp), 'yyyy-MM-dd'),
              `Split · ${niceName(bill.merchant || '') || 'a bill'}`,
              [...existing, { contactId: forgot.contactId, amount: Math.round(parsedAmount * 100) }],
            );
            setForgot(null);
            setSaved(true);
            setTimeout(handleGoBack, 1100);
          }}
        />
      ) : null}

      {splitOpen ? (
        <SplitBillSheet
          visible
          amount={Number(transaction.amount) || 0}
          categoryLabel={catLabel}
          initial={splitShares.map((e) => ({ contactId: e.contactId, amount: e.amount }))}
          onClose={() => setSplitOpen(false)}
          onRemove={splitShares.length ? () => {
            usePeerStore.getState().splitBill(transaction.id, format(new Date(originalTimestamp), 'yyyy-MM-dd'), '', []);
            setSplitOpen(false);
          } : undefined}
          onSave={(shares) => {
            const label = niceName(transaction.merchant || (transaction as any).source || '') || 'a bill';
            usePeerStore.getState().splitBill(
              transaction.id,
              format(new Date(originalTimestamp), 'yyyy-MM-dd'),
              `Split · ${label}`,
              shares,
            );
            setSplitOpen(false);
          }}
        />
      ) : null}

      <PersonPickerSheet
        visible={whoSheet}
        onClose={() => setWhoSheet(false)}
        title={isCredit ? 'Who sent it?' : 'Where did you pay?'}
        printedName={printedName}
        printedDetail={keyText}
        currentId={whoContact?.id ?? null}
        defaultKind={isCredit || row.counterpartyKey ? 'person' : 'merchant'}
        onPick={(c) => linkTo(c.id)}
        onCreate={(name, kind) => {
          try {
            linkTo(createCounterparty(name, kind).id);
          } catch (e: any) {
            setErrorText(e?.message || 'Could not add them.');
          }
        }}
        onUnlink={
          whoContact
            ? () => {
                unlinkRowCounterparty(row, ledger, whoContact.id);
                syncService.flushOutbox().catch(() => {});
                setLinkNote('Back to the previous name.');
              }
            : undefined
        }
      />

      <LinkSimilarSheet
        visible={!!similar}
        contact={similar ? contacts.find((c) => c.id === similar.contactId) ?? null : null}
        items={similar?.items ?? []}
        recognisedCount={similar?.recognised ?? 0}
        onClose={() => setSimilar(null)}
        onLink={(items) => {
          if (!similar) return;
          try {
            linkRowsToCounterparty(items.map((it) => ({ row: it, ledger: it.ledger })), similar.contactId);
            syncService.flushOutbox().catch(() => {});
            const name = contacts.find((c) => c.id === similar.contactId)?.displayName || 'them';
            setLinkNote(`Linked ${items.length} more payment${items.length > 1 ? 's' : ''} to ${name}.`);
          } catch (e: any) {
            setErrorText(e?.message || 'Could not link those payments.');
          }
        }}
      />

      <DateTimePickerSheet
        visible={datePickerOpen}
        mode="datetime"
        title="Edit date and time"
        value={new Date(timestamp)}
        maximumDate={new Date()}
        onClose={() => setDatePickerOpen(false)}
        onConfirm={(selectedDate) => {
          setTimestamp(selectedDate.getTime());
          setDatePickerOpen(false);
        }}
      />

      {/* Bank Account Selection Modal */}
      <Modal
        visible={bankModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setBankModalOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setBankModalOpen(false)}
        >
          <Pressable
            style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: line }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: ink }]}>Link to account</Text>
              <Pressable
                onPress={() => setBankModalOpen(false)}
                style={[styles.sheetCloseBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EDF1EE' }]}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Feather name="x" size={17} color={ink} />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
              {[
                ...bankProfiles.map((b) => ({
                  id: b.id as string | null,
                  title: b.bankName,
                  sub: `${b.accountNumberSuffix ? `••${b.accountNumberSuffix} · ` : ''}₹${Number(b.currentBalance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                  icon: <BankIcon code={getBankCode(b.bankName)} name={b.bankName} size={40} />,
                })),
                {
                  id: null as string | null,
                  // Before the cash wallet existed, "Cash" here meant "not linked". Once the
                  // wallet exists it is listed above as its own account, so this one is renamed.
                  title: hasCashWallet ? 'Not linked' : 'Cash',
                  sub: hasCashWallet ? 'Not tied to any account' : 'Not linked to a bank',
                  icon: (
                    <View style={[styles.cashIcon, { borderColor: line, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF' }]}>
                      <MaterialCommunityIcons name="cash" size={22} color={muted} />
                    </View>
                  ),
                },
              ].map((opt) => {
                const isSelected = selectedBankProfileId === opt.id;
                const accent = isDark ? LIME : FOREST;
                return (
                  <Pressable
                    key={opt.id ?? 'cash'}
                    onPress={() => {
                      setSelectedBankProfileId(opt.id);
                      setBankModalOpen(false);
                    }}
                    style={({ pressed }) => [
                      styles.bankItem,
                      {
                        borderColor: isSelected ? accent : 'transparent',
                        backgroundColor: isSelected ? (isDark ? 'rgba(184,243,107,0.08)' : '#FFFFFF') : 'transparent',
                      },
                      pressed && !isSelected && { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#EEF3F0' },
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${opt.title}, ${opt.sub}`}
                  >
                    {opt.icon}
                    <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
                      <Text style={[styles.bankItemName, { color: ink }]} numberOfLines={1}>
                        {opt.title}
                      </Text>
                      <Text style={[styles.bankItemBalance, { color: muted }]} numberOfLines={1}>
                        {opt.sub}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.radioCircle,
                        isSelected ? { backgroundColor: accent, borderColor: accent } : { borderColor: isDark ? colors.border : '#CBD5CF' },
                      ]}
                    >
                      {isSelected && <Feather name="check" size={13} color={isDark ? FOREST : LIME} />}
                    </View>
                  </Pressable>
                );
              })}

              <Pressable
                onPress={() => {
                  setBankModalOpen(false);
                  setTimeout(() => setAddBankModalOpen(true), 250);
                }}
                style={({ pressed }) => [styles.addBankBtn, pressed && { opacity: 0.6 }]}
                accessibilityRole="button"
              >
                <Feather name="plus" size={17} color={isDark ? LIME : FOREST} />
                <Text style={[styles.addBankBtnText, { color: isDark ? LIME : FOREST }]}>Add bank account</Text>
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <AddBankModal
        visible={addBankModalOpen}
        onClose={() => setAddBankModalOpen(false)}
        onSuccess={async () => {
          setAddBankModalOpen(false);
          try {
            const { syncService } = require('../services/syncService');
            await syncService.sync(true);
          } catch {}
          const profiles = useBankStore.getState().bankProfiles || [];
          if (profiles.length > 0) {
            const latest = profiles[profiles.length - 1];
            setSelectedBankProfileId(latest.id);
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  shareChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 15, marginTop: 6 },
  shareChipText: { fontSize: 13, fontWeight: '700' },
  splitOwed: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  band: { borderBottomLeftRadius: 32, borderBottomRightRadius: 32, paddingHorizontal: 16, paddingBottom: 24, alignItems: 'center' },
  headerRow: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  typeTag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  typeText: { fontSize: 13, fontWeight: '700' },

  payee: { fontSize: 17, fontWeight: '600', marginTop: 12, maxWidth: '90%' },
  amountRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', marginTop: 8 },
  amountSign: { fontSize: 28, fontWeight: '700', marginTop: 8, marginRight: 2 },
  amount: { fontSize: 60, letterSpacing: -2.4, lineHeight: 66, maxWidth: 260 },
  caret: { width: 3, height: 50, borderRadius: 2, marginTop: 8, marginLeft: 4 },
  editDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 12, marginLeft: 8 },
  hiddenInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  impact: { fontSize: 12, fontWeight: '600', marginTop: 4 },

  metaRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 14 },
  reviewIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  reviewTitle: { fontSize: 15, fontWeight: '700' },
  reviewWhy: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  reviewBtn: { flex: 1, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  reviewBtnText: { fontSize: 14, fontWeight: '700' },
  reviewRemember: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, minHeight: 32 },
  reviewRememberText: { flex: 1, fontSize: 13, fontWeight: '600' },
  reviewCheck: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  metaChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17, maxWidth: 220 },
  metaText: { fontSize: 13, fontWeight: '600', flexShrink: 1 },

  group: { marginHorizontal: 16, marginTop: 18, borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
  rowLabel: { fontSize: 12 },
  rowValue: { fontSize: 15, fontWeight: '700', marginTop: 1 },
  rowAction: { fontSize: 13, fontWeight: '600' },
  noteIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  noteInput: { fontSize: 15, fontWeight: '600', paddingVertical: 0, marginTop: 1, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  ruleText: { flex: 1, fontSize: 14, fontWeight: '600', marginRight: 12 },
  useChip: { height: 32, paddingHorizontal: 16, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  useChipText: { fontSize: 13.5, fontWeight: '700' },

  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, marginTop: 12 },
  errorText: { fontSize: 13, fontWeight: '600', flex: 1 },

  footer: { paddingHorizontal: 16, paddingTop: 10 },
  cta: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontSize: 16, fontWeight: '700' },

  savedWrap: { alignItems: 'center', justifyContent: 'center' },
  savedCircle: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center' },
  savedText: { fontSize: 24, marginTop: 18 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, borderWidth: 1, borderBottomWidth: 0 },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(128,128,128,0.4)', alignSelf: 'center', marginBottom: 12 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, paddingHorizontal: 2 },
  sheetTitle: { fontSize: 21, fontWeight: '700', letterSpacing: -0.3 },
  sheetCloseBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  bankItem: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 18, borderWidth: 1, marginBottom: 4 },
  bankItemName: { fontSize: 15, fontWeight: '600' },
  bankItemBalance: { fontSize: 12.5, marginTop: 2, fontVariant: ['tabular-nums'] },
  radioCircle: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  cashIcon: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  addBankBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 48, marginTop: 8 },
  addBankBtnText: { fontSize: 15, fontWeight: '600' },
});

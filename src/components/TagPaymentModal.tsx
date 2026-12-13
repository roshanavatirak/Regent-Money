import React, { useState, useMemo, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Pressable,
  ScrollView,
  TextInput,
  StyleSheet,
  Switch,
  Platform,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CATEGORIES,
  CATEGORY_GROUPS,
  CategoryDef,
  getCategory,
  searchCategories,
} from '../constants/categories';
import { CategoryIcon } from './CategoryIcon';
import { DateTimePickerSheet } from './DateTimePickerSheet';
import { tagLearningService } from '../services/tagLearningService';
import { usePeerStore, useBudgetStore, budgetCustomCategoriesOf, useBankStore } from '../store';
import { BankIcon } from './BankIcon';
import { getBankCode } from '../constants/bankBrand';
import { accountLabel, isCashAccount, type TransferAccount } from '../features/transfers/selfTransfer';
import type { Goal } from '../features/goals/services/goalPacingService';
import { GoalIcon } from '../features/goals/components/GoalIcon';
import {
  defaultGoalAmount,
  goalLinkTarget,
  offeredGoals,
  freeInAccount,
  type PaymentGoalLink,
} from '../features/goals/goalLink';
import { heldByPlace, placesOf } from '../features/goals/goalAccounts';

/** What the sheet needs to offer "Moved to / Came from" when Self transfer is picked. */
export interface TagTransferContext {
  /** All the user's accounts; the entry's own account is left out of the choices. */
  accounts: TransferAccount[];
  ownAccountId: string | null;
  /** Account already connected (a linked transfer being edited). */
  initialOtherId?: string | null;
  /** One line for a picked account: "Already saved in SBI…" / "₹5,000 will be added…". */
  describe?: (otherId: string) => string;
}

/** What the sheet needs to offer the goal pill (docs/plans/payment-to-goal.md). */
export interface TagGoalContext {
  goals: Goal[];
  /** The payment's own account: money in goes to its goals, money out comes off them. */
  ownAccountId: string | null;
  /** The payment's amount. */
  amount: number;
  /** The payment's link today (editing a tagged payment). */
  initial?: PaymentGoalLink | null;
  /** The payment's id, when saved (its own goal entry doesn't count against the free balance). */
  txnId?: string | null;
  /** False for a payment not saved yet: its account's balance doesn't include it. Default true. */
  counted?: boolean;
}

export interface TagExtra {
  /** Lent or Borrowed: the optional date it's expected back (YYYY-MM-DD) or null. */
  dueDate?: string | null;
  /** Self transfer: the other account (null = not connected). */
  transferAccountId?: string | null;
  /** Only when the sheet had a goal context: the goal link to save (null = none). */
  goal?: PaymentGoalLink | null;
}

interface TagPaymentModalProps {
  visible: boolean;
  onClose: () => void;
  selectedTag: string;
  /** `extra.dueDate`: Lent or Borrowed due date. `extra.transferAccountId`: Self transfer's other account. */
  onSelectTag: (tag: string, updatePayeeRule?: boolean, extra?: TagExtra) => void;
  merchantName?: string;
  /** "Always tag {merchant} as …" starts switched on (voice entry: a correction is remembered). */
  rememberByDefault?: boolean;
  /** Offer the other account for a self transfer, so both sides get connected. */
  transfer?: TagTransferContext;
  /** Offer "add to / take out of goal" when the account keeps a goal's money. */
  goal?: TagGoalContext;
  transactionType?: 'credit' | 'debit';
  isDark: boolean;
  colors: any;
}

const FOREST = '#0B3D2C';

/** Local YYYY-MM-DD (not toISOString, which shifts the day before 5:30 am in India). */
const toDateString = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dueLabel = (d: Date) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
/** "in 14 days", "tomorrow", "today". */
const dueIn = (d: Date) => {
  const today = new Date();
  const days = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
      new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) /
      86_400_000
  );
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
};
const LIME = '#B8F36B';

export const TagPaymentModal: React.FC<TagPaymentModalProps> = ({
  visible,
  onClose,
  selectedTag,
  onSelectTag,
  merchantName,
  rememberByDefault,
  transactionType = 'debit',
  isDark,
  colors,
  transfer,
  goal,
}) => {
  const insets = useSafeAreaInsets();

  const [current, setCurrent] = useState(selectedTag || 'miscellaneous');
  const [customTags, setCustomTags] = useState<string[]>(() => tagLearningService.getCustomTags());
  const [query, setQuery] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [errorText, setErrorText] = useState('');
  const [rememberForPayee, setRememberForPayee] = useState(false);
  // Optional: when a new loan (Lent or Borrowed) is expected back.
  const [dueDate, setDueDate] = useState<Date | null>(null);
  const [duePickerOpen, setDuePickerOpen] = useState(false);
  // Self transfer: the other account
  const [transferTo, setTransferTo] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  // Goal pill: the picked goal (null = not to a goal) and its amount
  const [goalPick, setGoalPick] = useState<string | null>(null);
  const [goalAmount, setGoalAmount] = useState(0);
  const [goalAmountText, setGoalAmountText] = useState<string | null>(null);
  // A goal that couldn't be picked: its account has nothing free for goals
  const [goalBlocked, setGoalBlocked] = useState<string | null>(null);
  const bankProfiles = useBankStore((s) => s.bankProfiles);

  // Categories made in Budgets. Tagging with one (its id, e.g. custom_haircut_…) is what makes
  // that budget count the payment.
  const budgetCustom = useBudgetStore((s) => s.customCategories);
  const budgets = useBudgetStore((s) => s.budgets);
  const budgetCats = useMemo(
    () =>
      budgetCustomCategoriesOf({ customCategories: budgetCustom, budgets })
        // The server keeps a payment's category to 40 characters; longer ids would be refused
        .filter((c) => c.id.length <= 40),
    [budgetCustom, budgets],
  );
  // A plain tag with the same name as a budget category would be a second "Haircut" tile
  const visibleCustomTags = useMemo(() => {
    const taken = new Set(budgetCats.map((c) => c.label.toLowerCase()));
    return customTags.filter((t) => !taken.has(t.toLowerCase()));
  }, [customTags, budgetCats]);

  // Tags can arrive from the user's other devices while the sheet is open
  useEffect(() => {
    if (!visible) return;
    return tagLearningService.onCustomTagsChanged(setCustomTags);
  }, [visible]);

  useEffect(() => {
    if (visible) {
      setCurrent(selectedTag || 'miscellaneous');
      setCustomTags(tagLearningService.getCustomTags());
      setQuery('');
      setIsCreating(false);
      setNewTag('');
      setErrorText('');
      setRememberForPayee(!!rememberByDefault);
      setDueDate(null);
      setTransferTo(transfer?.initialOtherId ?? null);
      setTransferOpen(false);
      setGoalPick(goal?.initial?.goalId ?? null);
      setGoalAmount(goal?.initial?.amount ?? 0);
      setGoalAmountText(null);
      setGoalBlocked(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, selectedTag]);

  const sheetBg = isDark ? colors.background : '#F3F6F4';
  const cardBg = colors.card;
  const line = isDark ? colors.border : '#DCE5E0';
  const ink = colors.text;
  const muted = colors.textSecondary;

  const currentCat = getCategory(current);
  const isSelected = (value: string) => getCategory(value).id === currentCat.id;

  const searchResults = useMemo(() => {
    if (!query.trim()) return null;
    const q = query.trim().toLowerCase();
    return {
      builtIn: searchCategories(query),
      budget: budgetCats.filter((c) => c.label.toLowerCase().includes(q)),
      custom: visibleCustomTags.filter((t) => t.toLowerCase().includes(q)),
    };
  }, [query, visibleCustomTags, budgetCats]);
  const resultCount = searchResults
    ? searchResults.builtIn.length + searchResults.budget.length + searchResults.custom.length
    : 0;

  const handleCreate = (name: string = newTag) => {
    const clean = name.trim();
    if (!clean) {
      setErrorText('Enter a name for your tag.');
      return;
    }
    if (clean.length < 2) {
      setErrorText('Use at least 2 characters.');
      return;
    }
    // Same name as a budget category: use that, so the budget counts this payment
    const budgetMatch = budgetCats.find((c) => c.label.toLowerCase() === clean.toLowerCase());
    if (budgetMatch) {
      setCurrent(budgetMatch.id);
    } else {
      const updated = tagLearningService.addCustomTag(clean);
      setCustomTags(updated);
      setCurrent(clean.toLowerCase());
    }
    setQuery('');
    setIsCreating(false);
    setNewTag('');
    setErrorText('');
  };

  const isNewLoanTag = current === 'peer_lent' || current === 'peer_borrowed';

  const handleConfirm = () => {
    if (current.startsWith('peer_') && merchantName) {
      usePeerStore.getState().findOrCreateContact(merchantName);
    }
    const due = isNewLoanTag && dueDate ? toDateString(dueDate) : null;
    const base: TagExtra | undefined = isNewLoanTag
      ? { dueDate: due }
      : isSelfTransfer && transfer
        ? { transferAccountId: transferTo }
        : undefined;
    const extra: TagExtra | undefined = goal ? { ...(base || {}), goal: goalLink } : base;
    onSelectTag(current, merchantName && current !== 'self_transfer' ? rememberForPayee : undefined, extra);
    onClose();
  };

  const isSelfTransfer = current === 'self_transfer';
  const transferChoices = (transfer?.accounts || []).filter((a) => a.id !== transfer?.ownAccountId);
  const showTransfer = isSelfTransfer && !!transfer && transferChoices.length > 0;
  const pickedAccount = transferChoices.find((a) => a.id === transferTo) || null;
  // A self transfer needs its other account before it can be tagged
  const needsAccount = showTransfer && !pickedAccount;

  // Goal pill: offered only when the account keeps a goal's money (goalLink.ts)
  const goalTarget = goal
    ? goalLinkTarget({ type: transactionType, ownAccountId: goal.ownAccountId, tag: current, transferTo: isSelfTransfer ? transferTo : null, goals: goal.goals })
    : null;
  const goalChoices = goal && goalTarget ? offeredGoals(goal.goals, goalTarget.accountId, goalTarget.direction) : [];
  const pickedGoal = goalChoices.find((g) => g.id === goalPick) || null;
  const goalAccount = goalTarget ? bankProfiles.find((b) => b.id === goalTarget.accountId) || null : null;
  /** What the goals kept in the account can still take: its balance once this payment is in, minus what they hold. */
  const goalFree = (() => {
    if (!goal || !goalTarget || goalTarget.direction !== 'add') return Infinity;
    const pay = Math.abs(goal.amount);
    const balance = Number(goalAccount?.currentBalance) || 0;
    // Its own account already has it unless it's new; the other account of a transfer gets it on save
    const pending = goalTarget.accountId === goal.ownAccountId ? (goal.counted === false ? pay : 0) : pay;
    return freeInAccount(goal.goals, goalTarget.accountId, balance + pending, goal.txnId);
  })();
  /** Most this payment can move: the payment, and what's free in the account; taking out, what the goal holds (plus this payment's own entry). */
  const goalMax = (g: Goal) => {
    if (!goal || !goalTarget) return 0;
    const pay = Math.abs(goal.amount);
    if (goalTarget.direction === 'add') return Math.min(pay, goalFree);
    // What the goal keeps in this account, not counting this payment's own entry
    return Math.min(pay, heldByPlace(g, placesOf(g), goal.txnId)[goalTarget.accountId] || 0);
  };
  const goalLink: PaymentGoalLink | null =
    pickedGoal && goalTarget && goalAmount > 0
      ? { goalId: pickedGoal.id, amount: Math.min(goalAmount, goalMax(pickedGoal)), direction: goalTarget.direction, accountId: goalTarget.accountId }
      : null;
  const pickGoal = (g: Goal) => {
    setGoalAmountText(null);
    setGoalBlocked(null);
    if (goalPick === g.id) {
      setGoalPick(null);
      return;
    }
    if (goalMax(g) <= 0) {
      setGoalBlocked(g.id);
      return;
    }
    setGoalPick(g.id);
    const keep = goal?.initial && goal.initial.goalId === g.id ? goal.initial.amount : 0;
    setGoalAmount(Math.min(keep || defaultGoalAmount(goal?.amount || 0, g, goalTarget?.direction || 'add'), goalMax(g)));
  };
  const commitGoalAmount = () => {
    if (goalAmountText === null || !pickedGoal) return;
    const n = Math.round(parseFloat(goalAmountText.replace(/[^0-9.]/g, '')) * 100) / 100;
    if (Number.isFinite(n) && n > 0) setGoalAmount(Math.min(n, goalMax(pickedGoal)));
    setGoalAmountText(null);
  };
  const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  // Only when it blocks: the account can't cover the whole payment for its goals
  const goalAccountName = goalAccount ? accountLabel(goalAccount as TransferAccount) : 'this account';
  const goalLimitText =
    goalTarget?.direction === 'add' && goal && (goalBlocked || pickedGoal) && goalFree < Math.abs(goal.amount)
      ? goalFree <= 0
        ? `Nothing free for goals in ${goalAccountName}`
        : `Only ${inr(goalFree)} free for goals in ${goalAccountName}`
      : null;

  const renderTile = (value: string, label: string) => {
    const selected = isSelected(value);
    return (
      <Pressable
        key={value}
        onPress={() => setCurrent(value)}
        style={styles.tile}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={label}
      >
        <CategoryIcon category={value} size={56} selected={selected} backgroundColor={sheetBg} />
        <Text
          numberOfLines={1}
          style={[
            styles.tileLabel,
            { color: selected ? ink : isDark ? 'rgba(234, 242, 238, 0.82)' : '#26332D' },
            selected && { fontWeight: '700' },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const renderBuiltIn = (cats: CategoryDef[]) => (
    <View style={styles.grid}>{cats.map((c) => renderTile(c.id, c.label))}</View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />

        <View style={[styles.sheet, { backgroundColor: sheetBg }]}>
          <View style={[styles.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#C9D4CE' }]} />

          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: ink }]}>Tag this payment</Text>
              {merchantName ? (
                <View style={styles.payeeRow}>
                  <View style={[styles.payeeAvatar, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E9EFEB' }]}>
                    <Text style={{ color: isDark ? LIME : FOREST, fontSize: 12, fontWeight: '700' }}>
                      {merchantName.trim().charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <Text style={{ color: muted, fontSize: 14 }} numberOfLines={1}>
                    {transactionType === 'credit' ? 'Received from' : 'Paid to'}{' '}
                    <Text style={{ color: ink, fontWeight: '700' }}>{merchantName}</Text>
                  </Text>
                </View>
              ) : null}
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: cardBg, borderColor: line }]}
              accessibilityLabel="Close"
            >
              <Feather name="x" size={18} color={ink} />
            </TouchableOpacity>
          </View>

          {/* Search */}
          <View style={[styles.search, { backgroundColor: cardBg, borderColor: line }]}>
            <Feather name="search" size={17} color={muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search tags"
              placeholderTextColor={muted}
              style={[styles.searchInput, { color: ink }]}
              autoCorrect={false}
              accessibilityLabel="Search tags"
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
                <Feather name="x-circle" size={16} color={muted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 16 }}
          >
            {searchResults ? (
              <>
                {resultCount === 0 ? (
                  <Text style={[styles.emptyText, { color: muted }]}>
                    No tag called "{query.trim()}". Create it below.
                  </Text>
                ) : (
                  <>
                    <Text style={[styles.groupTitle, { color: muted }]}>Results</Text>
                    <View style={styles.grid}>
                      {searchResults.builtIn.map((c) => renderTile(c.id, c.label))}
                      {searchResults.budget.map((c) => renderTile(c.id, c.label))}
                      {searchResults.custom.map((t) => renderTile(t.toLowerCase(), getCategory(t).label))}
                    </View>
                  </>
                )}
              </>
            ) : (
              <>
                {CATEGORY_GROUPS.map((g) => (
                  <View key={g.id}>
                    <Text style={[styles.groupTitle, { color: muted }]}>{g.label}</Text>
                    {renderBuiltIn(CATEGORIES.filter((c) => c.group === g.id && !c.id.startsWith('peer_')))}
                  </View>
                ))}

                {/* Friends & Lending (Direction-Aware: 2 contextual options) - Placed above Your tags */}
                <View style={styles.peerSection}>
                  <Text style={[styles.groupTitle, { color: muted, paddingTop: 16, paddingBottom: 2 }]}>
                    Friends & lending
                  </Text>
                  <Text style={[styles.peerPromptText, { color: muted }]}>
                    {transactionType === 'credit'
                      ? 'Did a friend repay you, or did you borrow this?'
                      : 'Did you lend money to a friend, or repay a debt?'}
                  </Text>
                  <View style={styles.grid}>
                    {transactionType === 'credit' ? (
                      <>
                        {renderTile('peer_lent_repaid', 'Friend repaid')}
                        {renderTile('peer_borrowed', 'Borrowed')}
                      </>
                    ) : (
                      <>
                        {renderTile('peer_lent', 'Lent to friend')}
                        {renderTile('peer_borrow_repaid', 'Repaid friend')}
                      </>
                    )}
                  </View>

                  {/* Lent or Borrowed: an optional expected-back date, right under the tag. */}
                  {isNewLoanTag ? (
                    <Pressable
                      onPress={() => setDuePickerOpen(true)}
                      style={({ pressed }) => [
                        styles.dueField,
                        dueDate
                          ? { backgroundColor: cardBg, borderColor: isDark ? 'rgba(184,243,107,0.35)' : '#CFE3D6', borderStyle: 'solid' }
                          : { backgroundColor: 'transparent', borderColor: isDark ? 'rgba(255,255,255,0.18)' : '#C9D4CE', borderStyle: 'dashed' },
                        pressed && { transform: [{ scale: 0.99 }], opacity: 0.9 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={dueDate ? `Expected back ${dueLabel(dueDate)}. Change` : 'Add expected back date'}
                    >
                      {/* Date badge: day over month when set, a calendar when not */}
                      <View style={[styles.dueBadge, { backgroundColor: dueDate ? (isDark ? LIME : FOREST) : isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8' }]}>
                        {dueDate ? (
                          <>
                            <Text style={[styles.dueBadgeDay, { color: isDark ? FOREST : LIME }]}>{dueDate.getDate()}</Text>
                            <Text style={[styles.dueBadgeMonth, { color: isDark ? FOREST : '#D9E7DF' }]}>
                              {dueDate.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase()}
                            </Text>
                          </>
                        ) : (
                          <Feather name="calendar" size={18} color={isDark ? LIME : FOREST} />
                        )}
                      </View>

                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.dueTitle, { color: dueDate ? muted : ink }]}>
                          {current === 'peer_lent' ? 'Expected back' : 'You’ll pay it back'}
                        </Text>
                        <Text style={[styles.dueValue, { color: dueDate ? ink : muted }]} numberOfLines={1}>
                          {dueDate ? `${dueLabel(dueDate)} · ${dueIn(dueDate)}` : 'Add a date (optional)'}
                        </Text>
                      </View>

                      {dueDate ? (
                        <Pressable
                          onPress={() => setDueDate(null)}
                          hitSlop={8}
                          style={[styles.dueClear, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EDF2EF' }]}
                          accessibilityRole="button"
                          accessibilityLabel="Remove date"
                        >
                          <Feather name="x" size={14} color={ink} />
                        </Pressable>
                      ) : (
                        <View style={[styles.dueClear, { backgroundColor: isDark ? LIME : FOREST }]}>
                          <Feather name="plus" size={14} color={isDark ? FOREST : LIME} />
                        </View>
                      )}
                    </Pressable>
                  ) : null}
                </View>

                <Text style={[styles.groupTitle, { color: muted }]}>Your tags</Text>
                <View style={styles.grid}>
                  {budgetCats.map((c) => renderTile(c.id, c.label))}
                  {visibleCustomTags.map((t) => renderTile(t.toLowerCase(), getCategory(t).label))}
                  {renderTile('miscellaneous', 'Misc')}
                  <Pressable
                    onPress={() => {
                      setIsCreating((v) => !v);
                      setErrorText('');
                    }}
                    style={styles.tile}
                    accessibilityRole="button"
                    accessibilityLabel="Create a new tag"
                  >
                    <View
                      style={[
                        styles.newTile,
                        { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' },
                        isCreating && { backgroundColor: isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8' },
                      ]}
                    >
                      <Feather name={isCreating ? 'minus' : 'plus'} size={22} color={isDark ? LIME : FOREST} />
                    </View>
                    <Text style={[styles.tileLabel, { color: isDark ? 'rgba(234, 242, 238, 0.82)' : '#26332D' }]}>
                      New tag
                    </Text>
                  </Pressable>
                </View>
              </>
            )}

            {/* Create a tag */}
            {(isCreating || (searchResults && resultCount === 0)) && (
              <View style={{ paddingHorizontal: 16, marginTop: 8 }}>
                <View
                  style={[
                    styles.createBox,
                    { backgroundColor: cardBg, borderColor: errorText ? '#E03131' : line },
                  ]}
                >
                  <TextInput
                    value={newTag}
                    onChangeText={(t) => {
                      setErrorText('');
                      setNewTag(t);
                    }}
                    placeholder={searchResults ? `Create "${query.trim()}"` : 'Name your tag, like Pet care'}
                    placeholderTextColor={muted}
                    style={[styles.createInput, { color: ink }]}
                    autoFocus={isCreating}
                    returnKeyType="done"
                    onSubmitEditing={() => handleCreate(newTag.trim() || query.trim())}
                    accessibilityLabel="New tag name"
                  />
                  <TouchableOpacity
                    onPress={() => handleCreate(newTag.trim() || query.trim())}
                    style={[styles.createBtn, { backgroundColor: isDark ? LIME : FOREST }]}
                    activeOpacity={0.85}
                  >
                    <Text style={{ color: isDark ? FOREST : '#FFFFFF', fontSize: 13, fontWeight: '700' }}>Create</Text>
                  </TouchableOpacity>
                </View>
                {errorText ? <Text style={styles.errorText}>{errorText}</Text> : null}
              </View>
            )}

            {/* Remember for this payee (not for a self transfer: the "payee" is the user's own account) */}
            {merchantName && !isSelfTransfer ? (
              <View style={[styles.rememberCard, { backgroundColor: cardBg, borderColor: line }]}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={{ color: ink, fontSize: 14, fontWeight: '700' }} numberOfLines={2}>
                    Always tag {merchantName} as {currentCat.label}
                  </Text>
                  <Text style={{ color: muted, fontSize: 12, marginTop: 2, lineHeight: 17 }}>
                    Future payments to {merchantName} get this tag automatically
                  </Text>
                </View>
                <Switch
                  value={rememberForPayee}
                  onValueChange={setRememberForPayee}
                  trackColor={{ false: isDark ? '#3A3A3C' : '#D1D5DB', true: '#16A34A' }}
                  thumbColor="#FFFFFF"
                  ios_backgroundColor={isDark ? '#3A3A3C' : '#D1D5DB'}
                />
              </View>
            ) : null}
          </ScrollView>

          {/* Confirm */}
          <View
            style={[
              styles.footer,
              { borderTopColor: line, paddingBottom: Math.max(insets.bottom, 12) + 4 },
            ]}
          >
            {/* Self transfer: which of your accounts, so both sides get connected */}
            {showTransfer ? (
              <View style={styles.transferBox}>
                <Text style={[styles.transferTitle, { color: muted }]}>
                  {transactionType === 'credit' ? 'Came from' : 'Moved to'}
                </Text>
                <Pressable
                  onPress={() => setTransferOpen((v) => !v)}
                  style={[styles.transferField, { backgroundColor: cardBg, borderColor: transferOpen ? (isDark ? LIME : FOREST) : line }]}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: transferOpen }}
                  accessibilityLabel={`${transactionType === 'credit' ? 'Came from' : 'Moved to'}: ${pickedAccount ? accountLabel(pickedAccount) : 'select an account'}`}
                >
                  {pickedAccount ? (
                    <BankIcon code={isCashAccount(pickedAccount) ? 'CASH' : getBankCode(pickedAccount.bankName)} name={pickedAccount.bankName} size={28} />
                  ) : (
                    <View style={[styles.transferEmpty, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]}>
                      <Feather name="credit-card" size={13} color={muted} />
                    </View>
                  )}
                  <Text style={[styles.transferFieldText, { color: pickedAccount ? ink : muted }]} numberOfLines={1}>
                    {pickedAccount ? accountLabel(pickedAccount) : 'Select an account'}
                  </Text>
                  <Feather name={transferOpen ? 'chevron-up' : 'chevron-down'} size={18} color={muted} />
                </Pressable>

                {transferOpen ? (
                  <View style={[styles.transferList, { backgroundColor: cardBg, borderColor: line }]}>
                    <ScrollView style={{ maxHeight: 196 }} nestedScrollEnabled>
                      {transferChoices.map((a, i) => {
                        const on = transferTo === a.id;
                        const cash = isCashAccount(a);
                        return (
                          <Pressable
                            key={a.id}
                            onPress={() => {
                              setTransferTo(a.id);
                              setTransferOpen(false);
                            }}
                            style={({ pressed }) => [
                              styles.transferOption,
                              i < transferChoices.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line },
                              pressed && { opacity: 0.6 },
                            ]}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: on }}
                          >
                            <BankIcon code={cash ? 'CASH' : getBankCode(a.bankName)} name={a.bankName} size={28} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={[styles.transferOptionName, { color: ink }]} numberOfLines={1}>{cash ? 'Cash' : a.bankName}</Text>
                              <Text style={[styles.transferOptionSub, { color: muted }]} numberOfLines={1}>
                                {cash ? 'Cash in hand' : `${a.accountType || 'Savings'} ending ${a.accountNumberSuffix || ''}`}
                              </Text>
                            </View>
                            {on ? <Feather name="check" size={18} color={isDark ? LIME : FOREST} /> : null}
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : (
                  <Text style={[styles.transferNote, { color: transferTo ? (isDark ? LIME : '#0B6B3A') : muted }]} numberOfLines={2}>
                    {transferTo
                      ? transfer?.describe?.(transferTo) || 'Both sides will be connected.'
                      : 'Select the account to connect both sides.'}
                  </Text>
                )}
              </View>
            ) : null}
            {/* Goal pill: one per goal kept in the account; tap to pick, tap the amount to change it */}
            {goalChoices.length > 0 ? (
              <View style={styles.goalList}>
                {goalChoices.map((g) => {
                  const on = pickedGoal?.id === g.id;
                  const take = goalTarget?.direction === 'take';
                  const editing = on && goalAmountText !== null;
                  return (
                    <Pressable
                      key={g.id}
                      onPress={() => pickGoal(g)}
                      style={({ pressed }) => [
                        styles.goalPill,
                        { backgroundColor: cardBg, borderColor: on ? (isDark ? LIME : FOREST) : line },
                        pressed && { opacity: 0.85 },
                      ]}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${take ? 'Take out of' : 'Add to'} ${g.name}`}
                    >
                      <View style={[styles.goalIcon, { backgroundColor: isDark ? LIME : FOREST }]}>
                        <GoalIcon category={g.category} size={19} tone={isDark ? 'lime' : 'forest'} />
                      </View>
                      <Text style={[styles.goalName, { color: ink }]} numberOfLines={1}>
                        {g.name}
                      </Text>
                      {on ? (
                        editing ? (
                          <TextInput
                            value={goalAmountText ?? ''}
                            onChangeText={setGoalAmountText}
                            onBlur={commitGoalAmount}
                            onSubmitEditing={commitGoalAmount}
                            keyboardType="decimal-pad"
                            returnKeyType="done"
                            autoFocus
                            selectTextOnFocus
                            style={[styles.goalAmountInput, { color: ink, borderColor: line }]}
                            accessibilityLabel="Amount for the goal"
                          />
                        ) : (
                          <Pressable
                            onPress={() => setGoalAmountText(String(goalLink?.amount ?? goalAmount))}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Amount ${inr(goalLink?.amount ?? goalAmount)}. Change`}
                          >
                            <Text style={[styles.goalAmount, { color: take ? '#C92A2A' : isDark ? LIME : '#16753F' }]}>
                              {take ? '−' : '+'}
                              {inr(goalLink?.amount ?? goalAmount)}
                            </Text>
                          </Pressable>
                        )
                      ) : null}
                      {on ? (
                        <View style={[styles.goalTick, { backgroundColor: LIME }]}>
                          <Feather name="check" size={14} color={FOREST} />
                        </View>
                      ) : (
                        <View style={[styles.goalTick, styles.goalTickOff, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]} />
                      )}
                    </Pressable>
                  );
                })}
                {goalLimitText ? <Text style={[styles.goalLimit, { color: isDark ? '#FFA8A8' : '#E03131' }]}>{goalLimitText}</Text> : null}
              </View>
            ) : null}
            <TouchableOpacity
              style={[
                styles.primaryBtn,
                { backgroundColor: needsAccount ? (isDark ? 'rgba(255,255,255,0.12)' : '#C9D4CE') : isDark ? LIME : FOREST },
              ]}
              onPress={handleConfirm}
              disabled={needsAccount}
              activeOpacity={0.85}
              accessibilityState={{ disabled: needsAccount }}
            >
              <Text style={[styles.primaryBtnText, { color: needsAccount ? (isDark ? 'rgba(255,255,255,0.45)' : '#7B9488') : isDark ? FOREST : LIME }]}>
                Tag as {currentCat.label}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
      <DateTimePickerSheet
        visible={duePickerOpen}
        mode="date"
        title="Expected back"
        confirmLabel="Use this date"
        value={dueDate ?? new Date(Date.now() + 14 * 86_400_000)}
        minimumDate={new Date()}
        onClose={() => setDuePickerOpen(false)}
        onConfirm={(d) => {
          setDueDate(d);
          setDuePickerOpen(false);
        }}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(7, 17, 13, 0.55)',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '90%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  grabber: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginTop: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  payeeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  payeeAvatar: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    marginHorizontal: 20,
    marginTop: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  groupTitle: {
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 12,
  },
  peerSection: {
    marginBottom: 6,
  },
  peerPromptText: {
    fontSize: 12,
    paddingHorizontal: 22,
    paddingBottom: 12,
    lineHeight: 16,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    rowGap: 16,
  },
  tile: {
    width: '25%',
    alignItems: 'center',
    gap: 8,
    paddingTop: 6,
  },
  tileLabel: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 2,
  },
  newTile: {
    width: 56,
    height: 56,
    borderRadius: 18,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 24,
    paddingTop: 28,
  },
  createBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 6,
    height: 52,
  },
  createInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  createBtn: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    color: '#E03131',
    fontSize: 12,
    marginTop: 6,
    paddingHorizontal: 4,
    fontWeight: '600',
  },
  // Inset from the sheet edges, lined up with the section titles and tag tiles.
  dueField: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, borderWidth: 1.5, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10, marginTop: 14, marginHorizontal: 20 },
  dueBadge: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dueBadgeDay: { fontSize: 18, fontWeight: '800', lineHeight: 20 },
  dueBadgeMonth: { fontSize: 10, fontWeight: '700', letterSpacing: 0.8, marginTop: 1 },
  dueTitle: { fontSize: 12, fontWeight: '600' },
  dueValue: { fontSize: 15, fontWeight: '700', marginTop: 2 },
  dueClear: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  rememberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 22,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  transferBox: { marginBottom: 12 },
  transferTitle: { fontSize: 13, fontWeight: '700', marginBottom: 8 },
  transferField: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12 },
  transferEmpty: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  transferFieldText: { flex: 1, fontSize: 15, fontWeight: '600' },
  transferList: { marginTop: 6, borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  transferOption: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  transferOptionName: { fontSize: 14, fontWeight: '600' },
  transferOptionSub: { fontSize: 12, marginTop: 1 },
  transferNote: { fontSize: 12, fontWeight: '600', marginTop: 8 },
  goalList: { gap: 8, marginBottom: 12 },
  goalPill: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, borderRadius: 26, borderWidth: 1, paddingLeft: 8, paddingRight: 10 },
  goalIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  goalName: { flex: 1, fontSize: 15, fontWeight: '600' },
  goalAmount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  goalAmountInput: {
    minWidth: 84,
    height: 34,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 0,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'right',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  goalTick: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  goalTickOff: { borderWidth: 1.5, borderStyle: 'dashed' },
  goalLimit: { fontSize: 12, fontWeight: '600', paddingHorizontal: 4 },
  primaryBtn: {
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
});

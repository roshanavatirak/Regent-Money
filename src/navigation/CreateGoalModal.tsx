import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useGoalAccounts } from '../features/goals/useGoalAccounts';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, useGoalsStore } from '../store';
import { banksThenCash } from '../services/cashService';
import {
  GOAL_CATEGORIES,
  GoalCategoryOption,
  getStrategyRecommendation,
  calculateRequiredMonthly,
  calculateRequiredMonths,
  goalService,
  formatIndianCompactAmount,
} from '../services/goalService';
import {
  getBankAllocationSummary,
  validateBankDeposit,
} from '../features/goals/services/goalBankAllocationService';
import {
  formatIndianFullRupees,
  formatIndianCompactRupees,
} from '../features/goals/services/goalNudgeTemplates';
import { BankIcon } from '../components/BankIcon';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import * as Font from 'expo-font';
import { shortBankName } from '../features/goals/components/ticketParts';
import { GoalIcon } from '../features/goals/components/GoalIcon';
import { DateTimePickerSheet } from '../components/DateTimePickerSheet';
import { finishMonth, savingMonthsUntil } from '../features/goals/milestones';
import { NOT_LINKED, normalizePlaces } from '../features/goals/goalAccounts';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Categories grouped the way people think about them. */
const CATEGORY_GROUPS = [
  { title: 'BIG BUYS', ids: ['bike', 'car', 'home', 'gadget', 'gold'] },
  { title: 'LIFE', ids: ['travel', 'wedding', 'education', 'business'] },
  { title: 'SAFETY NET', ids: ['wealth_stash', 'emergency', 'fire', 'custom'] },
];

/** "AUG 2027" — when a goal of this kind usually lands, counted from this month. */
const arrivalFor = (months: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() + Math.max(1, months));
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};


/** "Dec 2027" — the month a goal lands, this many months from now. */
const arrivalLabel = (months: number) => {
  const d = finishMonth(Math.max(1, months));
  const m = MONTHS[d.getMonth()];
  return `${m[0]}${m.slice(1).toLowerCase()} ${d.getFullYear()}`;
};

/** "BoB ••6002" */
const bankLabel = (b: { bankName?: string; accountNumberSuffix?: string }) =>
  `${shortBankName(b.bankName || 'Bank')}${b.accountNumberSuffix ? ` ••${b.accountNumberSuffix}` : ''}`;

/** A slider you can tap or drag along. */
const PlanTrack: React.FC<{
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  lo: string;
  hi: string;
  fill: string;
  base: string;
  muted: string;
}> = ({ value, min, max, step, onChange, lo, hi, fill, base, muted }) => {
  const [w, setW] = useState(0);
  const pct = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const setAt = (x: number) => {
    if (!w) return;
    const r = Math.min(1, Math.max(0, (x - 14) / Math.max(1, w - 28)));
    const v = Math.round((min + r * (max - min)) / step) * step;
    if (v !== value) onChange(Math.min(max, Math.max(min, v)));
  };
  return (
    <View style={{ marginTop: 26, marginHorizontal: 6 }}>
      <View
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        style={trackStyles.hit}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => setAt(e.nativeEvent.locationX)}
        onResponderMove={(e) => setAt(e.nativeEvent.locationX)}
        accessibilityRole="adjustable"
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={[trackStyles.base, { backgroundColor: base }]} />
          <View style={[trackStyles.base, { backgroundColor: fill, width: 14 + pct * Math.max(0, w - 28) }]} />
          <View style={[trackStyles.knob, { left: pct * Math.max(0, w - 28), borderColor: fill }]} />
        </View>
      </View>
      <View style={trackStyles.ends}>
        <Text style={[trackStyles.end, { color: muted }]}>{lo}</Text>
        <Text style={[trackStyles.end, { color: muted }]}>{hi}</Text>
      </View>
    </View>
  );
};

const trackStyles = StyleSheet.create({
  hit: { height: 44 },
  base: { position: 'absolute', left: 0, right: 0, top: 20, height: 4, borderRadius: 2 },
  knob: { position: 'absolute', top: 8, width: 28, height: 28, borderRadius: 14, borderWidth: 3, backgroundColor: LIME },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  end: { fontSize: 12 },
});

interface CreateGoalModalProps {
  visible: boolean;
  onClose: () => void;
  onGoalCreated?: () => void;
  /** Open on this category's amount step instead of the category list. */
  startCategoryId?: string;
}

export const CreateGoalModal: React.FC<CreateGoalModalProps> = ({
  visible,
  onClose,
  onGoalCreated,
  startCategoryId,
}) => {
  const { colors, isDark } = useTheme();
  const { height: windowHeight } = useWindowDimensions();

  // Wizard step state: 1 (Category) -> 2 (Target & Initial) -> 3 (Timeline & Strategy)
  // Opened from a starter: begin on that category's amount step.
  const startCat = startCategoryId ? GOAL_CATEGORIES.find((c) => c.id === startCategoryId) : undefined;
  const firstCat = startCat ?? GOAL_CATEGORIES[0];
  const [step, setStep] = useState<1 | 2 | 3>(startCat ? 2 : 1);

  // Selected Category
  const [selectedCat, setSelectedCat] = useState<GoalCategoryOption>(firstCat);

  // Form states
  const [name, setName] = useState(firstCat.defaultTitle);
  const [targetAmount, setTargetAmount] = useState(firstCat.defaultAmount.toString());
  const [currentAmount, setCurrentAmount] = useState('0');
  const [targetMonths, setTargetMonths] = useState(firstCat.typicalMonths);
  const [monthlyContribution, setMonthlyContribution] = useState('');
  const [solverMode, setSolverMode] = useState<'by_date' | 'by_monthly'>(firstCat.id === 'wealth_stash' ? 'by_monthly' : 'by_date');
  const [priority] = useState<'high' | 'medium' | 'low'>('medium');
  const [bankOpen, setBankOpen] = useState(false);
  // An exact day picked on the calendar; null when the slider or quick picks set the month.
  const [pickedDate, setPickedDate] = useState<Date | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const setMonths = (m: number) => {
    setPickedDate(null);
    setTargetMonths(m);
  };
  // Where the money is kept: one or more accounts and/or 'none'. [] = not linked.
  // The amount already saved is in the first one.
  const [selectedPlaces, setSelectedPlaces] = useState<string[] | null>(null);
  const places = selectedPlaces ?? [];
  const togglePlace = (id: string) =>
    setSelectedPlaces((cur) => {
      const list = cur ?? [];
      return list.includes(id) ? list.filter((p) => p !== id) : [...list, id];
    });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const scrollViewRef = useRef<ScrollView>(null);

  // Bank Profiles & Goals for envelope accounting
  const allProfiles = useGoalAccounts();
  // Bank accounts first, then the cash wallet; the first one is picked for a new goal.
  const bankProfiles = useMemo(() => banksThenCash(allProfiles), [allProfiles]);
  const allGoals = useGoalsStore((state) => state.goals);

  // Auto-select first bank account if available and none selected
  useEffect(() => {
    if (selectedPlaces === null && bankProfiles && bankProfiles.length > 0) {
      setSelectedPlaces([bankProfiles[0].id]);
    }
  }, [bankProfiles]);

  // Category selection handler
  const handleSelectCategory = (cat: GoalCategoryOption) => {
    setPickedDate(null);
    setMonthlyContribution('');
    setSelectedCat(cat);
    setName(cat.defaultTitle);
    setTargetAmount(cat.defaultAmount.toString());
    setTargetMonths(cat.typicalMonths);
    if (cat.id === 'wealth_stash') {
      setSolverMode('by_monthly');
    }
  };

  const parsedTarget = Math.max(1000, parseFloat(targetAmount) || 0);
  const parsedCurrent = Math.max(0, parseFloat(currentAmount) || 0);

  // Selected bank and allocation validation
  const selectedBank = useMemo(() => {
    return bankProfiles.find((b) => b.id === places[0]);
  }, [bankProfiles, places]);
  const placeBanks = places.map((p) => bankProfiles.find((b) => b.id === p)).filter(Boolean) as typeof bankProfiles;
  // "BOB ••6002 + Cash", "Not linked"
  const placesTitle = places.length === 0
    ? 'Not linked'
    : places.map((p) => (p === NOT_LINKED ? 'Not linked' : (() => { const b = bankProfiles.find((x) => x.id === p); return b ? (places.length > 1 ? shortBankName(b.bankName || 'Bank') : bankLabel(b)) : 'Account'; })())).join(' + ');

  const bankValidation = useMemo(() => {
    if (!selectedBank) return { valid: true, maxAllowed: Infinity };
    return validateBankDeposit(selectedBank, allGoals, parsedCurrent);
  }, [selectedBank, allGoals, parsedCurrent]);

  // Investment strategy recommendation based on months and category
  const strategy = useMemo(() => {
    return getStrategyRecommendation(targetMonths, selectedCat.id);
  }, [targetMonths, selectedCat.id]);

  // Solved monthly requirement when solverMode === 'by_date'
  const solvedMonthly = useMemo(() => {
    return calculateRequiredMonthly(parsedTarget, parsedCurrent, targetMonths, strategy.expectedReturn);
  }, [parsedTarget, parsedCurrent, targetMonths, strategy.expectedReturn]);

  // Solved duration when solverMode === 'by_monthly'
  const parsedMonthly = Math.max(100, parseFloat(monthlyContribution) || solvedMonthly);
  const solvedMonths = useMemo(() => {
    return calculateRequiredMonths(parsedTarget, parsedCurrent, parsedMonthly, strategy.expectedReturn);
  }, [parsedTarget, parsedCurrent, parsedMonthly, strategy.expectedReturn]);

  const effectiveMonths = solverMode === 'by_date' ? targetMonths : solvedMonths;
  const effectiveMonthly = solverMode === 'by_date' ? solvedMonthly : parsedMonthly;

  // The sheet stays mounted between goals: clear what was picked for the last one.
  const closeSheet = () => {
    setPickedDate(null);
    setMonthlyContribution('');
    setBankOpen(false);
    setStep(1);
    onClose();
  };

  const handleSave = async () => {
    if (!name.trim() || parsedTarget <= 0) return;
    if (!bankValidation.valid) {
      alert(bankValidation.errorMessage || 'Initial savings exceeds available balance in the linked bank account.');
      return;
    }
    setIsSubmitting(true);
    try {
      const targetDate =
        solverMode === 'by_date' && pickedDate
          ? pickedDate.getTime()
          : (() => {
              const f = finishMonth(Math.max(1, effectiveMonths));
              return new Date(f.getFullYear(), f.getMonth(), Math.min(new Date().getDate(), 28), 12).getTime();
            })();
      await goalService.createGoal({
        name: name.trim(),
        category: selectedCat.id,
        targetAmount: parsedTarget,
        currentAmount: parsedCurrent,
        monthlyContribution: effectiveMonthly,
        expectedReturnRate: strategy.expectedReturn,
        targetDate,
        priority,
        color: selectedCat.color,
        icon: selectedCat.icon,
        isMilestoneBased: selectedCat.id === 'wealth_stash',
        milestoneStep: 1,
        keptIn: normalizePlaces(places),
      });

      // Reset & Close
      closeSheet();
      if (onGoalCreated) onGoalCreated();
    } catch (e: any) {
      alert('Failed to create goal: ' + (e?.message || e));
    } finally {
      setIsSubmitting(false);
    }
  };

  const addQuickTarget = (extra: number) => {
    const cur = parseFloat(targetAmount) || 0;
    setTargetAmount((cur + extra).toString());
  };

  const isStash = selectedCat.id === 'wealth_stash';
  // The date slider runs to 5 years, or further when the calendar picked a later day.
  const dateMax = Math.max(60, Math.ceil(targetMonths / 12) * 12);
  const monthlyMax = Math.max(5000, Math.ceil(parsedTarget / 3 / 500) * 500, Math.ceil(parsedMonthly / 500) * 500);
  const monthlyChoices = Array.from(
    new Set([24, 12, 6, 3].map((n) => Math.max(1000, Math.round(parsedTarget / n / 1000) * 1000))),
  );

  // Standard Theme Colors
  const bgModal = colors.card;
  const cardBg = isDark ? colors.background : colors.buttonSecondaryBackground;
  const borderColor = colors.border;
  const textColor = colors.text;
  const subTextColor = colors.textSecondary;
  const accent = isDark ? LIME : FOREST;
  const accentFg = isDark ? FOREST : LIME;
  const displayFont = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const display = { fontFamily: displayFont, fontWeight: displayFont ? undefined : ('800' as const) };

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={closeSheet}>
      <View style={styles.modalOverlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={closeSheet} />
        <View style={styles.keyboardAvoidingWrap}>
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: bgModal,
                borderColor,
                maxHeight: windowHeight * 0.9,
              },
            ]}
          >
            {/* Header */}
            <View style={styles.modalHeader}>
              <View>
                <Text style={[styles.modalTitle, { color: textColor }]}>
                  {step === 1 && 'Where to?'}
                  {step === 2 && (selectedCat.id === 'wealth_stash' ? 'First milestone?' : 'How much?')}
                  {step === 3 && 'By when?'}
                </Text>
              </View>
              <TouchableOpacity onPress={closeSheet} style={[styles.closeBtn, { backgroundColor: cardBg }]} activeOpacity={0.7}>
                <Ionicons name="close" size={17} color={textColor} />
              </TouchableOpacity>
            </View>

            {/* Segmented Stepper */}
            <View style={styles.stepperContainer}>
              {[1, 2, 3].map((stepIdx) => {
                const isActive = step === stepIdx;
                const isPassed = step > stepIdx;
                return (
                  <View
                    key={stepIdx}
                    style={[
                      styles.stepperSegment,
                      {
                        backgroundColor: isPassed || isActive ? accent : (isDark ? 'rgba(255,255,255,0.08)' : '#DCE5E0'),
                        opacity: isPassed ? 0.6 : 1,
                      },
                    ]}
                  />
                );
              })}
            </View>

            <KeyboardAwareScrollView 
              ref={scrollViewRef as any}
              bottomOffset={24}
              style={styles.scrollBody}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 24 }}
            >
            {/* STEP 1: CATEGORY SELECTION */}
            {step === 1 && (
              <View style={styles.stepContainer}>
                {CATEGORY_GROUPS.map((group) => (
                  <View key={group.title} style={{ marginBottom: 16 }}>
                    <Text style={[styles.groupTitle, { color: subTextColor }]}>{group.title}</Text>
                    <View style={styles.chipWrap}>
                      {group.ids.map((id) => {
                        const cat = GOAL_CATEGORIES.find((c) => c.id === id);
                        if (!cat) return null;
                        const on = selectedCat.id === cat.id;
                        return (
                          <TouchableOpacity
                            key={cat.id}
                            activeOpacity={0.8}
                            onPress={() => handleSelectCategory(cat)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                            style={[
                              styles.catChip,
                              on
                                ? { backgroundColor: accent, borderColor: accent }
                                : { backgroundColor: isDark ? colors.background : '#FFFFFF', borderColor: isDark ? colors.border : '#E1E9E4' },
                            ]}
                          >
                            <GoalIcon category={cat.id} size={18} tone={on ? (isDark ? 'lime' : 'forest') : 'plain'} />
                            <Text style={[styles.catChipText, { color: on ? accentFg : textColor }, on && { fontWeight: '700' }]}>
                              {cat.id === 'wealth_stash' ? 'Freedom Stash' : cat.name.split(' /')[0].split(' &')[0]}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                ))}

                {/* The ticket prints as you choose */}
                <View style={styles.previewTicket}>
                  <View style={{ flex: 1, padding: 14, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.previewRoute}>TODAY</Text>
                      <View style={{ width: 22, height: 1.4, backgroundColor: '#B5CEC1' }} />
                      <Ionicons name="chevron-forward" size={10} color="#B5CEC1" style={{ marginLeft: -6 }} />
                      <Text style={styles.previewRoute}>
                        {selectedCat.id === 'wealth_stash'
                          ? 'OPEN-ENDED'
                          : arrivalFor(selectedCat.typicalMonths)}
                      </Text>
                    </View>
                    <Text style={styles.previewName} numberOfLines={1}>{selectedCat.name}</Text>
                  </View>
                  <View style={styles.previewTear} />
                  <View style={styles.previewStub}>
                    <Text style={styles.previewKey}>Usually</Text>
                    <Text style={styles.previewAmt}>~{formatIndianCompactAmount(selectedCat.defaultAmount)}</Text>
                  </View>
                </View>
              </View>
            )}

            {/* STEP 2: HOW MUCH */}
            {step === 2 && (
              <View style={styles.stepContainer}>
                <View style={{ alignItems: 'center', marginTop: 18 }}>
                  <View style={[styles.namePill, { backgroundColor: cardBg }]}>
                    <GoalIcon category={selectedCat.id} size={16} />
                    <TextInput
                      style={[styles.nameInput, { color: textColor }]}
                      value={name}
                      onChangeText={setName}
                      placeholder="Name your goal"
                      placeholderTextColor={subTextColor}
                      maxLength={40}
                    />
                    <Ionicons name="pencil" size={12} color={subTextColor} />
                  </View>

                  <View style={styles.bigAmountRow}>
                    <Text style={[styles.bigAmount, { color: textColor }, display]}>₹</Text>
                    <TextInput
                      style={[styles.bigAmount, styles.bigAmountInput, { color: textColor }, display]}
                      value={targetAmount ? Number(targetAmount).toLocaleString('en-IN') : ''}
                      onChangeText={(t) => setTargetAmount(t.replace(/[^0-9]/g, '').slice(0, 10))}
                      keyboardType="number-pad"
                      placeholder="0"
                      placeholderTextColor={subTextColor}
                      accessibilityLabel={isStash ? 'First milestone amount' : 'Target amount'}
                    />
                  </View>
                  <View style={[styles.caret, { backgroundColor: LIME }]} />
                  <Text style={[styles.usually, { color: subTextColor }]}>
                    {isStash ? 'First milestone · no deadline' : `Usually ~${formatIndianCompactRupees(selectedCat.defaultAmount)}`}
                  </Text>
                </View>

                <View style={styles.quickAddRow}>
                  {[[10000, '+10K'], [50000, '+50K'], [100000, '+1L'], [500000, '+5L']].map(([v, l]) => (
                    <TouchableOpacity
                      key={l}
                      onPress={() => addQuickTarget(v as number)}
                      style={[styles.quickPill, { borderColor }]}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.quickPillText, { color: textColor }]}>{l}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Kept in */}
                <Text style={[styles.kicker, { color: subTextColor, marginTop: 30 }]}>KEPT IN</Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setBankOpen((o) => !o)}
                  style={[styles.keptRow, { borderColor }]}
                  accessibilityRole="button"
                >
                  {placeBanks.length > 1 ? (
                    // Several accounts: their icons, overlapping
                    <View style={{ flexDirection: 'row' }}>
                      {placeBanks.slice(0, 3).map((b, i) => (
                        <BankIcon key={b.id} name={b.bankName} code={b.smsSenderId || b.bankName} size={28} style={i > 0 ? { marginLeft: -8 } : undefined} />
                      ))}
                    </View>
                  ) : selectedBank ? (
                    <BankIcon name={selectedBank.bankName} code={selectedBank.smsSenderId || selectedBank.bankName} size={32} />
                  ) : (
                    <View style={[styles.keptIcon, { backgroundColor: cardBg }]}>
                      <Ionicons name="wallet-outline" size={16} color={textColor} />
                    </View>
                  )}
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[styles.keptTitle, { color: textColor }]} numberOfLines={1}>
                      {placesTitle}
                    </Text>
                    <Text style={[styles.keptSub, { color: subTextColor }]} numberOfLines={1}>
                      {selectedBank
                        ? `${formatIndianCompactRupees(getBankAllocationSummary(selectedBank, allGoals).unallocatedBalance)} free${places.length > 1 ? ` in ${shortBankName(selectedBank.bankName || 'Bank')}` : ''}`
                        : 'No balance check'}
                    </Text>
                  </View>
                  <Text style={[styles.keptChange, { color: accent }]}>{bankOpen ? 'Done' : 'Change'}</Text>
                </TouchableOpacity>

                {bankOpen && (
                  <View style={{ marginTop: 6 }}>
                    {/* Pick one or more; the amount already saved is in the first one picked */}
                    {[...bankProfiles, undefined].map((b) => {
                      const id = b?.id || NOT_LINKED;
                      const on = id === NOT_LINKED ? places.length === 0 || places.includes(NOT_LINKED) : places.includes(id);
                      return (
                        <TouchableOpacity
                          key={id}
                          activeOpacity={0.7}
                          onPress={() => togglePlace(id)}
                          style={styles.bankPick}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: on }}
                        >
                          <Text style={[styles.bankPickText, { color: textColor }, on && { fontWeight: '700' }]} numberOfLines={1}>
                            {b ? bankLabel(b) : 'Not linked'}
                          </Text>
                          <Text style={[styles.keptSub, { color: subTextColor }]}>
                            {b ? `${formatIndianCompactRupees(getBankAllocationSummary(b, allGoals).unallocatedBalance)} free` : ''}
                          </Text>
                          <Ionicons name={on ? 'checkbox' : 'square-outline'} size={18} color={on ? accent : borderColor} style={{ marginLeft: 10 }} />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {/* Already saved */}
                <View style={[styles.savedRow, { borderColor: !bankValidation.valid ? colors.danger : borderColor }]}>
                  <Text style={[styles.keptTitle, { color: textColor, flex: 1 }]} numberOfLines={1}>
                    {places.length > 1 ? `Already saved in ${places[0] === NOT_LINKED ? 'no account' : shortBankName(selectedBank?.bankName || 'Bank')}` : 'Already saved'}
                  </Text>
                  <Text style={[styles.keptTitle, { color: subTextColor }]}>₹</Text>
                  <TextInput
                    style={[styles.savedInput, { color: textColor }]}
                    value={currentAmount === '0' ? '' : currentAmount}
                    onChangeText={(t) => setCurrentAmount(t.replace(/[^0-9]/g, '') || '0')}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={subTextColor}
                    onFocus={() => setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 150)}
                  />
                </View>
                {selectedBank && !bankValidation.valid ? (
                  <TouchableOpacity onPress={() => setCurrentAmount(String(bankValidation.maxAllowed))} style={{ marginTop: 6 }}>
                    <Text style={{ fontSize: 12.5, color: colors.danger }}>
                      Only {formatIndianFullRupees(bankValidation.maxAllowed)} is free there.{' '}
                      <Text style={{ fontWeight: '700', textDecorationLine: 'underline' }}>Use that</Text>
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )}

            {/* STEP 3: BY WHEN — pick a date or a monthly amount; the other is worked out */}
            {step === 3 && (
              <View style={styles.stepContainer}>
                <View style={[styles.modeSwitcher, { backgroundColor: cardBg }]}>
                  {([['by_date', isStash ? 'By a date' : 'By a date'], ['by_monthly', 'By monthly amount']] as const).map(([m, l]) => {
                    const on = solverMode === m;
                    return (
                      <TouchableOpacity
                        key={m}
                        onPress={() => {
                          if (m === 'by_monthly' && !monthlyContribution) {
                            setMonthlyContribution(String(Math.max(500, Math.round(solvedMonthly / 500) * 500)));
                          }
                          setSolverMode(m);
                        }}
                        style={[styles.modeBtn, on && { backgroundColor: bgModal, ...styles.modeBtnOn }]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.modeBtnText, { color: on ? textColor : subTextColor }, on && { fontWeight: '700' }]}>{l}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={{ alignItems: 'center', marginTop: 34 }}>
                  <Text style={[styles.kicker, { color: subTextColor }]}>
                    {solverMode === 'by_date' ? (isStash ? 'MILESTONE BY' : 'ARRIVES') : 'EACH MONTH'}
                  </Text>
                  {solverMode === 'by_date' ? (
                    <TouchableOpacity
                      onPress={() => setCalendarOpen(true)}
                      activeOpacity={0.7}
                      style={{ alignItems: 'center' }}
                      accessibilityRole="button"
                      accessibilityLabel="Pick a date"
                    >
                      <View style={styles.bigAmountRow}>
                        <Text style={[styles.bigWhen, { color: textColor }, display]} numberOfLines={1} adjustsFontSizeToFit>
                          {pickedDate
                            ? pickedDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).replace('Sept', 'Sep')
                            : arrivalLabel(targetMonths)}
                        </Text>
                        <Ionicons name="calendar-outline" size={22} color={subTextColor} style={{ marginLeft: 10, marginTop: 6 }} />
                      </View>
                      <View style={[styles.caret, { backgroundColor: LIME }]} />
                    </TouchableOpacity>
                  ) : (
                    <>
                      <View style={styles.bigAmountRow}>
                        <Text style={[styles.bigWhen, { color: textColor }, display]}>₹</Text>
                        <TextInput
                          style={[styles.bigWhen, styles.bigAmountInput, { color: textColor }, display]}
                          value={monthlyContribution ? Number(monthlyContribution).toLocaleString('en-IN') : ''}
                          onChangeText={(t) => setMonthlyContribution(t.replace(/[^0-9]/g, '').slice(0, 8))}
                          keyboardType="number-pad"
                          placeholder={Math.round(solvedMonthly).toLocaleString('en-IN')}
                          placeholderTextColor={subTextColor}
                          selectTextOnFocus
                          accessibilityLabel="Amount each month"
                        />
                      </View>
                      <View style={[styles.caret, { backgroundColor: LIME }]} />
                    </>
                  )}
                </View>

                {solverMode === 'by_date' ? (
                  <PlanTrack
                    value={targetMonths}
                    min={3}
                    max={dateMax}
                    step={1}
                    onChange={setMonths}
                    lo="3 mo"
                    hi={`${dateMax / 12} yr`}
                    fill={accent}
                    base={isDark ? 'rgba(255,255,255,0.12)' : '#E1E9E4'}
                    muted={subTextColor}
                  />
                ) : (
                  <PlanTrack
                    value={parsedMonthly}
                    min={500}
                    max={monthlyMax}
                    step={500}
                    onChange={(v) => setMonthlyContribution(String(v))}
                    lo="₹500"
                    hi={formatIndianCompactRupees(monthlyMax)}
                    fill={accent}
                    base={isDark ? 'rgba(255,255,255,0.12)' : '#E1E9E4'}
                    muted={subTextColor}
                  />
                )}

                <View style={styles.choiceRow}>
                  {(solverMode === 'by_date'
                    ? [[6, '6 mo'], [9, '9 mo'], [12, '1 yr'], [24, '2 yr'], [36, '3 yr']]
                    : monthlyChoices.map((v) => [v, formatIndianCompactRupees(v)])
                  ).map(([v, l]) => {
                    const on = solverMode === 'by_date' ? !pickedDate && targetMonths === v : parsedMonthly === v;
                    return (
                      <TouchableOpacity
                        key={String(l)}
                        onPress={() => (solverMode === 'by_date' ? setMonths(v as number) : setMonthlyContribution(String(v)))}
                        style={[styles.choice, on ? { backgroundColor: accent, borderColor: accent } : { borderColor }]}
                        activeOpacity={0.75}
                      >
                        <Text style={[styles.choiceText, { color: on ? accentFg : textColor }, on && { fontWeight: '700' }]}>{l}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={[styles.resultCard, { backgroundColor: cardBg }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.kicker, { color: subTextColor }]}>
                      {solverMode === 'by_date' ? 'EACH MONTH' : isStash ? 'MILESTONE BY' : 'ARRIVES'}
                    </Text>
                    <Text style={[styles.resultBig, { color: textColor }, display]} numberOfLines={1} adjustsFontSizeToFit>
                      {solverMode === 'by_date' ? formatIndianFullRupees(solvedMonthly) : arrivalLabel(solvedMonths)}
                    </Text>
                  </View>
                  <Text style={[styles.resultSide, { color: subTextColor }]}>
                    {places.length > 1 ? `from ${placesTitle}\n` : selectedBank ? `from ${bankLabel(selectedBank)}\n` : ''}
                    {formatIndianCompactRupees(parsedTarget)} in all
                  </Text>
                </View>
              </View>
            )}
          </KeyboardAwareScrollView>

          {/* Footer Buttons */}
          <View style={[styles.footerRow, { borderTopColor: borderColor }]}>
            {step > 1 && (
              <TouchableOpacity
                onPress={() => setStep((s) => (s - 1) as any)}
                style={[styles.backBtn, { borderColor, backgroundColor: cardBg }]}
              >
                <Text style={[styles.backBtnText, { color: textColor }]}>Back</Text>
              </TouchableOpacity>
            )}

            {step < 3 ? (
              <TouchableOpacity
                onPress={() => {
                  if (step === 2 && !bankValidation.valid) {
                    alert(bankValidation.errorMessage || 'Initial savings exceeds available balance in the linked bank account.');
                    return;
                  }
                  setStep((s) => (s + 1) as any);
                }}
                style={[styles.nextBtn, { backgroundColor: accent }]}
              >
                <Text style={[styles.nextBtnText, { color: accentFg }]}>Continue</Text>
                <Ionicons name="arrow-forward" size={16} color={accentFg} style={{ marginLeft: 6 }} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={handleSave}
                disabled={isSubmitting}
                style={[styles.nextBtn, { backgroundColor: accent, opacity: isSubmitting ? 0.7 : 1 }]}
              >
                <Text style={[styles.nextBtnText, { color: accentFg }]}>{isSubmitting ? 'Creating goal…' : 'Launch goal'}</Text>
                <Ionicons name="checkmark-circle" size={18} color={accentFg} style={{ marginLeft: 6 }} />
              </TouchableOpacity>
            )}
          </View>
          </View>
        </View>
      </View>
      <DateTimePickerSheet
        visible={calendarOpen}
        mode="date"
        title={isStash ? 'Milestone by' : 'Arrives by'}
        value={pickedDate ?? (() => { const f = finishMonth(targetMonths); return new Date(f.getFullYear(), f.getMonth(), Math.min(new Date().getDate(), 28), 12); })()}
        minimumDate={(() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d; })()}
        onClose={() => setCalendarOpen(false)}
        onConfirm={(d) => {
          setTargetMonths(savingMonthsUntil(d));
          setPickedDate(d);
          setCalendarOpen(false);
        }}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  namePill: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 14, borderRadius: 18, maxWidth: '92%' },
  nameInput: { fontSize: 14, fontWeight: '700', paddingVertical: 0, minWidth: 60, maxWidth: 220 },
  bigAmountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  bigAmount: { fontSize: 52, letterSpacing: -1.8, paddingVertical: 0 },
  bigAmountInput: { minWidth: 40, textAlign: 'center' },
  caret: { width: 34, height: 3, borderRadius: 2, marginTop: 4 },
  usually: { fontSize: 13, marginTop: 12 },
  quickAddRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 22 },
  quickPill: { height: 40, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, justifyContent: 'center' },
  quickPillText: { fontSize: 14, fontWeight: '600' },
  kicker: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.7, marginBottom: 8 },
  keptRow: { flexDirection: 'row', alignItems: 'center', height: 62, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1 },
  keptIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  keptTitle: { fontSize: 14.5, fontWeight: '700' },
  keptSub: { fontSize: 12, marginTop: 1 },
  keptChange: { fontSize: 13, fontWeight: '700', marginLeft: 8 },
  bankPick: { flexDirection: 'row', alignItems: 'center', height: 46, paddingHorizontal: 14 },
  bankPickText: { flex: 1, fontSize: 14 },
  savedRow: { flexDirection: 'row', alignItems: 'center', height: 56, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, marginTop: 10, gap: 4 },
  savedInput: { fontSize: 15, fontWeight: '700', minWidth: 60, textAlign: 'right', paddingVertical: 0 },
  modeSwitcher: { flexDirection: 'row', padding: 4, borderRadius: 22, marginTop: 6 },
  modeBtn: { flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  modeBtnOn: { shadowColor: '#0B1F17', shadowOpacity: 0.1, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  modeBtnText: { fontSize: 13.5, fontWeight: '600' },
  bigWhen: { fontSize: 42, letterSpacing: -1.3, marginTop: 4 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 18 },
  choice: { height: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, justifyContent: 'center' },
  choiceText: { fontSize: 14, fontWeight: '600' },
  resultCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 22, paddingHorizontal: 20, paddingVertical: 18, marginTop: 28 },
  resultBig: { fontSize: 26, letterSpacing: -0.6 },
  resultSide: { fontSize: 13, lineHeight: 19, textAlign: 'right', marginLeft: 12 },
  groupTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginBottom: 10, paddingHorizontal: 2 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  catChip: { height: 44, paddingHorizontal: 15, borderRadius: 22, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  catChipText: { fontSize: 14, fontWeight: '600' },
  previewTicket: { flexDirection: 'row', backgroundColor: FOREST, borderRadius: 22, marginTop: 4 },
  previewRoute: { color: '#B5CEC1', fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6 },
  previewName: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', letterSpacing: -0.3, marginTop: 6 },
  previewTear: { width: 0, borderLeftWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(181,206,193,0.35)', marginVertical: 12 },
  previewStub: { width: 100, alignItems: 'center', justifyContent: 'center' },
  previewKey: { color: '#B5CEC1', fontSize: 11 },
  previewAmt: { color: LIME, fontSize: 18, fontWeight: '800', marginTop: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
    ...(Platform.OS === 'web' ? { height: '100dvh' as any, width: '100vw' as any, position: 'fixed' as any, top: 0, left: 0, right: 0, bottom: 0 } : {}),
  },
  keyboardAvoidingWrap: {
    width: '100%',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    maxWidth: 500,
    width: '100%',
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 10,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperContainer: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  stepperSegment: {
    flex: 1,
    height: 3.5,
    borderRadius: 2,
  },
  scrollBody: {
    paddingHorizontal: 16,
    paddingTop: 6,
    maxHeight: 540,
  },
  stepContainer: {
    paddingBottom: 16,
  },
  footerRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 8 : 4,
    borderTopWidth: 1,
    gap: 10,
  },
  backBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  nextBtn: {
    flex: 2,
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});

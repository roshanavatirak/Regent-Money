// Salary plan UI on Budgets › Monthly: set-up card, plan card, split sheet, needs-or-wants
// sheet, bucket headers and the Savings section.

import React, { useState } from 'react';
import Animated from 'react-native-reanimated';
import { View, Text, TextInput, Pressable, StyleSheet, Modal, Platform, ScrollView, useWindowDimensions } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { useTheme } from '../../store';
import { CategoryIcon } from '../../components/CategoryIcon';
import { getCategory } from '../../constants/categories';
import { bucketColors, useSalaryPlan } from './useSalaryPlan';
import { CustomSplitEditor, editorFor, readEditor, type EditorValue } from './CustomSplitEditor';
import {
  PRESETS,
  bucketBudgetError,
  bucketOf,
  planCategory,
  typedAmountsFor,
  sameSplit,
  splitAmounts,
  splitLabel,
  splitLimitError,
  type Bucket,
  type SalaryPlan,
  type Split,
} from './salaryPlanModel';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const inr = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
const digits = (t: string) => t.replace(/[^0-9]/g, '').slice(0, 9);

type Heading = { fontFamily?: string; fontWeight?: '800' };

function usePalette() {
  const { colors, isDark } = useTheme();
  return {
    isDark,
    ink: colors.text,
    muted: colors.textSecondary,
    surface: colors.card,
    line: isDark ? colors.border : '#E1E9E4',
    fieldBg: isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4',
    track: isDark ? 'rgba(255,255,255,0.08)' : '#EDF2EF',
    accent: isDark ? LIME : FOREST,
    accentFg: isDark ? FOREST : LIME,
    accentSoft: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8',
    link: isDark ? LIME : '#0B6B3A',
    disabledBg: isDark ? 'rgba(255,255,255,0.10)' : '#C9D4CE',
    disabledFg: isDark ? 'rgba(255,255,255,0.4)' : '#7B9488',
    danger: colors.danger,
    c: bucketColors(isDark),
  };
}

/* ---------------- small pieces ---------------- */

const SplitBar: React.FC<{ split: Split; height?: number; dim?: boolean }> = ({ split, height = 10, dim }) => {
  const { c } = usePalette();
  return (
    <View
      style={{
        flexDirection: 'row',
        height,
        borderRadius: height / 2,
        overflow: 'hidden',
        gap: 2,
        opacity: dim ? 0.35 : 1,
      }}
    >
      {split.needs > 0 && <View style={{ flex: split.needs, backgroundColor: c.need }} />}
      {split.wants > 0 && <View style={{ flex: split.wants, backgroundColor: c.want }} />}
      {split.savings > 0 && <View style={{ flex: split.savings, backgroundColor: c.save }} />}
    </View>
  );
};

const Fill: React.FC<{
  pct: number;
  color: string;
  track: string;
  height?: number;
}> = ({ pct, color, track, height = 8 }) => (
  <View
    style={{
      height,
      borderRadius: height / 2,
      backgroundColor: track,
      overflow: 'hidden',
    }}
  >
    <View
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: color,
        width: `${Math.max(0, Math.min(100, pct))}%`,
      }}
    />
  </View>
);

const PrimaryButton: React.FC<{
  label: string;
  disabled?: boolean;
  onPress: () => void;
}> = ({ label, disabled, onPress }) => {
  const p = usePalette();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      style={({ pressed }) => [
        st.primary,
        { backgroundColor: disabled ? p.disabledBg : p.accent },
        pressed && !disabled && { opacity: 0.88 },
      ]}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
    >
      <Text style={[st.primaryText, { color: disabled ? p.disabledFg : p.accentFg }]}>{label}</Text>
    </Pressable>
  );
};

/** Bottom sheet. With `scroll={false}` the body handles its own scrolling (to pin a footer). */
const PlanSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  scroll?: boolean;
  children: React.ReactNode;
}> = ({ visible, onClose, scroll = true, children }) => {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const p = usePalette();
  // A real height limit (a % has no parent height to work from), below the status bar
  const maxHeight = height - insets.top - 24;
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={st.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior="padding" style={{ width: '100%' }}>
          <View
            style={[
              st.sheet,
              {
                backgroundColor: p.surface,
                maxHeight,
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
          >
            <View
              style={[
                st.grabber,
                {
                  backgroundColor: p.isDark ? 'rgba(255,255,255,0.18)' : '#D5DED9',
                },
              ]}
            />
            {scroll ? (
              <ScrollView
                style={{ flexShrink: 1 }}
                bounces={false}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {children}
              </ScrollView>
            ) : (
              <View style={{ flexShrink: 1 }}>{children}</View>
            )}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

/* ---------------- set-up card ---------------- */

type Choice = number | 'custom';

export const SalaryPlanSetupCard: React.FC<{ heading: Heading }> = ({ heading }) => {
  const p = usePalette();
  const { working, salary, fromProfile, seenFrom, save, saveSalary, currentBudget, currentCategoryBudgets } = useSalaryPlan();
  const [typed, setTyped] = useState('');
  const [editingSalary, setEditingSalary] = useState(!salary);
  const [choice, setChoice] = useState<Choice>(0);
  const [editor, setEditor] = useState<EditorValue>(() =>
    working.customSplit ? editorFor(working.customSplit, 'percent', 0) : { mode: 'percent', texts: ['', '', ''] }
  );

  const typedAmount = Number(digits(typed)) || 0;
  const amount = editingSalary ? typedAmount : (salary?.amount ?? 0);
  const custom = choice === 'custom' ? readEditor(editor, amount) : null;
  const split: Split | null = choice === 'custom' ? custom!.split : PRESETS[choice];
  const parts = split && amount > 0 ? splitAmounts(amount, split) : null;
  // Needs + Wants must leave room for this month's budget (budget + savings ≤ salary)
  // ...and each part must cover this month's category budgets in it
  const chosen = custom?.amounts ?? parts;
  const fitError = chosen
    ? (splitLimitError(chosen, amount, currentBudget) ?? bucketBudgetError(currentCategoryBudgets, chosen, working.buckets))
    : null;
  const canStart = amount > 0 && !!split && !fitError;

  const start = () => {
    if (!canStart || !split) return;
    // A typed salary is saved to the profile, so it shows there too
    if (editingSalary) saveSalary(typedAmount);
    save({
      ...working,
      active: true,
      dismissedAt: null,
      split,
      customSplit: choice === 'custom' ? split : working.customSplit,
      customMode: choice === 'custom' ? editor.mode : working.customMode,
      customAmounts: choice === 'custom' ? (custom?.amounts ?? null) : (working.customAmounts ?? null),
      salary: editingSalary ? null : working.salary,
    });
  };

  const pickCustom = () => {
    setChoice('custom');
    // Start from the saved split, or from the one that was picked
    const base = working.customSplit ?? (split || PRESETS[0]);
    setEditor(editorFor(base, working.customMode, amount, typedAmountsFor(working, base, amount)));
  };

  return (
    <View style={[st.card, { backgroundColor: p.surface, borderColor: p.line, padding: 20 }]}>
      <Pressable
        onPress={() => save({ ...working, dismissedAt: Date.now() })}
        hitSlop={10}
        style={st.close}
        accessibilityRole="button"
        accessibilityLabel="Hide salary plan"
      >
        <Feather name="x" size={16} color={p.muted} />
      </Pressable>
      <Text style={[st.setupTitle, { color: p.ink }, heading]}>Plan your salary</Text>

      {editingSalary ? (
        <View style={[st.salaryInput, { backgroundColor: p.fieldBg, borderColor: p.accent }]}>
          <Text style={[st.salaryRupee, { color: p.muted }]}>₹</Text>
          <TextInput
            value={typed}
            onChangeText={(t) => setTyped(digits(t))}
            placeholder="Your monthly salary"
            placeholderTextColor={p.muted}
            keyboardType="number-pad"
            style={[st.salaryField, { color: p.ink }]}
            accessibilityLabel="Your monthly salary"
          />
        </View>
      ) : (
        <View style={[st.salaryBox, { backgroundColor: p.fieldBg }]}>
          <View>
            <Text style={[st.salaryAmt, { color: p.ink }]}>{inr(salary!.amount)}</Text>
            {fromProfile ? (
              <Text style={[st.small, { color: p.muted }]}>From your profile</Text>
            ) : seenFrom ? (
              <Text style={[st.small, { color: p.muted }]}>
                {format(new Date(seenFrom.at), 'd MMM')}
                {seenFrom.bank ? ` · ${seenFrom.bank}` : ''}
              </Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => {
              setTyped(String(Math.round(salary!.amount)));
              setEditingSalary(true);
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Edit salary"
          >
            <Text style={[st.link, { color: p.link }]}>Edit</Text>
          </Pressable>
        </View>
      )}

      <View style={st.chips}>
        {PRESETS.map((pr, i) => (
          <Chip key={i} label={splitLabel(pr)} on={choice === i} onPress={() => setChoice(i)} />
        ))}
        <Chip label="Custom" on={choice === 'custom'} onPress={pickCustom} />
      </View>

      {choice === 'custom' ? (
        <CustomSplitEditor value={editor} salary={amount} onChange={setEditor} />
      ) : (
        <>
          <View style={{ marginTop: 16 }}>
            <SplitBar split={split!} dim={!parts} />
          </View>
          <View style={st.threeCols}>
            {(['needs', 'wants', 'savings'] as const).map((k, i) => (
              <View
                key={k}
                style={{
                  flex: 1,
                  alignItems: i === 0 ? 'flex-start' : i === 1 ? 'center' : 'flex-end',
                }}
              >
                <Text
                  style={[
                    st.colLabel,
                    {
                      color: parts ? (k === 'needs' ? p.c.need : k === 'wants' ? p.c.want : p.c.save) : p.muted,
                    },
                  ]}
                >
                  {k === 'needs' ? 'Needs' : k === 'wants' ? 'Wants' : 'Savings'}
                  {parts ? '' : ` ${split![k]}%`}
                </Text>
                <Text style={[st.colAmt, { color: parts ? p.ink : p.muted }]}>{parts ? inr(parts[k]) : '₹—'}</Text>
              </View>
            ))}
          </View>
        </>
      )}

      {fitError ? <Text style={[st.fitError, { color: p.danger }]}>{fitError}</Text> : null}
      <PrimaryButton label="Start my plan" disabled={!canStart} onPress={start} />
    </View>
  );
};

const Chip: React.FC<{ label: string; on: boolean; onPress: () => void }> = ({ label, on, onPress }) => {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      style={[
        st.chip,
        on
          ? {
              backgroundColor: p.accentSoft,
              borderColor: p.accent,
              borderWidth: 1.5,
            }
          : { backgroundColor: p.surface, borderColor: p.line, borderWidth: 1 },
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
    >
      <Text style={[st.chipText, { color: on ? p.accent : p.muted, fontWeight: on ? '800' : '600' }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
};

/** Slim link shown when the set-up card was hidden, so the plan can still be started. */
export const SalaryPlanLink: React.FC = () => {
  const p = usePalette();
  const { working, save } = useSalaryPlan();
  return (
    <Pressable onPress={() => save({ ...working, dismissedAt: null })} style={st.slimLink} accessibilityRole="button">
      <Feather name="pie-chart" size={14} color={p.muted} />
      <Text style={[st.small, { color: p.muted, flex: 1 }]}>Split your salary into needs, wants and savings</Text>
      <Text style={[st.link, { color: p.link }]}>Plan</Text>
    </Pressable>
  );
};

/* ---------------- plan card: liquid tiles ---------------- */

const TILE_HEIGHT = 158;

/** One part of the salary as a tile that fills up from the bottom as money goes to it. */
const PlanTile: React.FC<{
  name: string;
  share: number;
  planned: number;
  used: number;
  saving?: boolean;
  color: string;
  soft: string;
  heading: Heading;
  /** Fills the height it is given (the card beside the month card) instead of a fixed one. */
  compact?: boolean;
}> = ({ name, share, planned, used, saving, color, soft, heading, compact }) => {
  const p = usePalette();
  const over = !saving && used > planned;
  const left = planned - used;
  const level = over ? 100 : planned > 0 ? Math.max(0, Math.min(100, (used / planned) * 100)) : 0;
  const tint = over ? '#E03131' : color;
  const redText = p.isDark ? '#FFA8A8' : '#C92A2A';
  const amount = saving ? (left > 0 ? inr(left) : 'Done') : inr(Math.abs(left));
  const word = saving ? (left > 0 ? 'to save' : 'saved') : over ? 'over' : 'left';

  // The fill height is a plain style with a CSS transition. A shared value animated from
  // useEffect never updated here, so the fill stayed at 0 and only its top border showed.

  return (
    <View
      style={[compact ? st.tileCompact : st.tile, { backgroundColor: over ? (p.isDark ? 'rgba(224,49,49,0.14)' : '#FFF5F5') : soft }]}
      accessible
      accessibilityLabel={`${name}, ${share}%, ${inr(planned)} planned, ${amount} ${word}`}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          st.tileFill,
          {
            backgroundColor: `${tint}2E`,
            borderTopColor: tint,
            height: compact ? `${level}%` : (level / 100) * TILE_HEIGHT,
            transitionProperty: 'height',
            transitionDuration: 700,
            transitionTimingFunction: 'ease-out',
          },
        ]}
      />
      <View style={[st.tileTop, compact && st.tileTopCompact]}>
        <Text style={[st.tileName, compact && st.tileNameCompact, { color: tint }]}>{name}</Text>
        <Text style={[st.tileShare, compact && st.tileShareCompact, { color: tint }]}>{share}%</Text>
      </View>
      {!compact && <Text style={[st.tilePlanned, { color: p.ink }]}>{inr(planned)}</Text>}
      <View style={[st.tileBottom, compact && st.tileBottomCompact]}>
        <Text
          style={[st.tileAmount, compact && st.tileAmountCompact, { color: over ? redText : p.ink }, heading]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {amount}
        </Text>
        <Text style={[st.tileWord, compact && st.tileWordCompact, { color: over ? redText : p.muted }]} numberOfLines={1}>
          {/* Compact drops the planned line, so it rides along here */}
          {compact && !saving ? `${word} of ${inr(planned)}` : word}
        </Text>
      </View>
    </View>
  );
};

export const SalaryPlanCard: React.FC<{
  heading: Heading;
  onOpenSplit: () => void;
  /** Beside the month card: fills the same height, with the month card's corners and spacing. */
  compact?: boolean;
}> = ({ heading, onOpenSplit, compact }) => {
  const p = usePalette();
  const { working, salary, amounts, totals, cycle } = useSalaryPlan();
  const [salaryOpen, setSalaryOpen] = useState(false);
  if (!salary || !amounts) return null;
  return (
    <View style={[st.card, st.planCard, compact && st.planCardCompact, { backgroundColor: p.surface, borderColor: p.line }]}>
      <View style={[st.planTop, compact && st.planTopCompact]}>
        <Pressable
          onPress={() => setSalaryOpen(true)}
          hitSlop={6}
          // Compact: label and amount on one line, so the tiles get the height
          style={[{ flex: 1, minWidth: 0 }, compact && st.salaryInline]}
          accessibilityRole="button"
          accessibilityLabel={`${format(new Date(cycle.end), 'MMM')} salary ${inr(salary.amount)}. Change`}
        >
          <Text style={[st.small, compact && st.salaryLabelCompact, { color: p.muted, fontWeight: '600' }]}>
            {format(new Date(cycle.end), 'MMM')} salary
          </Text>
          <Text style={[st.planSalary, compact && st.planSalaryCompact, { color: p.ink }, heading]} numberOfLines={1}>
            {inr(salary.amount)}
          </Text>
        </Pressable>
        <Pressable
          onPress={onOpenSplit}
          style={[st.splitPill, compact && st.splitPillCompact, { backgroundColor: p.accentSoft }]}
          accessibilityRole="button"
          accessibilityLabel={`Split ${splitLabel(working.split)}. Change`}
        >
          <Text style={[st.splitPillText, compact && st.splitPillTextCompact, { color: p.accent }]}>{splitLabel(working.split).replace(/·/g, ' · ')}</Text>
          <Feather name="chevron-down" size={13} color={p.accent} />
        </Pressable>
      </View>
      <View style={[st.tiles, compact && st.tilesCompact]}>
        <PlanTile
          name="Needs"
          share={working.split.needs}
          planned={amounts.needs}
          used={totals.needs}
          color={p.c.need}
          soft={p.c.needBg}
          heading={heading}
          compact={compact}
        />
        <PlanTile
          name="Wants"
          share={working.split.wants}
          planned={amounts.wants}
          used={totals.wants}
          color={p.c.want}
          soft={p.c.wantBg}
          heading={heading}
          compact={compact}
        />
        <PlanTile
          name="Savings"
          share={working.split.savings}
          planned={amounts.savings}
          used={totals.savings}
          saving
          color={p.c.save}
          soft={p.c.saveBg}
          heading={heading}
          compact={compact}
        />
      </View>
      <SalarySheet visible={salaryOpen} onClose={() => setSalaryOpen(false)} heading={heading} current={salary.amount} />
    </View>
  );
};

/* ---------------- salary sheet (same value as Monthly income on the profile) ---------------- */

const SalarySheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  heading: Heading;
  current: number;
}> = ({ visible, onClose, heading, current }) => (
  <PlanSheet visible={visible} onClose={onClose}>
    {visible && <SalarySheetBody onClose={onClose} heading={heading} current={current} />}
  </PlanSheet>
);

const SalarySheetBody: React.FC<{
  onClose: () => void;
  heading: Heading;
  current: number;
}> = ({ onClose, heading, current }) => {
  const p = usePalette();
  const { working, save, saveSalary } = useSalaryPlan();
  const [typed, setTyped] = useState(String(Math.round(current)));
  const amount = Number(digits(typed)) || 0;
  return (
    <View>
      <Text style={[st.sheetTitle, { color: p.ink }, heading]}>Your salary</Text>
      <View style={[st.salaryInput, { backgroundColor: p.fieldBg, borderColor: p.accent }]}>
        <Text style={[st.salaryRupee, { color: p.muted }]}>₹</Text>
        <TextInput
          value={typed}
          onChangeText={(t) => setTyped(digits(t))}
          keyboardType="number-pad"
          autoFocus
          style={[st.salaryField, { color: p.ink }]}
          accessibilityLabel="Your monthly salary"
        />
      </View>
      <Text style={[st.small, { color: p.muted, marginTop: 8 }]}>Also updates Monthly income on your profile.</Text>
      <PrimaryButton
        label="Save"
        disabled={!(amount > 0)}
        onPress={() => {
          saveSalary(amount);
          if (working.salary !== null) save({ ...working, salary: null });
          onClose();
        }}
      />
    </View>
  );
};

/* ---------------- bucket header (above grouped category budgets) ---------------- */

export const BucketHead: React.FC<{
  bucket: Bucket | 'save';
  right: string;
}> = ({ bucket, right }) => {
  const p = usePalette();
  const { working } = useSalaryPlan();
  const name = bucket === 'need' ? 'Needs' : bucket === 'want' ? 'Wants' : 'Savings';
  const pct = bucket === 'need' ? working.split.needs : bucket === 'want' ? working.split.wants : working.split.savings;
  const color = bucket === 'need' ? p.c.need : bucket === 'want' ? p.c.want : p.c.save;
  const bg = bucket === 'need' ? p.c.needBg : bucket === 'want' ? p.c.wantBg : p.c.saveBg;
  return (
    <View style={st.bucketHead}>
      <View style={[st.bucketPill, { backgroundColor: bg }]}>
        <Text style={[st.bucketPillText, { color }]}>{`${name} · ${pct}%`}</Text>
      </View>
      <View style={{ flex: 1 }} />
      <Text style={[st.bucketRight, { color: p.ink }]}>{right}</Text>
    </View>
  );
};

/* ---------------- part card header (Needs / Wants / Savings) ---------------- */

/** Six dots: the row can be dragged. */
export const SixDots: React.FC<{ color: string }> = ({ color }) => (
  <View style={st.sixDots} pointerEvents="none">
    {[0, 1, 2].map((r) => (
      <View key={r} style={st.sixDotsRow}>
        <View style={[st.sixDot, { backgroundColor: color }]} />
        <View style={[st.sixDot, { backgroundColor: color }]} />
      </View>
    ))}
  </View>
);

/**
 * The top of a part's card: a dot in its colour, the name and share, what has gone to it of
 * its plan, and one thin meter for the whole part. `dropHint` while a category is dragged over.
 */
export const PartHeader: React.FC<{ bucket: Bucket; used: number; planned: number; dropHint?: boolean }> = ({
  bucket,
  used,
  planned,
  dropHint,
}) => {
  const p = usePalette();
  const { working } = useSalaryPlan();
  const name = bucket === 'need' ? 'Needs' : bucket === 'want' ? 'Wants' : 'Savings';
  const pct = bucket === 'need' ? working.split.needs : bucket === 'want' ? working.split.wants : working.split.savings;
  const color = bucket === 'need' ? p.c.need : bucket === 'want' ? p.c.want : p.c.save;
  const over = bucket !== 'save' && used > planned;
  const fill = planned > 0 ? Math.min(100, (used / planned) * 100) : used > 0 ? 100 : 0;
  return (
    <View style={st.partHead}>
      <View style={st.partHeadRow}>
        <View style={[st.partDot, { backgroundColor: color }]} />
        <Text style={[st.partName, { color: p.ink }]}>{name}</Text>
        <Text style={[st.partPct, { color }]}>{pct}%</Text>
        <View style={{ flex: 1 }} />
        {dropHint ? (
          <Text style={[st.partDrop, { color }]}>Drop here</Text>
        ) : (
          <Text style={[st.partUsed, { color: over ? (p.isDark ? '#FFA8A8' : '#C92A2A') : p.muted }]}>
            {inr(used)} of {inr(planned)}
          </Text>
        )}
      </View>
      <View style={[st.partMeter, { backgroundColor: p.track }]}>
        <View style={{ width: `${fill}%`, height: 4, borderRadius: 2, backgroundColor: over ? '#E03131' : color }} />
      </View>
    </View>
  );
};

/* ---------------- savings section ---------------- */

export const SavingsSection: React.FC<{
  onOpenGoals: () => void;
  /** Category budget rows that count as Savings, shown above the goals. */
  categories?: React.ReactNode;
  /** The card is a drop spot while a category is dragged: its ref, outline and hint. */
  zoneRef?: (r: View | null) => void;
  highlight?: object | null;
  dropHint?: boolean;
}> = ({ onOpenGoals, categories, zoneRef, highlight, dropHint }) => {
  const p = usePalette();
  const { goals, cycle, amounts, totals } = useSalaryPlan();
  if (!amounts) return null;
  const inCycle = (at: string) => {
    const t = new Date(at.length <= 10 ? `${at}T12:00:00` : at).getTime();
    return t >= cycle.start && t <= cycle.end;
  };
  const goalRows = goals
    .filter((g: any) => g.status !== 'completed' && g.status !== 'achieved' && g.status !== 'archived')
    .map((g: any) => ({
      id: g.id as string,
      name: g.name as string,
      target: Number(g.committedMonthly || g.monthlyContribution || 0),
      done: (g.entries || [])
        .filter((e: any) => e.type === 'save' && inCycle(String(e.at)))
        .reduce((a: number, e: any) => a + (Number(e.amount) || 0), 0),
    }))
    .filter((g) => g.target > 0 || g.done > 0);
  const goalSaved = goalRows.reduce((a, g) => a + g.done, 0);
  const invested = Math.max(0, totals.savings - goalSaved);
  const left = Math.max(0, amounts.savings - totals.savings);

  return (
    <>
      <View ref={zoneRef} collapsable={false} style={[st.group, { backgroundColor: p.surface, borderColor: p.line }, highlight]}>
        <PartHeader bucket="save" used={totals.savings} planned={amounts.savings} dropHint={dropHint} />
        {categories}
        {goalRows.map((g, i) => (
          <Pressable
            key={g.id}
            onPress={onOpenGoals}
            style={[
              st.saveRow,
              {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: p.line,
              },
            ]}
            accessibilityRole="button"
          >
            <View style={st.saveTop}>
              <View style={[st.saveIcon, { backgroundColor: p.c.saveBg }]}>
                <Feather name="target" size={18} color={p.c.save} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[st.rowTitle, { color: p.ink }]} numberOfLines={1}>
                  {g.name}
                </Text>
                <Text style={[st.small, { color: p.muted }]}>
                  {g.target > 0 ? `${inr(g.done)} of ${inr(g.target)} this cycle` : `${inr(g.done)} this cycle`}
                </Text>
              </View>
              {g.target > 0 && (
                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={[
                      st.rowTitle,
                      {
                        color: g.done >= g.target ? (p.isDark ? LIME : '#16A34A') : p.ink,
                      },
                    ]}
                  >
                    {g.done >= g.target ? 'Done' : inr(g.target - g.done)}
                  </Text>
                  {g.done < g.target && <Text style={[st.small, { color: p.muted }]}>to go</Text>}
                </View>
              )}
            </View>
            {g.target > 0 && (
              <View style={{ marginTop: 10 }}>
                <Fill pct={(g.done / g.target) * 100} color={p.c.save} track={p.track} height={6} />
              </View>
            )}
          </Pressable>
        ))}
        {invested > 0 && (
          <View
            style={[
              st.saveRow,
              {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: p.line,
              },
            ]}
          >
            <View style={st.saveTop}>
              <View style={[st.saveIcon, { backgroundColor: p.c.saveBg }]}>
                <Feather name="trending-up" size={18} color={p.c.save} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[st.rowTitle, { color: p.ink }]}>Investments</Text>
                <Text style={[st.small, { color: p.muted }]}>SIP and funds this cycle</Text>
              </View>
              <Text style={[st.rowTitle, { color: p.ink }]}>{inr(invested)}</Text>
            </View>
          </View>
        )}
        {goalRows.length === 0 && invested === 0 && (
          <Pressable onPress={onOpenGoals} style={[st.saveRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.line }]} accessibilityRole="button">
            <Text style={[st.small, { color: p.muted }]}>Nothing saved this cycle yet.</Text>
          </Pressable>
        )}
        {/* What is left to save is the card's own last row, in Savings blue, with a way to save */}
        {left > 0 && (
          <View style={[st.saveFooter, { backgroundColor: p.isDark ? 'rgba(125,184,255,0.12)' : '#EEF5FF' }]}>
            <Text style={[st.saveFooterText, { color: p.c.save }]}>
              <Text style={{ fontWeight: '800' }}>{inr(left)}</Text> left to save this cycle
            </Text>
            <Pressable
              onPress={onOpenGoals}
              hitSlop={6}
              style={({ pressed }) => [st.saveNow, { backgroundColor: p.isDark ? p.c.save : '#1450A3' }, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
              accessibilityLabel={`Save now. ${inr(left)} left to save this cycle`}
            >
              <Feather name="plus" size={13} color={p.isDark ? '#0B1F17' : '#FFFFFF'} />
              <Text style={[st.saveNowText, { color: p.isDark ? '#0B1F17' : '#FFFFFF' }]}>Save now</Text>
            </Pressable>
          </View>
        )}
      </View>
    </>
  );
};

/* ---------------- split sheet ---------------- */

export const SplitSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  heading: Heading;
  /** Opens the Needs-or-wants sheet (this sheet closes first). */
  onOpenSort: () => void;
}> = ({ visible, onClose, heading, onOpenSort }) => {
  return (
    <PlanSheet visible={visible} onClose={onClose}>
      {/* Mounted fresh each time it opens, so it starts from the saved plan */}
      {visible && <SplitSheetBody onClose={onClose} heading={heading} onOpenSort={onOpenSort} />}
    </PlanSheet>
  );
};

const SplitSheetBody: React.FC<{ onClose: () => void; heading: Heading; onOpenSort: () => void }> = ({ onClose, heading, onOpenSort }) => {
  const p = usePalette();
  const { working, salary, save, currentBudget, currentCategoryBudgets } = useSalaryPlan();
  const amount = salary?.amount ?? 0;
  const [picked, setPicked] = useState<Split>(working.split);
  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState<EditorValue>(() => {
    const base = working.customSplit ?? working.split;
    return editorFor(base, working.customMode, amount, typedAmountsFor(working, base, amount));
  });
  const read = readEditor(editor, amount);
  // Rupees the chosen split gives each part; Needs + Wants must leave room for this month's budget
  const chosenParts = editing
    ? read.split
      ? (read.amounts ?? splitAmounts(amount, read.split))
      : null
    : (typedAmountsFor(working, picked, amount) ?? splitAmounts(amount, picked));
  const fitError = chosenParts
    ? (splitLimitError(chosenParts, amount, currentBudget) ?? bucketBudgetError(currentCategoryBudgets, chosenParts, working.buckets))
    : null;

  const options: { key: string; split: Split; mine?: boolean }[] = [
    ...(working.customSplit ? [{ key: 'mine', split: working.customSplit, mine: true }] : []),
    ...PRESETS.filter((pr) => !sameSplit(pr, working.customSplit)).map((pr) => ({ key: splitLabel(pr), split: pr })),
  ];

  const use = () => {
    if (fitError) return;
    if (editing) {
      if (!read.split) return;
      save({
        ...working,
        split: read.split,
        customSplit: read.split,
        customMode: editor.mode,
        customAmounts: read.amounts ?? null,
      });
    } else {
      save({ ...working, split: picked });
    }
    onClose();
  };

  return (
    <View>
      <Text style={[st.sheetTitle, { color: p.ink }, heading]}>{editing ? 'My split' : `Split ${inr(amount)}`}</Text>
      {!editing && (
        <View style={st.legend}>
          {[
            ['Needs', p.c.need],
            ['Wants', p.c.want],
            ['Savings', p.c.save],
          ].map(([n, col]) => (
            <View key={n} style={st.legendItem}>
              <View style={[st.dot, { backgroundColor: col }]} />
              <Text style={[st.legendText, { color: p.muted }]}>{n}</Text>
            </View>
          ))}
        </View>
      )}

      {editing ? (
        <CustomSplitEditor value={editor} salary={amount} onChange={setEditor} />
      ) : (
        <>
          {options.map((o) => {
            const on = sameSplit(o.split, picked);
            const parts = typedAmountsFor(working, o.split, amount) ?? splitAmounts(amount, o.split);
            return (
              <Pressable
                key={o.key}
                onPress={() => setPicked(o.split)}
                style={[
                  st.option,
                  {
                    borderColor: on ? p.accent : p.line,
                    borderWidth: on ? 2 : 1,
                  },
                ]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <View style={st.optionTop}>
                  <View
                    style={[
                      st.radio,
                      {
                        borderColor: on ? p.accent : p.isDark ? 'rgba(255,255,255,0.25)' : '#DCE5E0',
                      },
                    ]}
                  >
                    {on && <View style={[st.radioDot, { backgroundColor: p.accent }]} />}
                  </View>
                  <Text style={[st.optionLabel, { color: p.ink }]}>
                    {o.mine ? 'My split ' : splitLabel(o.split).replace(/·/g, ' · ')}
                    {o.mine && <Text style={{ color: p.muted, fontWeight: '600' }}>{splitLabel(o.split)}</Text>}
                  </Text>
                  {o.mine && (
                    <Pressable
                      onPress={() => {
                        setEditor(editorFor(o.split, working.customMode, amount, typedAmountsFor(working, o.split, amount)));
                        setEditing(true);
                      }}
                      hitSlop={8}
                      style={[st.iconBtn, { backgroundColor: p.fieldBg }]}
                      accessibilityRole="button"
                      accessibilityLabel="Edit my split"
                    >
                      <Feather name="edit-2" size={13} color={p.ink} />
                    </Pressable>
                  )}
                </View>
                <View style={{ marginTop: 10 }}>
                  <SplitBar split={o.split} height={8} />
                </View>
                {on && amount > 0 && (
                  <View style={st.optionAmts}>
                    <Text style={[st.optionAmt, { color: p.c.need }]}>{inr(parts.needs)}</Text>
                    <Text style={[st.optionAmt, { color: p.c.want }]}>{inr(parts.wants)}</Text>
                    <Text style={[st.optionAmt, { color: p.c.save }]}>{inr(parts.savings)}</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => {
              setEditor(editorFor(picked, working.customMode, amount));
              setEditing(true);
            }}
            style={[st.newSplit, { borderColor: p.isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]}
            accessibilityRole="button"
          >
            <Feather name="plus" size={15} color={p.accent} />
            <Text style={[st.newSplitText, { color: p.accent }]}>New split</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              onClose();
              onOpenSort();
            }}
            style={[st.sortLink, { borderColor: p.line }]}
            accessibilityRole="button"
          >
            <Feather name="sliders" size={15} color={p.ink} />
            <Text style={[st.sortLinkText, { color: p.ink }]}>Needs, wants or savings?</Text>
            <Feather name="chevron-right" size={16} color={p.muted} />
          </Pressable>
        </>
      )}

      {fitError ? <Text style={[st.fitError, { color: p.danger }]}>{fitError}</Text> : null}
      <PrimaryButton label="Use this split" disabled={(editing ? !read.ok : false) || !!fitError} onPress={use} />
      {editing ? (
        <Pressable onPress={() => setEditing(false)} hitSlop={8} style={st.textBtn} accessibilityRole="button">
          <Text style={[st.link, { color: p.muted }]}>Back</Text>
        </Pressable>
      ) : (
        <Pressable
          onPress={() => {
            save({ ...working, active: false, dismissedAt: Date.now() });
            onClose();
          }}
          hitSlop={8}
          style={st.textBtn}
          accessibilityRole="button"
        >
          <Text style={[st.link, { color: p.muted }]}>Turn off plan</Text>
        </Pressable>
      )}
    </View>
  );
};

/* ---------------- needs-or-wants sheet ---------------- */

export const SortSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  heading: Heading;
  categories: string[];
}> = ({ visible, onClose, heading, categories }) => (
  <PlanSheet visible={visible} onClose={onClose} scroll={false}>
    {visible && <SortSheetBody onClose={onClose} heading={heading} categories={categories} />}
  </PlanSheet>
);

const SortSheetBody: React.FC<{
  onClose: () => void;
  heading: Heading;
  categories: string[];
}> = ({ onClose, heading, categories }) => {
  const p = usePalette();
  const { working, moveCategory } = useSalaryPlan();
  const buckets = working.buckets;
  const [moveError, setMoveError] = useState('');

  // Saved on every tap. A move can't push the part it moves into past its rupees
  const setSide = (cat: string, side: Bucket) => setMoveError(moveCategory(cat, side) ?? '');

  return (
    <View style={{ flexShrink: 1 }}>
      <Text style={[st.sheetTitle, { color: p.ink, marginBottom: 6 }, heading]}>Needs, wants or savings?</Text>
      {categories.length === 0 && <Text style={[st.small, { color: p.muted, marginTop: 4 }]}>No spending this cycle yet.</Text>}
      {/* Only the list scrolls; the title and Done stay put */}
      <ScrollView style={{ flexShrink: 1 }} bounces={false} showsVerticalScrollIndicator={false}>
        {categories.map((cat, i) => {
          const side = bucketOf(cat, buckets);
          const label = getCategory(cat).label;
          return (
            <View
              key={cat}
              style={[
                st.sortRow,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: p.line,
                },
              ]}
            >
              <CategoryIcon category={cat} variant="soft" size={36} />
              <Text style={[st.sortName, { color: p.ink }]} numberOfLines={1}>
                {label}
              </Text>
              <View
                style={[st.seg, { backgroundColor: p.fieldBg }]}
                accessibilityRole="radiogroup"
                accessibilityLabel={`${label} counts as`}
              >
                {(['need', 'want', 'save'] as const).map((b) => {
                  const on = side === b;
                  const col = b === 'need' ? p.c.need : b === 'want' ? p.c.want : p.c.save;
                  const bg = b === 'need' ? p.c.needBg : b === 'want' ? p.c.wantBg : p.c.saveBg;
                  return (
                    <Pressable
                      key={b}
                      onPress={() => setSide(cat, b)}
                      style={[st.segBtn, on && { backgroundColor: bg }]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Text
                        style={[
                          st.segText,
                          {
                            color: on ? col : p.muted,
                            fontWeight: on ? '800' : '600',
                          },
                        ]}
                      >
                        {b === 'need' ? 'Need' : b === 'want' ? 'Want' : 'Save'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
      </ScrollView>
      {moveError ? <Text style={[st.fitError, { color: p.danger }]}>{moveError}</Text> : null}
      <PrimaryButton
        label="Done"
        onPress={onClose}
      />
    </View>
  );
};

export type { SalaryPlan };

const st = StyleSheet.create({
  card: { marginTop: 12, borderWidth: 1, borderRadius: 24 },
  close: { position: 'absolute', top: 14, right: 14, zIndex: 1, padding: 4 },
  setupTitle: { fontSize: 22, letterSpacing: -0.4, textAlign: 'center' },
  salaryBox: {
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  salaryAmt: { fontSize: 20, fontWeight: '800' },
  salaryInput: {
    marginTop: 16,
    height: 58,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  salaryRupee: { fontSize: 20, fontWeight: '800' },
  salaryField: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  small: { fontSize: 12.5, marginTop: 1 },
  fitError: { fontSize: 13, fontWeight: '600', lineHeight: 18, marginTop: 12, marginBottom: -4 },
  link: { fontSize: 13, fontWeight: '700' },
  chips: { flexDirection: 'row', gap: 6, marginTop: 16 },
  chip: {
    flex: 1,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  chipText: { fontSize: 12.5 },
  threeCols: { flexDirection: 'row', marginTop: 10 },
  colLabel: { fontSize: 12, fontWeight: '700' },
  colAmt: { fontSize: 16, fontWeight: '800', marginTop: 1 },
  primary: {
    marginTop: 18,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontSize: 15, fontWeight: '700' },
  slimLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  planTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  planSalary: { fontSize: 24, letterSpacing: -0.5, marginTop: 1, flexShrink: 1 },
  planCard: { padding: 16, borderRadius: 26 },
  // Same corners and spacing as the green month card it sits beside, filling its height
  planCardCompact: { flex: 1, marginTop: 10, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 12 },
  planTopCompact: { alignItems: 'center' },
  salaryInline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  salaryLabelCompact: { fontSize: 12 },
  planSalaryCompact: { fontSize: 16, marginTop: 0, letterSpacing: -0.3 },
  splitPillCompact: { height: 26, paddingHorizontal: 9, borderRadius: 13 },
  splitPillTextCompact: { fontSize: 11.5 },
  tilesCompact: { flex: 1, marginTop: 10, gap: 10 },
  tileCompact: { flex: 1, borderRadius: 16, overflow: 'hidden' },
  tileTopCompact: { paddingTop: 9, paddingHorizontal: 10 },
  tileNameCompact: { fontSize: 11.5 },
  tileShareCompact: { fontSize: 10 },
  tileBottomCompact: { left: 10, right: 10, bottom: 9 },
  tileAmountCompact: { fontSize: 14, letterSpacing: -0.2 },
  tileWordCompact: { fontSize: 10.5 },
  sortLink: { marginTop: 10, height: 48, borderRadius: 18, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  sortLinkText: { flex: 1, fontSize: 14, fontWeight: '700' },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 14 },
  tile: { flex: 1, height: TILE_HEIGHT, borderRadius: 20, overflow: 'hidden' },
  tileFill: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: 3 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, paddingHorizontal: 12 },
  tileName: { fontSize: 12.5, fontWeight: '800' },
  tileShare: { fontSize: 11, fontWeight: '800', opacity: 0.8 },
  tilePlanned: { fontSize: 13, fontWeight: '700', opacity: 0.72, paddingHorizontal: 12, marginTop: 2 },
  tileBottom: { position: 'absolute', left: 12, right: 12, bottom: 12 },
  tileAmount: { fontSize: 19, letterSpacing: -0.4 },
  tileWord: { fontSize: 12, fontWeight: '600', marginTop: 1 },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitPill: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  splitPillText: { fontSize: 12.5, fontWeight: '800' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rowTitle: { fontSize: 14.5, fontWeight: '700' },
  bucketHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 18,
    paddingBottom: 8,
    paddingHorizontal: 4,
  },
  bucketPill: { paddingVertical: 3, paddingHorizontal: 9, borderRadius: 10 },
  bucketPillText: { fontSize: 12, fontWeight: '800' },
  bucketRight: { fontSize: 13, fontWeight: '700' },
  group: { borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  partHead: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 },
  partHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  partDot: { width: 8, height: 8, borderRadius: 4 },
  partName: { fontSize: 14, fontWeight: '800' },
  partPct: { fontSize: 12, fontWeight: '700' },
  partUsed: { fontSize: 12.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  partDrop: { fontSize: 12, fontWeight: '800' },
  partMeter: { marginTop: 10, height: 4, borderRadius: 2, overflow: 'hidden' },
  sixDots: { gap: 3 },
  sixDotsRow: { flexDirection: 'row', gap: 3 },
  sixDot: { width: 3.4, height: 3.4, borderRadius: 1.7 },
  saveRow: { paddingVertical: 13, paddingHorizontal: 16 },
  saveTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  saveIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tip: {
    marginTop: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tipText: { flex: 1, fontSize: 13 },
  saveFooter: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingLeft: 16, paddingRight: 12 },
  saveFooterText: { flex: 1, fontSize: 13 },
  saveNow: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingHorizontal: 14, borderRadius: 17 },
  saveNowText: { fontSize: 12.5, fontWeight: '700' },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(7,17,13,0.55)',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 20,
  },
  grabber: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginBottom: 18,
  },
  sheetTitle: { fontSize: 22, letterSpacing: -0.4 },
  legend: { flexDirection: 'row', gap: 14, marginTop: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { fontSize: 12, fontWeight: '700' },
  option: {
    marginTop: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  optionTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  optionLabel: { flex: 1, fontSize: 15, fontWeight: '800' },
  optionAmts: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 7,
  },
  optionAmt: { fontSize: 12, fontWeight: '700' },
  newSplit: {
    marginTop: 10,
    height: 48,
    borderRadius: 18,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  newSplitText: { fontSize: 14, fontWeight: '700' },
  textBtn: { alignSelf: 'center', marginTop: 12, padding: 4 },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  sortName: { flex: 1, fontSize: 15, fontWeight: '600' },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 12 },
  segBtn: {
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: { fontSize: 12.5 },
});

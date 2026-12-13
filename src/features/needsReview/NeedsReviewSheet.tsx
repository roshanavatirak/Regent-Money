// Payments we weren't sure about (credits that may not be money in, older spends that may not
// be money out): answer each one. Same look as ReviewTransactionsModal. Until answered they
// are left out of the totals (utils/budget.ts).

import React, { useEffect, useMemo, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { format } from 'date-fns';
import { useTheme, useIncomeStore, useTransactionStore, useBankStore, useGoalsStore } from '../../store';
import type { PaymentGoalLink } from '../goals/goalLink';
import { CategoryIcon } from '../../components/CategoryIcon';
import { TagPaymentModal } from '../../components/TagPaymentModal';
import { getCategory } from '../../constants/categories';
import { niceName } from '../../constants/bankBrand';
import {
  reviewRowsFrom,
  answerWords,
  isSpend,
  heldTotal,
  reviewHint,
  categoryForMoneyIn,
  MONEY_IN_CATEGORIES,
  type ReviewAnswer,
} from './needsReviewModel';
import { answerReviews } from './answerReview';
import { useAutoFixStore } from './autoFixStore';
import { fixWhy, liveFixes } from './autoFixModel';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const money = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** remember: apply the answer to future SMS of the same template (on unless unticked). */
type Draft = { answer: ReviewAnswer; category?: string; remember?: boolean; goal?: PaymentGoalLink | null };

export const NeedsReviewSheet: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };

  const incomeRecords = useIncomeStore((s) => s.incomeRecords);
  const transactions = useTransactionStore((s) => s.transactions);
  const bankProfiles = useBankStore((s) => s.bankProfiles);
  const goals = useGoalsStore((s) => s.goals);
  const rows = useMemo(
    () => reviewRowsFrom(incomeRecords as any[], transactions as any[]) as any[],
    [incomeRecords, transactions],
  );

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [tagFor, setTagFor] = useState<string | null>(null);
  const [errorText, setErrorText] = useState('');

  // Rows the re-check removed on its own; opening the sheet counts as having seen them
  const fixes = useAutoFixStore((st) => st.fixes);
  const undoFix = useAutoFixStore((st) => st.undo);
  const markAllSeen = useAutoFixStore((st) => st.markAllSeen);
  const shownFixes = useMemo(() => liveFixes(fixes, Date.now()), [fixes]);
  useEffect(() => {
    if (visible) markAllSeen();
  }, [visible, markAllSeen]);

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

  if (!visible) return null;

  const openId = expandedId ?? rows.find((r) => !drafts[r.id])?.id ?? null;
  const answered = rows.filter((r) => drafts[r.id]);
  const unsettled = rows.filter((r) => drafts[r.id]?.answer !== 'money_in');
  const heldIn = heldTotal(unsettled.filter((r) => !isSpend(r)));
  const heldOut = heldTotal(unsettled.filter((r) => isSpend(r)));
  const hasSpends = rows.some((r) => isSpend(r));
  const hasCredits = rows.some((r) => !isSpend(r));
  const bankName = (id?: string | null) => {
    const b = id ? bankProfiles.find((p) => p.id === id) : null;
    return b ? niceName(b.bankName) || b.bankName : 'Not linked';
  };

  const setDraft = (id: string, d: Draft) => setDrafts((cur) => ({ ...cur, [id]: d }));

  const save = () => {
    if (answered.length === 0) return;
    try {
      answerReviews(
        answered.map((row) => ({
          row,
          answer: drafts[row.id].answer,
          category: drafts[row.id].category,
          remember: drafts[row.id].remember !== false,
          goal: drafts[row.id].answer === 'money_in' ? drafts[row.id].goal ?? null : null,
        })),
      );
      setDrafts({});
      setExpandedId(null);
      if (answered.length === rows.length) onClose();
    } catch (e: any) {
      setErrorText(e?.message || 'Could not save. Try again.');
    }
  };

  const tagRow = tagFor ? rows.find((r) => r.id === tagFor) : null;

  const renderRow = (row: (typeof rows)[number], idx: number) => {
    const open = openId === row.id;
    const draft = drafts[row.id];
    const hint = reviewHint(row);
    const words = answerWords(row);
    const spend = isSpend(row);
    const name = niceName(row.source || row.merchant) || (spend ? 'Payment' : 'Credit');
    const when = format(new Date(Number(row.timestamp)), 'd MMM, HH:mm');
    const chosen = draft?.answer === 'money_in' ? categoryForMoneyIn(row, draft.category) : null;
    const cats = chosen && !MONEY_IN_CATEGORIES.includes(chosen) ? [chosen, ...MONEY_IN_CATEGORIES] : MONEY_IN_CATEGORIES;

    return (
      <Animated.View
        key={row.id}
        layout={LinearTransition.duration(200)}
        style={idx < rows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }}
      >
        <Pressable
          onPress={() => setExpandedId(open ? '' : row.id)}
          style={s.row}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
        >
          <CategoryIcon
            category={spend ? row.category || 'miscellaneous' : draft?.answer === 'money_in' ? chosen! : 'money_received'}
            variant="soft"
            size={38}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={s.nameRow}>
              <Text style={[s.name, { color: ink }]} numberOfLines={1}>{name}</Text>
              {draft ? (
                <View style={[s.tag, { backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }]}>
                  <Text style={[s.tagText, { color: green }]}>{draft.answer === 'money_in' ? words.yes : words.no}</Text>
                </View>
              ) : (
                <View style={[s.tag, { backgroundColor: isDark ? 'rgba(245,159,0,0.18)' : '#FFF1D6' }]}>
                  <Text style={[s.tagText, { color: isDark ? '#FFD27A' : '#8A5A00' }]}>{hint.tag}</Text>
                </View>
              )}
            </View>
            <Text style={[s.meta, { color: muted }]} numberOfLines={1}>{when} · {bankName(row.bankProfileId)}</Text>
          </View>
          <Text
            style={[
              s.amt,
              { color: draft?.answer === 'not_money_in' ? muted : spend ? ink : green },
              draft?.answer === 'not_money_in' && s.struck,
            ]}
          >
            {spend ? '−' : '+'}
            {money(Number(row.amount) || 0)}
          </Text>
        </Pressable>

        {open && (
          <Animated.View entering={FadeIn.duration(200)} style={[s.editor, { backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#FBFCFB' }]}>
            <Text style={[s.why, { color: muted }]}>{hint.why}</Text>
            <View accessibilityRole="radiogroup" style={[s.seg, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#E9EFEB' }]}>
              {(['money_in', 'not_money_in'] as const).map((a) => {
                const on = draft?.answer === a;
                return (
                  <Pressable
                    key={a}
                    onPress={() => setDraft(row.id, { answer: a, category: draft?.category, remember: draft?.remember, goal: draft?.goal })}
                    style={[s.segBtn, on && { backgroundColor: isDark ? '#1E3329' : '#FFFFFF' }]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                  >
                    <Text style={[s.segText, { color: on ? ink : muted }, on && { fontWeight: '700' }]}>
                      {a === 'money_in' ? words.yes : words.no}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {draft?.answer === 'money_in' && !spend && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.cats}>
                {cats.map((c) => {
                  const on = chosen === c;
                  return (
                    <Pressable
                      key={c}
                      onPress={() => setDraft(row.id, { answer: 'money_in', category: c, remember: draft?.remember, goal: draft?.goal })}
                      style={[s.cat, on ? { backgroundColor: accent, borderColor: accent } : { backgroundColor: surface, borderColor: field }]}
                    >
                      <Text style={[s.catText, { color: on ? accentInk : ink }, on && { fontWeight: '700' }]}>{getCategory(c).label}</Text>
                    </Pressable>
                  );
                })}
                <Pressable onPress={() => setTagFor(row.id)} style={[s.cat, { backgroundColor: surface, borderColor: field }]}>
                  <Text style={[s.catText, { color: ink }]}>More</Text>
                </Pressable>
              </ScrollView>
            )}
            {draft && row.templateKey ? (
              <Pressable
                onPress={() => setDraft(row.id, { ...draft, remember: draft.remember === false })}
                style={s.remember}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: draft.remember !== false }}
              >
                <Text style={[s.rememberText, { color: ink }]}>Treat messages like this the same way</Text>
                <View
                  style={[
                    s.check,
                    draft.remember !== false ? { backgroundColor: accent, borderColor: accent } : { borderColor: field },
                  ]}
                >
                  {draft.remember !== false && <Feather name="check" size={13} color={accentFg} />}
                </View>
              </Pressable>
            ) : null}
          </Animated.View>
        )}
      </Animated.View>
    );
  };

  return (
    <Modal visible animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={[s.container, { backgroundColor: pageBg, maxHeight: windowHeight * 0.94 }]}>
          <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#C9D4CE' }]} />

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
            <View style={s.head}>
              <View style={{ flex: 1 }}>
                <Text style={[s.title, { color: ink }, heading]}>
                  {rows.length === 0 ? 'All checked' : `${rows.length} payment${rows.length === 1 ? '' : 's'} to check`}
                </Text>
                <Text style={[s.sub, { color: muted }]}>
                  {rows.length === 0
                    ? 'Nothing is waiting for an answer.'
                    : hasSpends && !hasCredits
                      ? 'We weren’t sure these are money out, so they’re not counted yet.'
                      : hasSpends
                        ? 'We weren’t sure these are real payments, so they’re not counted yet.'
                        : 'We weren’t sure these are money in, so they’re not counted yet.'}
                </Text>
              </View>
              <Pressable onPress={onClose} style={[s.close, { backgroundColor: surface }]} accessibilityLabel="Close">
                <Feather name="x" size={18} color={ink} />
              </Pressable>
            </View>

            {rows.length > 0 && (
              <>
                <Animated.View entering={FadeInDown.duration(350)} style={s.hold}>
                  <View pointerEvents="none" style={s.holdRing} />
                  <Text style={s.holdTitle}>Left out of your totals</Text>
                  <View style={s.holdRow}>
                    {hasCredits && (
                      <View style={{ flex: 1 }}>
                        <Text style={s.holdLabel}>{hasSpends ? 'Money in on hold' : 'On hold'}</Text>
                        <Text style={[s.holdValue, heading]} numberOfLines={1} adjustsFontSizeToFit>{money(heldIn)}</Text>
                      </View>
                    )}
                    {hasSpends && (
                      <View style={{ flex: 1 }}>
                        <Text style={s.holdLabel}>{hasCredits ? 'Money out on hold' : 'On hold'}</Text>
                        <Text style={[s.holdValue, heading]} numberOfLines={1} adjustsFontSizeToFit>{money(heldOut)}</Text>
                      </View>
                    )}
                  </View>
                  <Text style={s.holdNote}>Answer below. Only what you confirm is counted.</Text>
                </Animated.View>

                <View style={s.listHead}>
                  <Text style={[s.listCount, { color: muted }]}>{answered.length} of {rows.length} answered</Text>
                  <Pressable
                    onPress={() => setDrafts(Object.fromEntries(rows.map((r) => [r.id, { answer: 'not_money_in' as const }])))}
                    hitSlop={8}
                  >
                    <Text style={[s.link, { color: green }]}>{hasSpends ? 'None of these are real' : 'Not money in for all'}</Text>
                  </Pressable>
                </View>

                <View style={[s.list, { backgroundColor: surface, borderColor: line }]}>{rows.map(renderRow)}</View>
              </>
            )}

            {shownFixes.length > 0 && (
              <>
                <View style={s.listHead}>
                  <Text style={[s.listCount, { color: muted }]}>Fixed automatically</Text>
                </View>
                <View style={[s.list, { backgroundColor: surface, borderColor: line }]}>
                  {shownFixes.map((f, idx) => {
                    const r = f.row;
                    const spend = f.ledger === 'transaction';
                    return (
                      <Animated.View
                        key={f.rowId}
                        layout={LinearTransition.duration(200)}
                        style={[s.row, idx < shownFixes.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}
                      >
                        <CategoryIcon category={r.category || (spend ? 'miscellaneous' : 'money_received')} variant="soft" size={38} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[s.name, { color: ink }]} numberOfLines={1}>
                            {niceName(r.source || r.merchant) || (spend ? 'Payment' : 'Credit')}
                          </Text>
                          <Text style={[s.meta, { color: muted }]} numberOfLines={2}>
                            {fixWhy(f)} · {format(new Date(Number(r.timestamp) || f.fixedAt), 'd MMM')}
                          </Text>
                        </View>
                        <Text style={[s.amt, s.struck, { color: muted }]}>
                          {spend ? '−' : '+'}
                          {money(Number(r.amount) || 0)}
                        </Text>
                        <Pressable
                          onPress={() => undoFix(f.rowId)}
                          hitSlop={8}
                          style={[s.undo, { borderColor: field }]}
                          accessibilityRole="button"
                          accessibilityLabel={`Undo. Puts ${niceName(r.source || r.merchant) || 'this entry'} back`}
                        >
                          <Text style={[s.undoText, { color: ink }]}>Undo</Text>
                        </Pressable>
                      </Animated.View>
                    );
                  })}
                </View>
                <Text style={[s.fixNote, { color: muted }]}>
                  These came off your totals and balance. Undo puts one back.
                </Text>
              </>
            )}
          </ScrollView>

          <View style={[s.footer, { borderTopColor: line, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
            {errorText ? (
              <View style={s.errorRow}>
                <Feather name="alert-circle" size={14} color={red} />
                <Text style={[s.errorText, { color: red }]}>{errorText}</Text>
              </View>
            ) : null}
            <Pressable
              onPress={rows.length === 0 ? onClose : save}
              disabled={rows.length > 0 && answered.length === 0}
              style={({ pressed }) => [
                s.cta,
                { backgroundColor: accent, opacity: rows.length === 0 || answered.length ? 1 : 0.5 },
                pressed && { transform: [{ scale: 0.98 }] },
              ]}
              accessibilityRole="button"
            >
              <Text style={[s.ctaText, { color: accentFg }]}>
                {rows.length === 0
                  ? 'Done'
                  : answered.length
                    ? `Save ${answered.length} answer${answered.length === 1 ? '' : 's'}`
                    : 'Answer to save'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {tagRow && (
        <TagPaymentModal
          visible
          onClose={() => setTagFor(null)}
          selectedTag={categoryForMoneyIn(tagRow, drafts[tagRow.id]?.category)}
          onSelectTag={(tag, _rule, extra) => {
            setDraft(tagRow.id, { answer: 'money_in', category: tag, remember: drafts[tagRow.id]?.remember, goal: extra?.goal ?? null });
            setTagFor(null);
          }}
          merchantName={(tagRow as any).source || undefined}
          transactionType="credit"
          goal={{ goals, ownAccountId: (tagRow as any).bankProfileId || null, amount: Math.abs(Number((tagRow as any).amount) || 0), initial: drafts[tagRow.id]?.goal ?? null, txnId: tagRow.id, counted: false }}
          isDark={isDark}
          colors={colors}
        />
      )}
    </Modal>
  );
};

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  container: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 10, overflow: 'hidden', width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 14 },

  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 4 },
  title: { fontSize: 24, letterSpacing: -0.5 },
  sub: { fontSize: 14, marginTop: 2, lineHeight: 19 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },

  hold: { marginTop: 16, borderRadius: 24, backgroundColor: FOREST, padding: 16, overflow: 'hidden' },
  holdRing: { position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 1, borderColor: 'rgba(184,243,107,0.16)', right: -60, top: -80 },
  holdTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  holdRow: { flexDirection: 'row', gap: 12, marginTop: 12 },
  holdLabel: { color: '#B5CEC1', fontSize: 12 },
  holdValue: { color: LIME, fontSize: 24, letterSpacing: -0.4, marginTop: 2 },
  holdNote: { color: '#B5CEC1', fontSize: 12, lineHeight: 17, marginTop: 10 },

  listHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4, paddingTop: 18, paddingBottom: 8 },
  listCount: { fontSize: 13, fontWeight: '700' },
  link: { fontSize: 13, fontWeight: '600' },
  list: { borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  tag: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  tagText: { fontSize: 11, fontWeight: '700' },
  meta: { fontSize: 12, marginTop: 2 },
  amt: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  struck: { textDecorationLine: 'line-through' },

  editor: { paddingHorizontal: 14, paddingBottom: 14 },
  why: { fontSize: 13, lineHeight: 18, paddingTop: 4 },
  seg: { flexDirection: 'row', borderRadius: 14, padding: 3, marginTop: 10 },
  segBtn: { flex: 1, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 13, fontWeight: '600' },
  cats: { gap: 6, paddingTop: 10 },
  cat: { height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, justifyContent: 'center' },
  catText: { fontSize: 12, fontWeight: '600' },
  remember: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, minHeight: 32 },
  rememberText: { flex: 1, fontSize: 13, fontWeight: '600' },
  check: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  undo: { height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, justifyContent: 'center' },
  undoText: { fontSize: 12, fontWeight: '700' },
  fixNote: { fontSize: 12, lineHeight: 17, paddingHorizontal: 4, paddingTop: 8 },

  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  errorText: { flex: 1, fontSize: 13, fontWeight: '600' },
  cta: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontSize: 16, fontWeight: '700' },
});

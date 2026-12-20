// Review a global scan before importing: the same screen as ReviewTransactionsModal, plus the
// account on every row (tap to change, or pick one when the scan couldn't tell), self
// transfers as one row (HDFC → SBI), and each account's balance before and after.

import React, { useMemo, useState } from 'react';
import { Modal, View, Text, Pressable, TextInput, ScrollView, ActivityIndicator, StyleSheet, Platform, useWindowDimensions } from 'react-native';
import { ToggleSquash } from '../../components/ToggleSquash';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';
import { SuccessCheck } from '../../components/SuccessCheck';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { format } from 'date-fns';
import { useTheme, useBankStore, useGoalsStore, useTransactionStore, useIncomeStore } from '../../store';
import { savedEntries } from '../../utils/savedEntries';
import { goalService } from '../../services/goalService';
import { syncService } from '../../services/syncService';
import { CategoryIcon } from '../../components/CategoryIcon';
import { BankIcon } from '../../components/BankIcon';
import { TagPaymentModal } from '../../components/TagPaymentModal';
import { DateTimePickerSheet } from '../../components/DateTimePickerSheet';
import { getCategory } from '../../constants/categories';
import { getBankCode, niceName } from '../../constants/bankBrand';
import { isCashProfile } from '../../services/cashService';
import { SavedEntryNote } from '../../components/SavedEntryNote';
import { AccountPickerSheet } from './AccountPickerSheet';
import { saveGlobal, type ScanRowResult } from './globalScanService';
import {
  balanceFlows,
  buildReviewItems,
  buildSavePayload,
  itemProblem,
  markDuplicates,
  shortAccount,
  totals,
  type ReviewItem,
} from './reviewModel';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const OUT_CATS = ['food', 'groceries', 'shopping', 'transport', 'bills', 'entertainment', 'medical', 'miscellaneous'];
const IN_CATS = ['salary', 'money_received', 'investment', 'cashback', 'refund', 'interest', 'self_transfer'];

const money = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const rowDate = (i: Pick<ReviewItem, 'date' | 'time'>) => {
  const d = new Date(`${i.date}T${(i.time || '12:00').slice(0, 5)}:00`);
  return isNaN(d.getTime()) ? new Date() : d;
};
const normMerchant = (m: string) => m.toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();

type PickerTarget = { key: string; side: 'account' | 'from' | 'to' } | null;

type Props = {
  visible: boolean;
  rows: ScanRowResult[];
  /** "From 3 screenshots" */
  sourceLabel: string;
  importedFrom: 'image' | 'statement';
  onClose: () => void;
  onLinkAccount?: () => void;
};

export const GlobalReviewModal: React.FC<Props> = ({ visible, rows, sourceLabel, importedFrom, onClose, onLinkAccount }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };
  const storeAccounts = useBankStore((s) => s.bankProfiles);
  const accounts = useMemo(() => storeAccounts || [], [storeAccounts]);
  const goals = useGoalsStore((s) => s.goals);

  // Mounted fresh for each scan (AddTransactionHub renders it only while reviewing)
  const transactions = useTransactionStore((s) => s.transactions);
  const income = useIncomeStore((s) => s.incomeRecords);
  const saved = useMemo(() => savedEntries(transactions, income), [transactions, income]);
  const [items, setRawItems] = useState<ReviewItem[]>(() => markDuplicates(buildReviewItems(rows), saved));
  // Every edit (account, amount, date, name) checks again for entries already saved
  const setItems = (change: (prev: ReviewItem[]) => ReviewItem[]) => setRawItems((prev) => markDuplicates(change(prev), saved));
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [updateBalance, setUpdateBalance] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [invalidKey, setInvalidKey] = useState<string | null>(null);
  const [dateFor, setDateFor] = useState<string | null>(null);
  const [tagFor, setTagFor] = useState<string | null>(null);
  const [picker, setPicker] = useState<PickerTarget>(null);
  const [rules, setRules] = useState<Record<string, { merchant: string; bankProfileId: string }>>({});
  const [done, setDone] = useState<{ count: number; names: string; transfer: number } | null>(null);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const short = (id: string | null) => shortAccount(id ? (byId.get(id) as any) : null);

  const update = (key: string, patch: Partial<ReviewItem>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
    if (invalidKey === key) {
      setInvalidKey(null);
      setErrorText('');
    }
  };

  const selected = items.filter((i) => i.selected);
  const sums = useMemo(() => totals(items), [items]);
  const flows = useMemo(() => balanceFlows(items, accounts as any), [items, accounts]);
  const needCount = items.filter((i) => i.kind === 'row' && i.accountState !== 'confirmed').length;
  const dupCount = items.filter((i) => i.duplicate === 'certain').length;
  const maybeCount = items.filter((i) => i.duplicate === 'possible').length;
  const unclearCount = items.filter((i) => i.uncertain.length > 0).length;

  /* ---------------- Actions ---------------- */

  const toggle = (it: ReviewItem) => {
    if (!it.selected && itemProblem(it)?.startsWith('Pick')) {
      // Can't import without an account: ask for it instead of ticking
      setPicker({ key: it.key, side: it.kind === 'row' ? 'account' : !it.fromId && !it.existingDebitId ? 'from' : 'to' });
      return;
    }
    update(it.key, { selected: !it.selected });
  };

  const pick = (id: string, remember: boolean) => {
    if (!picker) return;
    const target = items.find((i) => i.key === picker.key);
    if (!target) return setPicker(null);
    if (picker.side === 'account') {
      const merchant = normMerchant(target.merchant);
      setItems((prev) =>
        prev.map((it) => {
          if (it.key === target.key) return { ...it, accountId: id, accountState: 'confirmed', accountReason: 'You picked this account', selected: !it.duplicate || it.selected };
          // Same merchant still waiting: use the same account
          if (it.kind === 'row' && it.accountState !== 'confirmed' && merchant && normMerchant(it.merchant) === merchant) {
            return { ...it, accountId: id, accountState: 'confirmed', accountReason: 'Same as your other pick', selected: !it.duplicate || it.selected };
          }
          return it;
        }),
      );
      if (remember && target.merchant.trim()) {
        setRules((r) => ({ ...r, [normMerchant(target.merchant)]: { merchant: target.merchant.trim(), bankProfileId: id } }));
      }
    } else {
      const patch: Partial<ReviewItem> =
        picker.side === 'from' ? { fromId: id, existingDebitId: null } : { toId: id, existingCreditId: null };
      const next = { ...target, ...patch };
      update(target.key, { ...patch, selected: !itemProblem(next) && (!target.duplicate || target.selected) });
    }
    setPicker(null);
  };

  const skip = () => {
    if (picker) update(picker.key, { selected: false });
    setPicker(null);
  };

  /** "Not a transfer": back to separate entries (a side already saved stays as it is). */
  const splitTransfer = (it: ReviewItem) => {
    const parts: ReviewItem[] = [];
    const common = { ...it, kind: 'row' as const, existingDebitId: null, existingCreditId: null, fromId: null, toId: null, evidence: [], duplicate: null, duplicateOf: null, scanned: undefined };
    if (!it.existingDebitId) {
      parts.push({ ...common, key: `${it.key}_out`, type: 'debit', merchant: 'Transfer', category: 'money_transfer', accountId: it.fromId, accountState: it.fromId ? 'confirmed' : 'missing', accountReason: '', selected: !!it.fromId });
    }
    if (!it.existingCreditId) {
      parts.push({ ...common, key: `${it.key}_in`, type: 'credit', merchant: 'Transfer', category: 'money_received', accountId: it.toId, accountState: it.toId ? 'confirmed' : 'missing', accountReason: '', selected: !!it.toId });
    }
    setItems((prev) => prev.flatMap((x) => (x.key === it.key ? parts : [x])));
    setExpandedKey(null);
  };

  const addRow = () => {
    const now = new Date();
    const row: ReviewItem = {
      key: `manual_${Date.now()}`,
      kind: 'row',
      type: 'debit',
      amount: '',
      date: format(now, 'yyyy-MM-dd'),
      time: format(now, 'HH:mm'),
      merchant: '',
      category: 'miscellaneous',
      referenceId: '',
      balanceAfter: null,
      uncertain: [],
      selected: true,
      duplicate: null,
      duplicateOf: null,
      accountId: null,
      accountState: 'missing',
      accountReason: '',
      atmCashId: null,
      fromId: null,
      toId: null,
      existingDebitId: null,
      existingCreditId: null,
      evidence: [],
    };
    setItems((prev) => [...prev, row]);
    setExpandedKey(row.key);
  };

  const removeRow = (key: string) => {
    setItems((prev) => prev.filter((i) => i.key !== key));
    if (expandedKey === key) setExpandedKey(null);
  };

  const fresh = items.filter((i) => !i.duplicate);
  const allOn = fresh.length > 0 ? fresh.every((i) => i.selected) : items.some((i) => i.selected);

  const toggleAll = () => {
    // "Select all" leaves out what is already saved; those are ticked one by one
    setItems((prev) => prev.map((i) => ({ ...i, selected: allOn ? false : i.selected || (!i.duplicate && !itemProblem(i)) })));
  };

  const save = async () => {
    if (selected.length === 0) return setErrorText('Tick at least one transaction to import.');
    for (const it of selected) {
      const problem = itemProblem(it);
      if (problem) {
        setExpandedKey(it.key);
        setInvalidKey(it.key);
        return setErrorText(problem);
      }
    }
    setSaving(true);
    setErrorText('');
    try {
      const res = await saveGlobal(buildSavePayload(items, updateBalance, Object.values(rules)), importedFrom);
      await syncService.syncAfterWrite();
      // Rows tagged into a goal: link the rows the server just saved
      await goalService
        .linkImported(
          selected
            .filter((i) => i.kind === 'row' && i.goal)
            .map((i) => ({
              type: i.type,
              accountId: i.accountId,
              tag: getCategory(i.category).id,
              amount: parseFloat(i.amount),
              timestamp: new Date(`${i.date}T${(i.time || '12:00').trim().slice(0, 5)}:00`).getTime(),
              link: i.goal,
            })),
        )
        .catch(() => 0);
      const names = res.accounts
        .filter((a) => a.addedTransactionsCount + a.addedIncomeCount > 0)
        .map((a) => short(a.bankProfileId))
        .filter(Boolean);
      // Each transfer adds up to two entries (one per side); count it as one
      const transferLegs = selected
        .filter((i) => i.kind === 'transfer')
        .reduce((n, i) => n + (i.existingDebitId ? 0 : 1) + (i.existingCreditId ? 0 : 1), 0);
      const transferCountSaved = selected.filter((i) => i.kind === 'transfer').length;
      setDone({
        count: Math.max(0, res.addedTransactionsCount + res.addedIncomeCount - transferLegs) + transferCountSaved,
        names: names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '',
        transfer: selected.filter((i) => i.kind === 'transfer').reduce((n, i) => n + (parseFloat(i.amount) || 0), 0),
      });
    } catch (e: any) {
      setErrorText(e?.message || 'Couldn’t import these transactions. Try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!visible) return null;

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
  const amberBg = isDark ? 'rgba(245,159,0,0.18)' : '#FFF1D6';
  const amberInk = isDark ? '#FFD27A' : '#8A5A00';
  const mintBg = isDark ? 'rgba(184,243,107,0.16)' : '#E3F2E8';
  const mintInk = isDark ? LIME : FOREST;

  const Tag = ({ text, warn }: { text: string; warn?: boolean }) => (
    <View style={[s.tag, { backgroundColor: warn ? amberBg : mintBg }]}>
      <Text style={[s.tagText, { color: warn ? amberInk : mintInk }]} numberOfLines={1}>{text}</Text>
    </View>
  );

  const AccountField = ({ label, id, note, onPress }: { label?: string; id: string | null; note?: string; onPress: () => void }) => {
    const acct = id ? byId.get(id) : undefined;
    const cash = acct ? isCashProfile(acct) : false;
    return (
      <Pressable onPress={onPress} style={[s.acctField, { backgroundColor: surface, borderColor: id ? field : isDark ? '#FFD27A' : '#F2B544' }]} accessibilityRole="button" accessibilityLabel={`${label || 'Account'}: ${acct ? short(id) : 'not picked'}. Change`}>
        {acct ? (
          <BankIcon code={cash ? 'CASH' : getBankCode(acct.bankName)} name={acct.bankName} size={28} />
        ) : (
          <View style={[s.acctEmpty, { borderColor: isDark ? '#FFD27A' : '#F2B544' }]}>
            <Feather name="help-circle" size={14} color={amberInk} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          {!!label && <Text style={[s.acctLabel, { color: muted }]}>{label}</Text>}
          {acct ? (
            <Text style={[s.acctName, { color: ink }]} numberOfLines={1}>
              {cash ? 'Cash' : acct.bankName}
              {!cash && <Text style={{ color: muted, fontWeight: '500' }}>  •• {acct.accountNumberSuffix}</Text>}
            </Text>
          ) : (
            <Text style={[s.acctName, { color: amberInk }]}>Pick an account</Text>
          )}
          {!!note && <Text style={[s.acctNote, { color: green }]} numberOfLines={1}>{note}</Text>}
        </View>
        <View style={[s.pencil, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F2' }]}>
          <Feather name="edit-2" size={13} color={ink} />
        </View>
      </Pressable>
    );
  };

  /* ---------------- Row ---------------- */

  const renderItem = (it: ReviewItem, idx: number) => {
    const open = expandedKey === it.key;
    const isOut = it.type === 'debit';
    const amt = parseFloat(it.amount) || 0;
    const d = rowDate(it);
    const when = format(d, it.time ? 'd MMM, HH:mm' : 'd MMM');
    const bad = invalidKey === it.key;
    const isTransfer = it.kind === 'transfer';
    const unclear = it.uncertain.includes('amount') ? 'Check amount' : it.uncertain.includes('date') ? 'Check date' : it.uncertain.includes('merchant') ? 'Check name' : null;

    let accountTag: React.ReactNode = null;
    if (!isTransfer) {
      if (it.atmCashId) accountTag = <Tag text={`${short(it.accountId)} → Cash`} />;
      else if (it.accountState === 'missing' || !it.accountId) accountTag = <Tag text="Pick account" warn />;
      else if (it.accountState === 'suggested') accountTag = <Tag text={`${short(it.accountId)}?`} warn />;
      else accountTag = <Tag text={short(it.accountId)} />;
    }

    const quick = isOut ? OUT_CATS : IN_CATS;
    const catList = quick.includes(getCategory(it.category).id) ? quick : [it.category, ...quick];

    return (
      <Animated.View key={it.key} layout={LinearTransition.duration(200)} style={[idx < items.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }, bad && { backgroundColor: isDark ? 'rgba(224,49,49,0.08)' : '#FFF5F5' }]}>
        <Pressable onPress={() => setExpandedKey(open ? null : it.key)} style={[s.row, !it.selected && { opacity: 0.55 }]} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <Pressable
            onPress={() => toggle(it)}
            hitSlop={10}
            style={[s.check, it.selected ? { backgroundColor: accent, borderColor: accent } : { borderColor: field }]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: it.selected }}
            accessibilityLabel={`Include ${it.merchant || 'transaction'}`}
          >
            {it.selected && <Feather name="check" size={13} color={accentFg} />}
          </Pressable>
          <CategoryIcon category={it.category} variant="soft" size={38} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={s.nameRow}>
              <Text style={[s.name, { color: it.merchant ? ink : muted }]} numberOfLines={1}>{niceName(it.merchant) || 'Add a name'}</Text>
              {isTransfer && !it.duplicate && <Tag text="Not spending" />}
              {it.duplicate && <Tag text={it.duplicate === 'certain' ? 'Already added' : 'Possible duplicate'} warn />}
              {!!unclear && <Tag text={unclear} warn />}
            </View>
            <View style={s.metaRow}>
              <Text style={[s.meta, { color: muted }]} numberOfLines={1}>
                {when}
                {isTransfer ? ` · ${short(it.fromId) || '?'} → ${short(it.toId) || '?'}` : ''}
              </Text>
              {accountTag}
            </View>
          </View>
          <Text style={[s.amt, { color: isTransfer || isOut ? ink : green }]}>
            {amt > 0 ? `${isTransfer ? '' : isOut ? '−' : '+'}${money(amt)}` : '₹0'}
          </Text>
        </Pressable>

        {open && (
          <Animated.View entering={FadeIn.duration(200)} style={[s.editor, { backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#FBFCFB' }]}>
            {it.duplicateOf && <SavedEntryNote entry={it.duplicateOf} account={short(it.duplicateOf.bankProfileId)} isDark={isDark} />}
            {!isTransfer && (
              <View style={s.editRow}>
                <View style={[s.input, { flex: 1, backgroundColor: surface, borderColor: bad && !it.merchant.trim() ? red : field }]}>
                  <TextInput value={it.merchant} onChangeText={(v) => update(it.key, { merchant: v })} placeholder="Name, like Swiggy" placeholderTextColor={muted} style={[s.inputText, { color: ink }]} accessibilityLabel="Name" />
                </View>
                <View style={[s.input, { width: 120, backgroundColor: surface, borderColor: bad && !(amt > 0) ? red : field }]}>
                  <Text style={[s.inputPrefix, { color: muted }]}>₹</Text>
                  <TextInput value={it.amount} onChangeText={(v) => update(it.key, { amount: v.replace(/[^0-9.]/g, ''), uncertain: it.uncertain.filter((f) => f !== 'amount') })} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={muted} style={[s.inputText, { color: ink, fontWeight: '700' }]} accessibilityLabel="Amount" />
                </View>
              </View>
            )}

            <View style={s.editRow}>
              <Pressable onPress={() => setDateFor(it.key)} style={[s.input, { flex: 1, backgroundColor: surface, borderColor: field }]} accessibilityLabel="Change date and time">
                <Feather name="calendar" size={14} color={muted} />
                <Text style={[s.inputText, { color: ink }]}>{format(d, 'd MMM yyyy, HH:mm')}</Text>
              </Pressable>
              {isTransfer ? (
                <View style={[s.input, { width: 120, backgroundColor: surface, borderColor: bad && !(amt > 0) ? red : field }]}>
                  <Text style={[s.inputPrefix, { color: muted }]}>₹</Text>
                  <TextInput value={it.amount} onChangeText={(v) => update(it.key, { amount: v.replace(/[^0-9.]/g, '') })} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={muted} style={[s.inputText, { color: ink, fontWeight: '700' }]} accessibilityLabel="Amount" />
                </View>
              ) : (
                <View style={[s.seg, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#E9EFEB' }]}>
                  {(['debit', 'credit'] as const).map((t) => {
                    const on = it.type === t;
                    return (
                      <Pressable key={t} onPress={() => update(it.key, { type: t, category: t === 'credit' ? 'money_received' : 'miscellaneous' })} style={[s.segBtn, on && { backgroundColor: isDark ? '#1E3329' : '#FFFFFF' }]}>
                        <Text style={[s.segText, { color: on ? ink : muted }, on && { fontWeight: '700' }]}>{t === 'debit' ? 'Out' : 'In'}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>

            {isTransfer ? (
              <>
                <View style={{ marginTop: 8, gap: 8 }}>
                  <AccountField label="Out of" id={it.fromId} note={it.existingDebitId ? 'Already saved there' : undefined} onPress={() => setPicker({ key: it.key, side: 'from' })} />
                  <AccountField label="Into" id={it.toId} note={it.existingCreditId ? 'Already saved there' : undefined} onPress={() => setPicker({ key: it.key, side: 'to' })} />
                </View>
                {it.evidence.length > 0 && (
                  <View style={[s.evidence, { backgroundColor: mintBg }]}>
                    <Text style={[s.evidenceTitle, { color: mintInk }]}>Why this is a transfer</Text>
                    {it.evidence.map((e) => (
                      <View key={e} style={s.evidenceRow}>
                        <Feather name="check" size={12} color={green} />
                        <Text style={[s.evidenceText, { color: mintInk }]}>{e}</Text>
                      </View>
                    ))}
                  </View>
                )}
                <View style={s.editFoot}>
                  <Pressable onPress={() => splitTransfer(it)} hitSlop={8} accessibilityRole="button">
                    <Text style={[s.splitLink, { color: green }]}>Not a transfer — keep separate</Text>
                  </Pressable>
                  <Pressable onPress={() => removeRow(it.key)} hitSlop={8} accessibilityLabel="Remove this transfer">
                    <Text style={[s.remove, { color: red }]}>Remove</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View style={{ marginTop: 8 }}>
                  <AccountField id={it.accountId} note={it.accountId ? it.accountReason : undefined} onPress={() => setPicker({ key: it.key, side: 'account' })} />
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.cats} keyboardShouldPersistTaps="handled">
                  {catList.map((c) => {
                    const on = getCategory(it.category).id === getCategory(c).id;
                    return (
                      <Pressable key={c} onPress={() => update(it.key, { category: c })} style={[s.cat, on ? { backgroundColor: accent, borderColor: accent } : { backgroundColor: surface, borderColor: field }]}>
                        <Text style={[s.catText, { color: on ? accentInk : ink }, on && { fontWeight: '700' }]}>{getCategory(c).label}</Text>
                      </Pressable>
                    );
                  })}
                  <Pressable onPress={() => setTagFor(it.key)} style={[s.cat, { backgroundColor: surface, borderColor: field }]}>
                    <Text style={[s.catText, { color: ink }]}>More</Text>
                  </Pressable>
                </ScrollView>
                <View style={s.editFoot}>
                  <Text style={[s.footNote, { color: muted }]} numberOfLines={1}>
                    {it.balanceAfter != null ? `Balance after: ${money(it.balanceAfter)}` : ' '}
                  </Text>
                  <Pressable onPress={() => removeRow(it.key)} hitSlop={8} accessibilityLabel="Remove this transaction">
                    <Text style={[s.remove, { color: red }]}>Remove</Text>
                  </Pressable>
                </View>
              </>
            )}
          </Animated.View>
        )}
      </Animated.View>
    );
  };

  /* ---------------- Picker props ---------------- */

  const pickTarget = picker ? items.find((i) => i.key === picker.key) : undefined;
  const pickerProps = (() => {
    if (!picker || !pickTarget) return null;
    if (picker.side === 'account') {
      const suggested = pickTarget.accountState !== 'missing' ? pickTarget.accountId : null;
      return {
        title: pickTarget.type === 'debit' ? 'Pay from' : 'Received in',
        subtitle: `${niceName(pickTarget.merchant) || 'This transaction'} · ${pickTarget.type === 'debit' ? '−' : '+'}${money(parseFloat(pickTarget.amount) || 0)} · ${format(rowDate(pickTarget), 'd MMM')}`,
        selectedId: pickTarget.accountId,
        suggestedId: suggested,
        suggestedReason: suggested ? pickTarget.accountReason : undefined,
        rememberFor: pickTarget.merchant.trim() ? niceName(pickTarget.merchant) : undefined,
        excludeId: null,
        onSkip: skip,
      };
    }
    const from = picker.side === 'from';
    return {
      title: from ? 'Out of' : 'Into',
      subtitle: `Self transfer · ${money(parseFloat(pickTarget.amount) || 0)} · ${format(rowDate(pickTarget), 'd MMM')}`,
      selectedId: from ? pickTarget.fromId : pickTarget.toId,
      suggestedId: null,
      suggestedReason: undefined,
      rememberFor: undefined,
      excludeId: from ? pickTarget.toId : pickTarget.fromId,
      onSkip: undefined,
    };
  })();

  const dateRow = dateFor ? items.find((i) => i.key === dateFor) : null;
  const tagRow = tagFor ? items.find((i) => i.key === tagFor) : null;
  const transferCount = items.filter((i) => i.kind === 'transfer').length;

  /* ---------------- Render ---------------- */

  return (
    <Modal visible animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={s.overlay}>
        <KeyboardAvoidingView behavior="padding" style={{ width: '100%' }}>
          <View style={[s.container, { backgroundColor: pageBg, height: windowHeight * 0.94 }]}>
            <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#C9D4CE' }]} />

            {done ? (
              <Animated.View entering={FadeIn.duration(200)} style={s.successWrap}>
                <SuccessCheck />
                <Text style={[s.successTitle, { color: ink }, heading]}>
                  {done.count > 0 ? `${done.count} transaction${done.count === 1 ? '' : 's'} added` : 'Import complete'}
                </Text>
                {!!done.names && <Text style={[s.successSub, { color: muted }]}>{done.names} updated</Text>}
                {done.transfer > 0 && <Text style={[s.successNote, { color: green }]}>{money(done.transfer)} self transfer isn’t counted as spending</Text>}
                <Pressable onPress={onClose} style={[s.cta, s.successBtn, { backgroundColor: accent }]} accessibilityRole="button">
                  <Text style={[s.ctaText, { color: accentFg }]}>Done</Text>
                </Pressable>
              </Animated.View>
            ) : (
              <>
                <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
                  <View style={s.head}>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.title, { color: ink }, heading]}>
                        {items.length} transaction{items.length === 1 ? '' : 's'} found
                      </Text>
                      <Text style={[s.sub, { color: muted }]}>{sourceLabel}. Check the account on each, then import.</Text>
                    </View>
                    <Pressable onPress={onClose} style={[s.close, { backgroundColor: surface }]} accessibilityLabel="Close without importing">
                      <Feather name="x" size={18} color={ink} />
                    </Pressable>
                  </View>

                  <Animated.View entering={FadeInDown.duration(350)} style={s.tiles}>
                    <View style={[s.tile, { backgroundColor: surface, borderColor: line }]}>
                      <Text style={[s.tileLabel, { color: muted }]}>Money out</Text>
                      <Text style={[s.tileValue, { color: ink }]}>{money(sums.out)}</Text>
                    </View>
                    <View style={[s.tile, { backgroundColor: surface, borderColor: line }]}>
                      <Text style={[s.tileLabel, { color: muted }]}>Money in</Text>
                      <Text style={[s.tileValue, { color: green }]}>{money(sums.inn)}</Text>
                    </View>
                  </Animated.View>

                  {flows.length > 0 && (
                    <Animated.View entering={FadeInDown.delay(60).duration(350)} style={s.balance}>
                      <View pointerEvents="none" style={s.balanceRing} />
                      <View style={s.balanceHead}>
                        <Text style={s.balanceTitle}>Update account balance{flows.length === 1 ? '' : 's'}</Text>
                        <ToggleSquash
                          onDark
                          value={updateBalance}
                          onValueChange={setUpdateBalance}
                          accessibilityLabel="Update account balances"
                        />
                      </View>
                      {updateBalance ? (
                        <View style={{ gap: 10, marginTop: 12 }}>
                          {flows.map((f) => (
                            <View key={f.account.id} style={s.flowRow}>
                              <Text style={s.flowName} numberOfLines={1}>{short(f.account.id)}</Text>
                              <Text style={s.flowNow}>{money(f.now)}</Text>
                              <Feather name="arrow-right" size={14} color="#B5CEC1" />
                              <Text style={[s.flowAfter, heading]} numberOfLines={1} adjustsFontSizeToFit>{f.after < 0 ? '−' : ''}{money(f.after)}</Text>
                            </View>
                          ))}
                        </View>
                      ) : (
                        <Text style={s.balanceOff}>Only the transactions are added. Balances stay as they are.</Text>
                      )}
                    </Animated.View>
                  )}

                  {(needCount > 0 || dupCount > 0 || maybeCount > 0 || unclearCount > 0) && (
                    <View style={[s.note, { backgroundColor: isDark ? 'rgba(245,159,0,0.14)' : '#FFF4E0' }]}>
                      <Text style={[s.noteText, { color: ink }]}>
                        <Text style={{ fontWeight: '700' }}>
                          {[
                            needCount > 0 ? `${needCount} need${needCount === 1 ? 's' : ''} an account` : '',
                            dupCount > 0 ? `${dupCount} already added` : '',
                            maybeCount > 0 ? `${maybeCount} possible duplicate${maybeCount === 1 ? '' : 's'}` : '',
                            unclearCount > 0 ? `${unclearCount} couldn’t be read clearly` : '',
                          ]
                            .filter(Boolean)
                            .join(', ')}
                          .
                        </Text>{' '}
                        Tap a row to check it.
                      </Text>
                    </View>
                  )}

                  <View style={s.listHead}>
                    <Text style={[s.listCount, { color: muted }]}>
                      {selected.length} of {items.length} selected{transferCount ? ` · ${transferCount} transfer${transferCount === 1 ? '' : 's'}` : ''}
                    </Text>
                    {(fresh.length > 0 || allOn) && (
                      <Pressable onPress={toggleAll} hitSlop={8}>
                        <Text style={[s.link, { color: green }]}>{allOn ? 'Clear all' : 'Select all'}</Text>
                      </Pressable>
                    )}
                  </View>
                  <View style={[s.list, { backgroundColor: surface, borderColor: line }]}>{items.map(renderItem)}</View>

                  <Pressable onPress={addRow} style={[s.addRow, { borderColor: field }]} accessibilityRole="button">
                    <Feather name="plus" size={16} color={ink} />
                    <Text style={[s.addRowText, { color: ink }]}>Add a missing transaction</Text>
                  </Pressable>
                </ScrollView>

                <View style={[s.footer, { borderTopColor: line, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
                  {errorText ? (
                    <Animated.View entering={FadeIn.duration(200)} style={s.errorRow}>
                      <Feather name="alert-circle" size={14} color={red} />
                      <Text style={[s.errorText, { color: red }]}>{errorText}</Text>
                    </Animated.View>
                  ) : null}
                  <Pressable
                    onPress={save}
                    disabled={saving || selected.length === 0}
                    style={({ pressed }) => [s.cta, { backgroundColor: accent, opacity: selected.length ? 1 : 0.5 }, pressed && { transform: [{ scale: 0.98 }] }]}
                    accessibilityRole="button"
                  >
                    {saving ? (
                      <ActivityIndicator color={accentFg} />
                    ) : (
                      <Text style={[s.ctaText, { color: accentFg }]}>
                        {selected.length ? `Import ${selected.length} transaction${selected.length === 1 ? '' : 's'}` : 'Tick something to import'}
                      </Text>
                    )}
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </View>

      {pickerProps && (
        <AccountPickerSheet
          visible
          accounts={accounts}
          {...pickerProps}
          onPick={pick}
          onLinkAccount={onLinkAccount ? () => { setPicker(null); onLinkAccount(); } : undefined}
          onClose={() => setPicker(null)}
        />
      )}

      {dateRow && (
        <DateTimePickerSheet
          visible
          mode="datetime"
          title="When was this?"
          value={rowDate(dateRow)}
          maximumDate={new Date()}
          onClose={() => setDateFor(null)}
          onConfirm={(d) => {
            update(dateRow.key, { date: format(d, 'yyyy-MM-dd'), time: format(d, 'HH:mm'), uncertain: dateRow.uncertain.filter((f) => f !== 'date') });
            setDateFor(null);
          }}
        />
      )}

      {tagRow && (
        <TagPaymentModal
          visible
          onClose={() => setTagFor(null)}
          selectedTag={tagRow.category}
          onSelectTag={(tag, _rule, extra) => {
            update(tagRow.key, { category: tag, ...(extra && 'goal' in extra ? { goal: extra.goal ?? null } : {}) });
            setTagFor(null);
          }}
          merchantName={tagRow.merchant || undefined}
          transactionType={tagRow.type}
          goal={tagRow.kind === 'row' ? { goals, ownAccountId: tagRow.accountId, amount: parseFloat(tagRow.amount) || 0, initial: tagRow.goal ?? null, counted: false } : undefined}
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
  sub: { fontSize: 14, marginTop: 2 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },

  tiles: { flexDirection: 'row', gap: 10, marginTop: 16 },
  tile: { flex: 1, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12 },
  tileLabel: { fontSize: 12 },
  tileValue: { fontSize: 17, fontWeight: '700', marginTop: 2, fontVariant: ['tabular-nums'] },

  balance: { marginTop: 12, borderRadius: 24, backgroundColor: FOREST, padding: 16, overflow: 'hidden' },
  balanceRing: { position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 1, borderColor: 'rgba(184,243,107,0.16)', right: -60, top: -80 },
  balanceHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  balanceTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  flowRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flowName: { flex: 1, color: '#B5CEC1', fontSize: 13 },
  flowNow: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  flowAfter: { minWidth: 92, textAlign: 'right', color: LIME, fontSize: 18 },
  balanceOff: { color: '#D9E7DF', fontSize: 13, lineHeight: 18, marginTop: 8 },

  note: { borderRadius: 18, padding: 14, marginTop: 12 },
  noteText: { fontSize: 13, lineHeight: 18 },

  listHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4, paddingTop: 18, paddingBottom: 8 },
  listCount: { fontSize: 13, fontWeight: '700' },
  link: { fontSize: 13, fontWeight: '600' },
  list: { borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  check: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  meta: { fontSize: 12, flexShrink: 1 },
  tag: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2, flexShrink: 0 },
  tagText: { fontSize: 11, fontWeight: '700' },
  amt: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },

  editor: { paddingHorizontal: 14, paddingBottom: 14 },
  editRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  input: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12 },
  inputPrefix: { fontSize: 14, fontWeight: '700' },
  inputText: { flex: 1, fontSize: 14, fontWeight: '600', paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  seg: { flexDirection: 'row', borderRadius: 14, padding: 3 },
  segBtn: { height: 38, paddingHorizontal: 14, borderRadius: 11, justifyContent: 'center' },
  segText: { fontSize: 13, fontWeight: '600' },
  acctField: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  acctEmpty: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  acctLabel: { fontSize: 11 },
  acctName: { fontSize: 14, fontWeight: '600' },
  acctNote: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  pencil: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  evidence: { marginTop: 10, borderRadius: 14, padding: 12, gap: 6 },
  evidenceTitle: { fontSize: 12, fontWeight: '700' },
  evidenceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  evidenceText: { flex: 1, fontSize: 12 },
  splitLink: { fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
  cats: { gap: 6, paddingTop: 10 },
  cat: { height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, justifyContent: 'center' },
  catText: { fontSize: 12, fontWeight: '600' },
  editFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  footNote: { flex: 1, fontSize: 12 },
  remove: { fontSize: 13, fontWeight: '600' },

  addRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, borderRadius: 20, borderWidth: 1.5, borderStyle: 'dashed', marginTop: 12 },
  addRowText: { fontSize: 14, fontWeight: '600' },

  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  errorText: { flex: 1, fontSize: 13, fontWeight: '600' },
  cta: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontSize: 16, fontWeight: '700' },

  successWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  successTitle: { fontSize: 24, letterSpacing: -0.5, marginTop: 22, textAlign: 'center' },
  successSub: { fontSize: 14, marginTop: 6, textAlign: 'center' },
  successNote: { fontSize: 13, fontWeight: '600', marginTop: 14, textAlign: 'center' },
  successBtn: { alignSelf: 'stretch', marginTop: 32 },
});

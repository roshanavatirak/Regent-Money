// src/features/pf/PfAccountScreen.tsx
//
// PF account (docs/plans/pf-account.md, Phase 1). Design: canvas "PF account – passbook
// concepts", page "Pot options", artboard "Now and at 58", with the month slip from "C + D".
// Words stay plain: "Company" (not employer), "Salary" (not wage), "Extra" (not interest),
// "UAN" (the number on the passbook).

import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Font from 'expo-font';
import * as DocumentPicker from 'expo-document-picker';
import { isPasswordRequired, UploadError } from '../../services/uploadFile';
import { showGlobalAlert, showGlobalConfirm, useBankStore, useIncomeStore, useTheme } from '../../store';
import { chipLabel } from '../transfers/selfTransfer';
import { dismissedPairs, dismissPair, linkWithdrawalCredit } from './pfLink';
import { KeyboardSheetModal } from '../../components/KeyboardSheetModal';
import { PfLogo } from './PfLogo';
import { pfService, usePfStore, type PassbookPreview } from './pfService';
import { epfoCatchup } from './epfoCatchup';
import {
  missedMonths,
  quietSince,
  monthFromSlip,
  epfoGap,
  withdrawalCredit,
  inr,
  interestEstimate,
  interestThisYear,
  taxableContribution,
  monthKey,
  monthLabel,
  monthShort,
  pensionProgress,
  savedIn,
  shiftMonth,
  sortEntries,
  splitFromSalary,
  yearStrip,
  type PfEntry,
  type PfKind,
} from './pfLogic';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const MIST = '#B5CEC1';
const DANGER = '#C92A2A';

const cleanAmount = (t: string) => {
  let c = t.replace(/[^0-9.]/g, '');
  const parts = c.split('.');
  if (parts.length > 1) c = `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
  return c;
};
const num = (t: string) => parseFloat(t) || 0;
const dayLabel = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

type EntryDraft = {
  id?: string;
  kind: PfKind;
  dueMonth: string;
  salary: string;
  you: string;
  company: string;
  pension: string;
  amount: string;
};

/** A month over ₹1 crore, or any balance over ₹100 crore, is a typing slip: say so plainly. */
const tooBig = (d: EntryDraft): boolean => {
  const monthly = d.kind === 'contribution';
  const limit = monthly ? 1e7 : 1e9;
  return [d.salary, d.you, d.company, d.pension, d.amount].some((v) => num(v) > limit);
};

const blankDraft = (kind: PfKind, dueMonth: string): EntryDraft => ({ kind, dueMonth, salary: '', you: '', company: '', pension: '', amount: '' });

const draftOf = (e: PfEntry): EntryDraft => ({
  id: e.id,
  kind: e.kind,
  dueMonth: e.dueMonth || monthKey(new Date(e.postedAt)),
  salary: e.salary ? String(e.salary) : '',
  you: e.you ? String(e.you) : '',
  company: e.company ? String(e.company) : '',
  pension: e.pension ? String(e.pension) : '',
  amount: e.amount ? String(e.amount) : '',
});

export const PfAccountScreen = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const profile = usePfStore((s) => s.profile);
  const account = usePfStore((s) => s.account);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // First-time setup
  const [openYou, setOpenYou] = useState('');
  const [openCompany, setOpenCompany] = useState('');
  const [openPension, setOpenPension] = useState('');
  const [employer, setEmployer] = useState('');
  const [age, setAge] = useState('');
  const [last4, setLast4] = useState('');

  // Sheets
  const [slip, setSlip] = useState<PfEntry | null>(null);
  const [draft, setDraft] = useState<EntryDraft | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  // Bank credits a PF withdrawal may have become (Phase 4)
  const incomeRecords = useIncomeStore((s) => s.incomeRecords);
  const bankProfiles = useBankStore((s) => s.bankProfiles);
  const [linkTick, setLinkTick] = useState(0);

  // Passbook import: the PDF is read on the server and not kept; its password is never saved
  type PbFile = { uri: string; name?: string | null; file?: Blob; mimeType?: string | null };
  // "Read with AI" under the slip link after the AI filled the month
  const [slipByAi, setSlipByAi] = useState(false);
  const [pb, setPb] = useState<{ file: PbFile; password?: string; preview: PassbookPreview | null } | null>(null);
  const [pbAskPassword, setPbAskPassword] = useState<{ file: PbFile; wrong: boolean; for: 'passbook' | 'slip' } | null>(null);
  const [pbPassword, setPbPassword] = useState('');
  const [pbError, setPbError] = useState('');

  // Hooks stay above the setup screen's early return
  const entries = useMemo(() => sortEntries(account?.entries ?? []), [account?.entries]);

  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const displayStyle = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };
  const bg = isDark ? colors.background : '#F3F6F4';
  const card = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const ink = colors.text;
  const sub = colors.textSecondary;
  const accent = isDark ? LIME : FOREST;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await pfService.refresh();
      // New EPFO SMS since the last look fill their months
      await epfoCatchup.run();
    } catch {
      // Offline: the last copy stays on screen
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main'));

  const run = async (work: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError('');
    try {
      await work();
      after?.();
    } catch (e: any) {
      setError(e?.message || 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- header ---------------- */

  const subtitle = account
    ? [account.uanLast4 ? `UAN •• ${account.uanLast4}` : null, account.employer].filter(Boolean).join(' · ')
    : '';

  const header = (
    <View style={styles.header}>
      <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" style={[styles.backBtn, { backgroundColor: card, borderColor: line }]}>
        <Feather name="chevron-left" size={22} color={ink} />
      </Pressable>
      <PfLogo size={40} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: ink }, displayStyle]}>EPFO account</Text>
        {subtitle ? <Text style={[styles.subtitle, { color: sub }]} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {account ? (
        <Pressable
          onPress={() => setOptionsOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="More"
          style={[styles.backBtn, { backgroundColor: card, borderColor: line }]}
        >
          <Feather name="more-horizontal" size={20} color={ink} />
        </Pressable>
      ) : null}
    </View>
  );

  /* ---------------- passbook ---------------- */

  const readPassbook = async (file: PbFile, password?: string) => {
    setPbError('');
    setPb({ file, password, preview: null });
    try {
      const { preview } = await pfService.passbook(file, 'preview', password);
      setPb({ file, password, preview });
    } catch (e: any) {
      setPb(null);
      if (e instanceof UploadError && isPasswordRequired(e.body)) {
        setPbPassword('');
        setPbAskPassword({ file, wrong: !!password, for: 'passbook' });
        return;
      }
      const msg = typeof e?.body?.message === 'string' ? e.body.message : e?.message;
      showGlobalAlert('Could not read the passbook', msg || 'Try again.');
    }
  };

  const pickPassbook = async () => {
    setOptionsOpen(false);
    try {
      const doc = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
      const asset = doc.canceled ? null : doc.assets?.[0];
      if (asset) await readPassbook({ uri: asset.uri, name: asset.name, file: (asset as any).file });
    } catch {
      showGlobalAlert('Could not open the file', 'Try again.');
    }
  };

  const importPassbook = async () => {
    if (!pb?.preview) return;
    setBusy(true);
    setPbError('');
    try {
      if (!usePfStore.getState().profile) await pfService.saveAccount({});
      await pfService.passbook(pb.file, 'import', pb.password);
      setPb(null);
    } catch (e: any) {
      const msg = typeof e?.body?.message === 'string' ? e.body.message : e?.message;
      setPbError(msg || 'Could not import. Try again.');
    } finally {
      setBusy(false);
    }
  };

  // Salary slip: fills the open Add month sheet; nothing is saved until Save
  const readSlip = async (file: PbFile, password?: string) => {
    setBusy(true);
    setError('');
    try {
      const slip = await pfService.salarySlip(file, password);
      setDraft((d) => {
        if (!d) return d;
        setSlipByAi(slip.readBy === 'ai');
        const m = monthFromSlip(slip, d.dueMonth, monthKey(new Date()));
        if (!m) return d;
        return { ...d, dueMonth: m.dueMonth, salary: String(m.salary), you: String(m.you), company: String(m.company), pension: String(m.pension) };
      });
    } catch (e: any) {
      if (e instanceof UploadError && isPasswordRequired(e.body)) {
        setPbPassword('');
        setPbAskPassword({ file, wrong: !!password, for: 'slip' });
        return;
      }
      setError((typeof e?.body?.message === 'string' ? e.body.message : e?.message) || 'Could not read the slip.');
    } finally {
      setBusy(false);
    }
  };

  const pickSlip = async () => {
    try {
      const doc = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
      const asset = doc.canceled ? null : doc.assets?.[0];
      if (asset) await readSlip({ uri: asset.uri, name: asset.name, file: (asset as any).file, mimeType: asset.mimeType });
    } catch {
      setError('Could not open the file.');
    }
  };

  const shortMonth = (k: string) => new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, 1).toLocaleDateString('en-IN', { month: 'short' });

  const passbookSheets = (
    <>
      <KeyboardSheetModal visible={!!pb} onClose={() => !busy && setPb(null)}>
        <View style={[styles.sheet, { backgroundColor: card, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={[styles.grabber, { backgroundColor: line }]} />
          {!pb?.preview ? (
            <View style={{ alignItems: 'center', paddingVertical: 36, gap: 12 }}>
              <ActivityIndicator color={accent} />
              <Text style={[styles.small, { color: sub }]}>Reading your passbook</Text>
            </View>
          ) : (
            <View>
              <Text style={[styles.sheetTitle, { color: ink }, displayStyle]}>
                Passbook {pb.preview.years.map((y) => y.label).join(', ')}
              </Text>
              {pb.preview.company || pb.preview.readBy === 'ai' ? (
                <Text style={[styles.small, { color: sub, marginTop: 4 }]}>
                  {[pb.preview.company, pb.preview.readBy === 'ai' ? 'Read with AI' : null].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
              {pb.preview.years.map((y) => (
                <View key={y.label} style={[styles.pbYear, { borderColor: line }]}>
                  <Text style={[styles.pbMonths, { color: ink }]}>
                    {y.months.length ? `${y.months.length} ${y.months.length === 1 ? 'month' : 'months'} · ${y.months.map(shortMonth).join(', ')}` : 'No months'}
                  </Text>
                  {y.savings != null ? (
                    <Text style={[styles.small, { color: sub, marginTop: 2 }]}>
                      Savings {inr(y.savings)} · Pension {inr(y.pension ?? 0)}
                    </Text>
                  ) : null}
                </View>
              ))}
              {pb.preview.replaces > 0 ? (
                <Text style={[styles.small, { color: sub, marginTop: 12 }]}>
                  Replaces {pb.preview.replaces} {pb.preview.replaces === 1 ? 'month' : 'months'} you added
                </Text>
              ) : null}
              {!!pbError && <Text style={styles.error}>{pbError}</Text>}
              <Pressable
                onPress={importPassbook}
                disabled={busy}
                style={[styles.primary, { backgroundColor: FOREST, opacity: busy ? 0.6 : 1 }]}
                accessibilityRole="button"
              >
                {busy ? <ActivityIndicator color={LIME} /> : <Text style={styles.primaryText}>Import</Text>}
              </Pressable>
            </View>
          )}
        </View>
      </KeyboardSheetModal>

      <KeyboardSheetModal visible={!!pbAskPassword} onClose={() => setPbAskPassword(null)}>
        <View style={[styles.sheet, { backgroundColor: card, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={[styles.grabber, { backgroundColor: line }]} />
          <Text style={[styles.sheetTitle, { color: ink }, displayStyle]}>{pbAskPassword?.for === 'slip' ? 'Salary slip password' : 'Passbook password'}</Text>
          <TextInput
            value={pbPassword}
            onChangeText={setPbPassword}
            secureTextEntry
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.textBox, { backgroundColor: bg, borderColor: line, color: ink, marginTop: 14 }]}
            accessibilityLabel="PDF password"
          />
          {pbAskPassword?.wrong ? <Text style={styles.error}>That password didn’t work.</Text> : null}
          <Pressable
            onPress={() => {
              const ask = pbAskPassword;
              setPbAskPassword(null);
              if (ask && pbPassword) (ask.for === 'slip' ? readSlip : readPassbook)(ask.file, pbPassword);
            }}
            style={[styles.primary, { backgroundColor: FOREST }]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>Open</Text>
          </Pressable>
        </View>
      </KeyboardSheetModal>
    </>
  );

  /* ---------------- first-time setup ---------------- */

  if (!profile && !account) {
    const amountField = (label: string, value: string, set: (v: string) => void) => (
      <View style={{ flex: 1 }}>
        <Text style={[styles.fieldLabel, { color: sub }]}>{label}</Text>
        <View style={[styles.inputBox, { backgroundColor: card, borderColor: line }]}>
          <Text style={[styles.rupee, { color: sub }]}>₹</Text>
          <TextInput
            value={value}
            onChangeText={(t) => set(cleanAmount(t))}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={colors.textTertiary}
            style={[styles.input, { color: ink }]}
            accessibilityLabel={label}
          />
        </View>
      </View>
    );

    const create = (withAmounts: boolean) =>
      run(() =>
        pfService.saveAccount({
          employer: employer.trim() || undefined,
          age: parseInt(age, 10) || undefined,
          uanLast4: /^\d{4}$/.test(last4) ? last4 : undefined,
          ...(withAmounts ? { openingYou: num(openYou), openingCompany: num(openCompany), openingPension: num(openPension) } : {}),
        }),
      );

    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: bg }} behavior="padding">
        <View style={{ flex: 1, paddingTop: insets.top }}>
          {header}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 24, flexGrow: 1 }}>
            <Text style={[styles.setupTitle, { color: ink }, displayStyle]}>Add your EPFO account</Text>
            <Text style={[styles.setupBody, { color: sub }]}>Copy the closing balances from your EPFO passbook.</Text>

            <View style={styles.row3}>
              {amountField('Your share', openYou, setOpenYou)}
              {amountField('Company share', openCompany, setOpenCompany)}
            </View>
            <View style={styles.row3}>{amountField('Pension', openPension, setOpenPension)}<View style={{ flex: 1 }} /></View>

            <Text style={[styles.fieldLabel, { color: sub, marginTop: 18 }]}>Company</Text>
            <TextInput
              value={employer}
              onChangeText={setEmployer}
              placeholder="Where you work"
              placeholderTextColor={colors.textTertiary}
              maxLength={80}
              style={[styles.textBox, { backgroundColor: card, borderColor: line, color: ink }]}
              accessibilityLabel="Company"
            />
            <View style={styles.row3}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.fieldLabel, { color: sub }]}>Your age</Text>
                <TextInput
                  value={age}
                  onChangeText={(t) => setAge(t.replace(/\D/g, '').slice(0, 2))}
                  keyboardType="number-pad"
                  placeholder="23"
                  placeholderTextColor={colors.textTertiary}
                  style={[styles.textBox, { backgroundColor: card, borderColor: line, color: ink }]}
                  accessibilityLabel="Your age"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.fieldLabel, { color: sub }]}>UAN last 4</Text>
                <TextInput
                  value={last4}
                  onChangeText={(t) => setLast4(t.replace(/\D/g, '').slice(0, 4))}
                  keyboardType="number-pad"
                  placeholder="••••"
                  placeholderTextColor={colors.textTertiary}
                  style={[styles.textBox, { backgroundColor: card, borderColor: line, color: ink }]}
                  accessibilityLabel="Last 4 digits of your UAN"
                />
              </View>
            </View>

            {!!error && <Text style={styles.error}>{error}</Text>}
            <View style={{ flex: 1, minHeight: 24 }} />
            <Pressable
              onPress={() => create(true)}
              disabled={busy}
              style={[styles.primary, { backgroundColor: FOREST, opacity: busy ? 0.6 : 1 }]}
              accessibilityRole="button"
            >
              {busy ? <ActivityIndicator color={LIME} /> : <Text style={styles.primaryText}>Add EPFO account</Text>}
            </Pressable>
            <View style={styles.row3}>
              <Pressable onPress={pickPassbook} disabled={busy} style={[styles.secondary, { flex: 1 }]} accessibilityRole="button">
                <Text style={[styles.secondaryText, { color: accent }]}>Import passbook</Text>
              </Pressable>
              <Pressable onPress={() => create(false)} disabled={busy} style={[styles.secondary, { flex: 1 }]} accessibilityRole="button">
                <Text style={[styles.secondaryText, { color: sub }]}>Start at ₹0</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
        {passbookSheets}
      </KeyboardAvoidingView>
    );
  }

  /* ---------------- account ---------------- */

  const totals = account?.totals ?? { you: 0, company: 0, interest: 0, withdrawn: 0, savings: Number(profile?.currentBalance) || 0, pension: 0 };
  const now = new Date();
  const strip = yearStrip(entries, now);
  const extra = interestThisYear(entries, now);
  const taxable = taxableContribution(entries, now);
  const missed = missedMonths(entries);
  const quiet = quietSince(entries, now);
  // Credited this year, or else what this year will add by March
  const coming = extra > 0 ? 0 : interestEstimate(entries, now);
  const progress = pensionProgress(account?.age);
  const gap = epfoGap(account ?? null);
  // The newest withdrawal whose bank credit is still counted as Money in
  const pending = (() => {
    void linkTick;
    const dismissed = dismissedPairs();
    for (const w of entries.filter((e) => e.kind === 'withdrawal')) {
      const credit = withdrawalCredit(w, incomeRecords as any, dismissed);
      if (credit) return { w, credit, bank: bankProfiles.find((b) => b.id === credit.bankProfileId) ?? null };
    }
    return null;
  })();
  const canCheck = Platform.OS === 'android';
  const lastMonth = entries.find((e) => e.kind === 'contribution')?.dueMonth;

  const openNewMonth = () => {
    setSlipByAi(false);
    const next = lastMonth ? shiftMonth(lastMonth, 1) : monthKey(now);
    const prev = entries.find((e) => e.kind === 'contribution');
    const d = blankDraft('contribution', next > monthKey(now) ? monthKey(now) : next);
    // Same salary as last month, already split
    if (prev?.salary) {
      const split = splitFromSalary(prev.salary, d.dueMonth);
      Object.assign(d, { salary: String(prev.salary), you: String(split.you), company: String(split.company), pension: String(split.pension) });
    }
    setError('');
    setDraft(d);
  };

  const dot = (state: string) => {
    if (state === 'added') return { backgroundColor: FOREST, borderWidth: 0, borderColor: 'transparent', borderStyle: 'solid' as const };
    if (state === 'missing') return { backgroundColor: card, borderWidth: 2, borderColor: '#E8590C', borderStyle: 'solid' as const };
    if (state === 'future') return { backgroundColor: card, borderWidth: 2, borderColor: MIST, borderStyle: 'dashed' as const };
    return { backgroundColor: bg, borderWidth: 1, borderColor: line, borderStyle: 'solid' as const };
  };

  const rowFor = (e: PfEntry) => {
    if (e.kind === 'contribution') {
      return { badge: monthShort(e.dueMonth), title: `+${inr(savedIn(e))}`, sub: `You ${inr(e.you)} · Company ${inr(e.company)}`, right: e.pension ? `+${inr(e.pension)}` : '' };
    }
    if (e.kind === 'opening') return { badge: 'Start', title: inr(savedIn(e)), sub: 'Balance when added', right: e.pension ? inr(e.pension) : '' };
    if (e.kind === 'interest') return { badge: monthShort(monthKey(new Date(e.postedAt))), title: `+${inr(e.amount)}`, sub: 'Extra added', right: '' };
    return { badge: monthShort(monthKey(new Date(e.postedAt))), title: `−${inr(e.amount)}`, sub: 'Taken out', right: '' };
  };

  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top }}>
      {header}
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 110, gap: 14 }}>
        {/* NOW · AT 58 */}
        <View style={styles.row3}>
          <View style={[styles.potCard, { backgroundColor: FOREST }]}>
            <View style={styles.potRing} />
            <Text style={[styles.potTag, { color: LIME }]}>NOW</Text>
            <Text style={[styles.potAmount, { color: '#FFFFFF' }, displayStyle]} numberOfLines={1} adjustsFontSizeToFit>
              {totals.savings < 0 ? '−' : ''}
              {inr(totals.savings)}
            </Text>
            <Text style={[styles.potSub, { color: 'rgba(255,255,255,0.78)' }]}>Savings · yours</Text>
            <View style={styles.splitBar}>
              <View style={{ flex: totals.you || 0.0001, backgroundColor: LIME }} />
              <View style={{ flex: totals.company || 0.0001, backgroundColor: 'rgba(255,255,255,0.35)' }} />
            </View>
          </View>
          <View style={[styles.potCard, { backgroundColor: card, borderWidth: 1, borderColor: line }]}>
            <Text style={[styles.potTag, { color: sub }]}>AT 58</Text>
            <Text style={[styles.potAmount, { color: ink }, displayStyle]} numberOfLines={1} adjustsFontSizeToFit>
              {inr(totals.pension)}
            </Text>
            <Text style={[styles.potSub, { color: sub }]}>Pension</Text>
            {progress ? (
              <View style={{ marginTop: 'auto' }}>
                <View style={[styles.ageTrack, { backgroundColor: bg }]}>
                  <View style={[styles.ageFill, { width: `${progress.share * 100}%` }]} />
                  <View style={[styles.ageDot, { left: `${progress.share * 100}%`, borderColor: card }]} />
                </View>
                <View style={styles.ageLabels}>
                  <Text style={[styles.small, { color: sub }]}>{progress.yearsLeft} years</Text>
                  <Text style={[styles.small, { color: sub }]}>58</Text>
                </View>
              </View>
            ) : (
              <Pressable onPress={() => setDetailsOpen(true)} style={{ marginTop: 'auto' }} accessibilityRole="button">
                <Text style={[styles.small, { color: accent, fontWeight: '700' }]}>Add your age</Text>
              </Pressable>
            )}
          </View>
        </View>

        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: LIME, borderWidth: 1, borderColor: FOREST }]} />
            <Text style={[styles.small, { color: sub }]}>You {inr(totals.you)}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: isDark ? MIST : FOREST }]} />
            <Text style={[styles.small, { color: sub }]}>Company {inr(totals.company)}</Text>
          </View>
        </View>

        {quiet ? (
          <View style={[styles.gapCard, { backgroundColor: card, borderColor: line }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.gapTitle, { color: ink }]}>Nothing since {monthLabel(quiet).split(' ')[0]}</Text>
            </View>
            <Pressable
              onPress={canCheck ? () => epfoCatchup.requestBalance() : openNewMonth}
              style={[styles.gapBtn, { backgroundColor: FOREST }]}
              accessibilityRole="button"
            >
              <Text style={styles.gapBtnText}>{canCheck ? 'Check balance' : 'Add month'}</Text>
            </Pressable>
          </View>
        ) : null}

        {pending ? (
          <View style={[styles.gapCard, { backgroundColor: card, borderColor: line }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.gapTitle, { color: ink }]}>Taken out {inr(pending.w.amount)}</Text>
              <Text style={[styles.small, { color: sub }]}>
                {inr(pending.credit.amount)} came into {pending.bank ? chipLabel(pending.bank as any) : 'your bank'} on {dayLabel(pending.credit.timestamp)}
              </Text>
              <View style={[styles.row3, { marginTop: 10 }]}>
                <Pressable
                  onPress={() => {
                    if (linkWithdrawalCredit(pending.credit.id)) setLinkTick((t) => t + 1);
                  }}
                  style={[styles.gapBtn, { backgroundColor: FOREST }]}
                  accessibilityRole="button"
                  accessibilityLabel="Link: this is your PF money, not income"
                >
                  <Text style={styles.gapBtnText}>Link</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    dismissPair(pending.w.id, pending.credit.id);
                    setLinkTick((t) => t + 1);
                  }}
                  style={[styles.gapBtn, { borderWidth: 1, borderColor: line }]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.gapBtnText, { color: sub }]}>Not this</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}

        {gap ? (
          <View style={[styles.gapCard, { backgroundColor: card, borderColor: line }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.gapTitle, { color: ink }]}>EPFO says {inr(gap.balance)}</Text>
              <Text style={[styles.small, { color: sub }]}>{dayLabel(gap.at)}</Text>
              {!!error && !draft && !detailsOpen ? <Text style={styles.error}>{error}</Text> : null}
            </View>
            <Pressable
              onPress={() => run(() => pfService.matchEpfo())}
              disabled={busy}
              style={[styles.gapBtn, { backgroundColor: FOREST, opacity: busy ? 0.6 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel={`Use EPFO's balance, ${inr(gap.balance)}`}
            >
              <Text style={styles.gapBtnText}>Use this</Text>
            </Pressable>
          </View>
        ) : null}

        {/* This year */}
        <View style={[styles.card, { backgroundColor: card, borderColor: line }]}>
          <View style={styles.cardHead}>
            <Text style={[styles.cardTitle, { color: ink }]}>This year</Text>
            {extra > 0 ? (
              <Text style={[styles.small, { color: sub }]}>+{inr(extra)} extra</Text>
            ) : coming > 0 ? (
              <View style={[styles.extraPill, { backgroundColor: isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }]}>
                <Text style={[styles.extraPillText, { color: accent }]}>~+{inr(coming)} extra by March</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.strip}>
            {strip.map((m) => (
              <View key={m.key} style={styles.stripCell} accessibilityLabel={`${monthLabel(m.key)}: ${m.state === 'added' ? 'added' : m.state === 'missing' ? 'not added' : m.state === 'future' ? 'to come' : 'before'}`}>
                <View style={[styles.stripDot, dot(m.state)]} />
                <Text style={[styles.stripLetter, { color: m.state === 'added' ? ink : sub }]}>{m.letter}</Text>
              </View>
            ))}
          </View>
          {missed.length ? (
            <Text style={[styles.small, { color: sub, marginTop: 12 }]}>
              No PF for {missed.slice(-3).map((m) => monthShort(m)).join(', ')} yet
            </Text>
          ) : null}
          {taxable > 0 ? (
            <Text style={[styles.small, { color: sub, marginTop: 12 }]}>Interest on {inr(taxable)} is taxable</Text>
          ) : null}
        </View>

        {/* Months */}
        <View style={[styles.card, { backgroundColor: card, borderColor: line, paddingVertical: 4 }]}>
          {entries.length === 0 ? (
            <Text style={[styles.empty, { color: sub }]}>{loading ? 'Loading…' : 'No months yet.'}</Text>
          ) : (
            entries.map((e, i) => {
              const r = rowFor(e);
              return (
                <Pressable
                  key={e.id}
                  onPress={() => (e.kind === 'contribution' ? setSlip(e) : (setError(''), setDraft(draftOf(e))))}
                  style={[styles.entryRow, i < entries.length - 1 && { borderBottomWidth: 1, borderBottomColor: line }]}
                  accessibilityRole="button"
                >
                  <View style={[styles.badge, { backgroundColor: bg }]}>
                    <Text style={[styles.badgeText, { color: ink }]}>{r.badge}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.entryTitle, { color: e.kind === 'withdrawal' ? DANGER : ink }]}>{r.title}</Text>
                    <Text style={[styles.small, { color: sub, marginTop: 2 }]} numberOfLines={1}>{r.sub}</Text>
                  </View>
                  {r.right ? (
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.entryRight, { color: accent }]}>{r.right}</Text>
                      <Text style={[styles.small, { color: sub, marginTop: 2 }]}>pension</Text>
                    </View>
                  ) : null}
                  <Feather name="chevron-right" size={16} color={sub} />
                </Pressable>
              );
            })
          )}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 8, backgroundColor: bg }]}>
        <View style={styles.row3}>
          {canCheck ? (
            <Pressable
              onPress={async () => {
                setError('');
                if (!(await epfoCatchup.requestBalance())) setError('Could not open your messages.');
              }}
              style={[styles.secondaryPill, { height: 52, borderRadius: 26, borderColor: line, backgroundColor: card }]}
              accessibilityRole="button"
              accessibilityLabel="Check balance: sends EPFO's balance request from your messages"
            >
              <Text style={[styles.secondaryPillText, { color: ink }]}>Check balance</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={openNewMonth} style={[styles.primary, { flex: 1, backgroundColor: FOREST, marginTop: 0 }]} accessibilityRole="button">
            <Text style={styles.primaryText}>Add month</Text>
          </Pressable>
        </View>
      </View>

      {/* Month slip */}
      <KeyboardSheetModal visible={!!slip} onClose={() => setSlip(null)}>
        {slip ? (
          <View style={[styles.sheet, { backgroundColor: bg, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={[styles.grabber, { backgroundColor: MIST }]} />
            <View style={[styles.slip, { backgroundColor: card }]}>
              <View style={styles.slipHead}>
                <View style={styles.slipRing} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.slipTitle, displayStyle]}>{monthLabel(slip.dueMonth).split(' ')[0]}</Text>
                  <Text style={styles.slipSub}>{slip.source === 'sms' ? 'From EPFO SMS' : 'Added'} on {dayLabel(slip.postedAt)}</Text>
                </View>
                <View style={styles.tick}>
                  <Feather name="check" size={18} color={FOREST} />
                </View>
              </View>
              <View style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 6, gap: 12 }}>
                {slip.salary ? <SlipLine label="Salary" value={inr(slip.salary)} ink={ink} sub={sub} /> : null}
                <SlipLine label="You put in" value={inr(slip.you)} ink={ink} sub={sub} />
                <SlipLine label="Company put in" value={inr(slip.company + slip.pension)} ink={ink} sub={sub} />
              </View>
              <View style={styles.perf}>
                <View style={[styles.notch, { left: -12, backgroundColor: bg }]} />
                <View style={[styles.perfLine, { borderColor: line }]} />
                <View style={[styles.notch, { right: -12, backgroundColor: bg }]} />
              </View>
              <View style={{ paddingHorizontal: 18, paddingTop: 6, paddingBottom: 16, gap: 10 }}>
                <View style={[styles.slipBar, { backgroundColor: LIME }]}>
                  <Text style={[styles.slipBarLabel, { color: FOREST }]}>Your savings</Text>
                  <Text style={[styles.slipBarBig, { color: FOREST }, displayStyle]}>+{inr(savedIn(slip))}</Text>
                </View>
                <View style={[styles.slipBar, { backgroundColor: bg }]}>
                  <Text style={[styles.slipBarLabel, { color: ink, fontWeight: '600' }]}>For pension</Text>
                  <Text style={[styles.slipBarValue, { color: ink }]}>+{inr(slip.pension)}</Text>
                </View>
              </View>
            </View>
            <View style={[styles.row3, { marginTop: 14 }]}>
              <Pressable
                onPress={() => {
                  const e = slip;
                  setSlip(null);
                  setError('');
                  setDraft(draftOf(e));
                }}
                style={[styles.secondaryPill, { backgroundColor: card, borderColor: line }]}
                accessibilityRole="button"
              >
                <Text style={[styles.secondaryPillText, { color: ink }]}>Edit</Text>
              </Pressable>
              <Pressable onPress={() => setSlip(null)} style={[styles.secondaryPill, { backgroundColor: FOREST, borderColor: FOREST }]} accessibilityRole="button">
                <Text style={[styles.secondaryPillText, { color: LIME }]}>Done</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </KeyboardSheetModal>

      {/* Add or change an entry */}
      <KeyboardSheetModal visible={!!draft} onClose={() => !busy && setDraft(null)} dismissable={!busy}>
        {draft ? (
          <EntrySheet
            draft={draft}
            setDraft={setDraft}
            busy={busy}
            error={error}
            colors={{ bg, card, line, ink, sub, accent, tertiary: colors.textTertiary }}
            displayStyle={displayStyle}
            bottom={Math.max(insets.bottom, 16) + 8}
            onSlip={draft.kind === 'contribution' && !draft.id ? pickSlip : undefined}
            slipByAi={slipByAi}
            onSave={() =>
              run(
                () =>
                  tooBig(draft)
                    ? Promise.reject(new Error('That amount looks too big.'))
                    : pfService.saveEntry(
                    draft.kind === 'contribution' || draft.kind === 'opening'
                      ? {
                          id: draft.id,
                          kind: draft.kind,
                          dueMonth: draft.kind === 'contribution' ? draft.dueMonth : undefined,
                          salary: num(draft.salary) || undefined,
                          you: num(draft.you),
                          company: num(draft.company),
                          pension: num(draft.pension),
                        }
                      : { id: draft.id, kind: draft.kind, amount: num(draft.amount) },
                  ),
                () => setDraft(null),
              )
            }
            onDelete={
              draft.id
                ? () => {
                    const id = draft.id as string;
                    showGlobalConfirm({
                      title: 'Delete this entry?',
                      message: 'Your PF balance updates without it.',
                      confirmText: 'Delete',
                      cancelText: 'Cancel',
                      isDestructive: true,
                      icon: 'trash-2',
                      onConfirm: () => run(() => pfService.deleteEntry(id), () => setDraft(null)),
                    });
                  }
                : undefined
            }
          />
        ) : null}
      </KeyboardSheetModal>

      {passbookSheets}

      {/* Options */}
      <KeyboardSheetModal visible={optionsOpen} onClose={() => setOptionsOpen(false)}>
        <View style={[styles.sheet, { backgroundColor: card, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={[styles.grabber, { backgroundColor: line }]} />
          <Pressable onPress={pickPassbook} style={styles.optionRow} accessibilityRole="button">
            <Feather name="file-text" size={20} color={ink} />
            <Text style={[styles.optionText, { color: ink }]}>Import passbook</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setOptionsOpen(false);
              setError('');
              setDraft(blankDraft('interest', monthKey(now)));
            }}
            style={styles.optionRow}
            accessibilityRole="button"
          >
            <Feather name="plus-circle" size={20} color={ink} />
            <Text style={[styles.optionText, { color: ink }]}>Add extra or money taken out</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setOptionsOpen(false);
              setDetailsOpen(true);
            }}
            style={styles.optionRow}
            accessibilityRole="button"
          >
            <Feather name="edit-2" size={20} color={ink} />
            <Text style={[styles.optionText, { color: ink }]}>Edit details</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setOptionsOpen(false);
              showGlobalConfirm({
                title: 'Remove your EPFO account?',
                message: 'Its months and balances are deleted from Regent.',
                confirmText: 'Remove',
                cancelText: 'Cancel',
                isDestructive: true,
                icon: 'trash-2',
                onConfirm: () => run(() => pfService.removeAccount(), goBack),
              });
            }}
            style={styles.optionRow}
            accessibilityRole="button"
          >
            <Feather name="trash-2" size={20} color={DANGER} />
            <Text style={[styles.optionText, { color: DANGER }]}>Remove EPFO account</Text>
          </Pressable>
        </View>
      </KeyboardSheetModal>

      {/* Details */}
      <KeyboardSheetModal visible={detailsOpen} onClose={() => !busy && setDetailsOpen(false)} dismissable={!busy}>
        <DetailsSheet
          key={detailsOpen ? 'open' : 'closed'}
          employer={account?.employer ?? ''}
          age={account?.age ?? null}
          uanLast4={account?.uanLast4 ?? ''}
          busy={busy}
          error={error}
          colors={{ bg, card, line, ink, sub, tertiary: colors.textTertiary }}
          displayStyle={displayStyle}
          bottom={Math.max(insets.bottom, 16) + 8}
          onSave={(v) => run(() => pfService.saveAccount(v), () => setDetailsOpen(false))}
        />
      </KeyboardSheetModal>
    </View>
  );
};

const SlipLine = ({ label, value, ink, sub }: { label: string; value: string; ink: string; sub: string }) => (
  <View style={styles.slipLine}>
    <Text style={[styles.slipLineLabel, { color: sub }]}>{label}</Text>
    <Text style={[styles.slipLineValue, { color: ink }]}>{value}</Text>
  </View>
);

type SheetColors = { bg: string; card: string; line: string; ink: string; sub: string; tertiary: string; accent?: string };

const KIND_TABS: { kind: PfKind; label: string }[] = [
  { kind: 'contribution', label: 'Month' },
  { kind: 'interest', label: 'Extra' },
  { kind: 'withdrawal', label: 'Taken out' },
];

const EntrySheet = ({
  draft,
  setDraft,
  busy,
  error,
  colors: c,
  displayStyle,
  bottom,
  onSave,
  onDelete,
  onSlip,
  slipByAi,
}: {
  draft: EntryDraft;
  setDraft: (d: EntryDraft) => void;
  busy: boolean;
  error: string;
  colors: SheetColors;
  displayStyle: object;
  bottom: number;
  onSave: () => void;
  onDelete?: () => void;
  onSlip?: () => void;
  slipByAi?: boolean;
}) => {
  const set = (patch: Partial<EntryDraft>) => setDraft({ ...draft, ...patch });
  const thisMonth = monthKey(new Date());
  const field = (label: string, key: 'salary' | 'you' | 'company' | 'pension' | 'amount', onChange?: (v: string) => void) => (
    <View style={{ flex: 1 }}>
      <Text style={[styles.fieldLabel, { color: c.sub }]}>{label}</Text>
      <View style={[styles.inputBox, { backgroundColor: c.bg, borderColor: c.line }]}>
        <Text style={[styles.rupee, { color: c.sub }]}>₹</Text>
        <TextInput
          value={draft[key]}
          onChangeText={(t) => (onChange ? onChange(cleanAmount(t)) : set({ [key]: cleanAmount(t) } as Partial<EntryDraft>))}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={c.tertiary}
          style={[styles.input, { color: c.ink }]}
          accessibilityLabel={label}
        />
      </View>
    </View>
  );

  // Typing the salary fills the usual split; each share can still be changed
  const onSalary = (v: string) => {
    const s = num(v);
    if (s > 0) {
      const split = splitFromSalary(s, draft.dueMonth);
      set({ salary: v, you: String(split.you), company: String(split.company), pension: String(split.pension) });
    } else set({ salary: v });
  };

  const isMonth = draft.kind === 'contribution' || draft.kind === 'opening';

  return (
    <View style={[styles.sheet, { backgroundColor: c.card, paddingBottom: bottom }]}>
      <View style={[styles.grabber, { backgroundColor: c.line }]} />
      {draft.kind === 'opening' ? (
        <Text style={[styles.sheetTitle, { color: c.ink }, displayStyle]}>Balance when added</Text>
      ) : draft.id ? null : (
        <View style={[styles.tabs, { backgroundColor: c.bg }]}>
          {KIND_TABS.map((t) => {
            const on = draft.kind === t.kind;
            return (
              <Pressable
                key={t.kind}
                onPress={() => setDraft({ ...blankDraft(t.kind, draft.dueMonth) })}
                style={[styles.tab, on && { backgroundColor: FOREST }]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.tabText, { color: on ? LIME : c.sub }]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {draft.kind === 'contribution' ? (
        <View style={styles.monthPicker}>
          <Pressable onPress={() => set({ dueMonth: shiftMonth(draft.dueMonth, -1) })} style={[styles.stepBtn, { borderColor: c.line }]} accessibilityRole="button" accessibilityLabel="Previous month">
            <Feather name="chevron-left" size={20} color={c.ink} />
          </Pressable>
          <Text style={[styles.monthText, { color: c.ink }, displayStyle]}>{monthLabel(draft.dueMonth)}</Text>
          <Pressable
            onPress={() => draft.dueMonth < thisMonth && set({ dueMonth: shiftMonth(draft.dueMonth, 1) })}
            disabled={draft.dueMonth >= thisMonth}
            style={[styles.stepBtn, { borderColor: c.line, opacity: draft.dueMonth >= thisMonth ? 0.35 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Next month"
          >
            <Feather name="chevron-right" size={20} color={c.ink} />
          </Pressable>
        </View>
      ) : null}
      {onSlip ? (
        <Pressable onPress={onSlip} disabled={busy} style={styles.slipLink} accessibilityRole="button">
          <Feather name="file-text" size={15} color={c.accent} />
          <Text style={[styles.slipLinkText, { color: c.accent }]}>{slipByAi ? 'From salary slip · Read with AI' : 'From salary slip'}</Text>
        </Pressable>
      ) : null}

      {isMonth ? (
        <View style={{ gap: 12, marginTop: 14 }}>
          {/* Each field takes flex: 1, so even a full-width one sits in a row */}
          {draft.kind === 'contribution' ? <View style={[styles.row3, { marginTop: 0 }]}>{field('Salary', 'salary', onSalary)}</View> : null}
          <View style={[styles.row3, { marginTop: 0 }]}>
            {field('Your share', 'you')}
            {field('Company share', 'company')}
          </View>
          <View style={[styles.row3, { marginTop: 0 }]}>
            {field('Pension', 'pension')}
            <View style={{ flex: 1 }} />
          </View>
        </View>
      ) : (
        <View style={[styles.row3, { marginTop: 14 }]}>{field(draft.kind === 'interest' ? 'Extra added' : 'Money taken out', 'amount')}</View>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}
      <Pressable onPress={onSave} disabled={busy} style={[styles.primary, { backgroundColor: FOREST, opacity: busy ? 0.6 : 1 }]} accessibilityRole="button">
        {busy ? <ActivityIndicator color={LIME} /> : <Text style={styles.primaryText}>Save</Text>}
      </Pressable>
      {onDelete ? (
        <Pressable onPress={onDelete} disabled={busy} style={styles.secondary} accessibilityRole="button">
          <Text style={[styles.secondaryText, { color: DANGER }]}>Delete</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const DetailsSheet = ({
  employer: initialEmployer,
  age: initialAge,
  uanLast4: initialLast4,
  busy,
  error,
  colors: c,
  displayStyle,
  bottom,
  onSave,
}: {
  employer: string;
  age: number | null;
  uanLast4: string;
  busy: boolean;
  error: string;
  colors: SheetColors;
  displayStyle: object;
  bottom: number;
  onSave: (v: { employer: string; age?: number; uanLast4?: string }) => void;
}) => {
  const [employer, setEmployer] = useState(initialEmployer);
  const [age, setAge] = useState(initialAge ? String(initialAge) : '');
  // Starts from the saved details each time it opens (the parent remounts it by key)
  const [last4, setLast4] = useState(initialLast4);

  const box = [styles.textBox, { backgroundColor: c.bg, borderColor: c.line, color: c.ink }];
  return (
    <View style={[styles.sheet, { backgroundColor: c.card, paddingBottom: bottom }]}>
      <View style={[styles.grabber, { backgroundColor: c.line }]} />
      <Text style={[styles.sheetTitle, { color: c.ink }, displayStyle]}>Details</Text>
      <Text style={[styles.fieldLabel, { color: c.sub, marginTop: 14 }]}>Company</Text>
      <TextInput value={employer} onChangeText={setEmployer} maxLength={80} placeholder="Where you work" placeholderTextColor={c.tertiary} style={box} accessibilityLabel="Company" />
      <View style={styles.row3}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.fieldLabel, { color: c.sub }]}>Your age</Text>
          <TextInput value={age} onChangeText={(t) => setAge(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" style={box} accessibilityLabel="Your age" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.fieldLabel, { color: c.sub }]}>UAN last 4</Text>
          <TextInput value={last4} onChangeText={(t) => setLast4(t.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" style={box} accessibilityLabel="Last 4 digits of your UAN" />
        </View>
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
      <Pressable
        onPress={() => {
          const a = parseInt(age, 10);
          onSave({ employer: employer.trim(), age: a >= 14 && a <= 80 ? a : undefined, uanLast4: /^\d{4}$/.test(last4) ? last4 : undefined });
        }}
        disabled={busy}
        style={[styles.primary, { backgroundColor: FOREST, opacity: busy ? 0.6 : 1 }]}
        accessibilityRole="button"
      >
        {busy ? <ActivityIndicator color={LIME} /> : <Text style={styles.primaryText}>Save</Text>}
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, letterSpacing: -0.4 },
  subtitle: { fontSize: 12, marginTop: 1 },

  setupTitle: { marginTop: 8, fontSize: 26, letterSpacing: -0.6 },
  setupBody: { marginTop: 6, fontSize: 15, lineHeight: 22, marginBottom: 6 },
  fieldLabel: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  inputBox: { height: 52, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 4 },
  rupee: { fontSize: 16, fontWeight: '600' },
  input: { flex: 1, fontSize: 17, fontWeight: '600', padding: 0 },
  textBox: { height: 52, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, fontSize: 16 },
  row3: { flexDirection: 'row', gap: 12, marginTop: 12 },
  error: { marginTop: 12, fontSize: 13, color: DANGER },
  primary: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  primaryText: { fontSize: 16, fontWeight: '700', color: LIME },
  secondary: { height: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  secondaryText: { fontSize: 14, fontWeight: '600' },

  potCard: { flex: 1, height: 190, borderRadius: 22, padding: 16, overflow: 'hidden' },
  potRing: { position: 'absolute', width: 160, height: 160, borderRadius: 80, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', right: -60, bottom: -70 },
  potTag: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  potAmount: { fontSize: 28, letterSpacing: -0.6, marginTop: 8 },
  potSub: { fontSize: 13, marginTop: 2 },
  splitBar: { marginTop: 'auto', flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 },
  ageTrack: { height: 8, borderRadius: 4 },
  ageFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 4, backgroundColor: MIST },
  ageDot: { position: 'absolute', top: -4, width: 16, height: 16, marginLeft: -8, borderRadius: 8, backgroundColor: FOREST, borderWidth: 2 },
  ageLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  small: { fontSize: 12 },

  legend: { flexDirection: 'row', justifyContent: 'center', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },

  card: { borderRadius: 22, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 14 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  extraPill: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  extraPillText: { fontSize: 12, fontWeight: '700' },
  strip: { flexDirection: 'row', justifyContent: 'space-between' },
  stripCell: { alignItems: 'center', gap: 6, flex: 1 },
  stripDot: { width: 18, height: 18, borderRadius: 9 },
  stripLetter: { fontSize: 11, fontWeight: '600' },
  empty: { textAlign: 'center', fontSize: 14, paddingVertical: 20 },

  entryRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontWeight: '700' },
  entryTitle: { fontSize: 15, fontWeight: '700' },
  entryRight: { fontSize: 13, fontWeight: '600' },

  gapCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, padding: 14 },
  gapTitle: { fontSize: 15, fontWeight: '700' },
  gapBtn: { height: 38, borderRadius: 19, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  gapBtnText: { fontSize: 14, fontWeight: '700', color: LIME },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 8 },

  slipLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 36, marginBottom: 4 },
  slipLinkText: { fontSize: 14, fontWeight: '700' },
  pbYear: { borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 14 },
  pbMonths: { fontSize: 15, fontWeight: '700' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 14 },
  sheetTitle: { fontSize: 20, letterSpacing: -0.3 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 54 },
  optionText: { fontSize: 16, fontWeight: '600' },

  slip: { borderRadius: 22, overflow: 'hidden' },
  slipHead: { backgroundColor: FOREST, paddingHorizontal: 18, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  slipRing: { position: 'absolute', width: 160, height: 160, borderRadius: 80, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', right: -50, top: -70 },
  slipTitle: { fontSize: 18, color: '#FFFFFF' },
  slipSub: { fontSize: 12, color: 'rgba(255,255,255,0.78)', marginTop: 2 },
  tick: { width: 40, height: 40, borderRadius: 20, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  slipLine: { flexDirection: 'row', justifyContent: 'space-between' },
  slipLineLabel: { fontSize: 14 },
  slipLineValue: { fontSize: 14, fontWeight: '600' },
  perf: { height: 24, justifyContent: 'center' },
  notch: { position: 'absolute', width: 24, height: 24, borderRadius: 12 },
  perfLine: { marginHorizontal: 18, borderTopWidth: 2, borderStyle: 'dashed' },
  slipBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  slipBarLabel: { fontSize: 14, fontWeight: '700' },
  slipBarBig: { fontSize: 22 },
  slipBarValue: { fontSize: 16, fontWeight: '700' },
  secondaryPill: { flex: 1, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  secondaryPillText: { fontSize: 15, fontWeight: '700' },

  tabs: { flexDirection: 'row', borderRadius: 14, padding: 3 },
  tab: { flex: 1, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontSize: 14, fontWeight: '700' },
  monthPicker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  stepBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  monthText: { fontSize: 18 },
});

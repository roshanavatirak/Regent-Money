// src/navigation/EmailReadingScreen.tsx
//
// Settings → Bank emails (docs/plans/email-reading.md: Gmail in Phase 2, Outlook in Phase 3).
// States: disclosure (shown before Google's own screens) → choose accounts and history →
// connected mailboxes, each with its accounts, last check, Check now, Pause and Disconnect.

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Switch, StatusBar, ActivityIndicator, Alert } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as Font from 'expo-font';
import { useTheme, useBankStore, usePrivacyModalStore } from '../store';
import { mailApi, type Mailbox } from '../services/mail/mailApi';
import { emailSyncService, readerFor } from '../services/mail/emailSyncService';
import { MailReadError, type PhoneMailProvider } from '../services/mail/mailReaderTypes';
import { isSameBank, type EmailSender } from '../services/mail/mailCore';
import { isCashProfile } from '../services/cashService';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const HISTORY = [
  { days: 0, label: 'None' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
];

type FeatherName = keyof typeof Feather.glyphMap;

const fonts = () => ({
  display: Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined,
  body: Font.isLoaded('Figtree_500Medium') ? 'Figtree_500Medium' : undefined,
  semi: Font.isLoaded('Figtree_600SemiBold') ? 'Figtree_600SemiBold' : undefined,
  bold: Font.isLoaded('Figtree_700Bold') ? 'Figtree_700Bold' : undefined,
});
const ff = (family: string | undefined, weight: '500' | '600' | '700' | '800') => (family ? { fontFamily: family } : { fontWeight: weight });

const timeAgo = (t: number | null) => {
  if (!t) return 'Not checked yet';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'Checked just now';
  if (m < 60) return `Checked ${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `Checked ${h} h ago`;
  return `Checked ${new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
};

/** What a mailbox's last error means to the user, and whether reconnecting fixes it. */
const ERRORS: Record<string, string> = {
  signed_out: 'Signed out on this phone',
  account_changed: 'Signed out on this phone',
  scope_denied: 'Access to this mailbox was turned off',
  api: 'Couldn’t read this mailbox. Trying again later',
  failed: 'Couldn’t check. Trying again later',
};
const NEEDS_RECONNECT = new Set(['signed_out', 'account_changed', 'scope_denied']);

type Palette = { soft: string; accent: string; onAccent: string; ink: string };
type Fonts = ReturnType<typeof fonts>;

const Point: React.FC<{ icon: FeatherName; p: Palette; font: Fonts; children: React.ReactNode }> = ({ icon, p, font, children }) => (
  <View style={s.point}>
    <View style={[s.pointIcon, { backgroundColor: p.soft }]}>
      <Feather name={icon} size={16} color={p.accent} />
    </View>
    <Text style={[s.pointText, { color: p.ink }, ff(font.body, '500')]}>{children}</Text>
  </View>
);

const Primary: React.FC<{ label: string; onPress: () => void; disabled?: boolean; busy: boolean; p: Palette; font: Fonts }> = ({
  label,
  onPress,
  disabled,
  busy,
  p,
  font,
}) => (
  <Pressable
    onPress={onPress}
    disabled={disabled || busy}
    style={({ pressed }) => [s.primary, { backgroundColor: p.accent, opacity: disabled ? 0.45 : 1 }, pressed && { transform: [{ scale: 0.98 }] }]}
    accessibilityRole="button"
  >
    {busy ? <ActivityIndicator color={p.onAccent} /> : <Text style={[s.primaryText, { color: p.onAccent }, ff(font.bold, '700')]}>{label}</Text>}
  </Pressable>
);

interface Props {
  navigation: any;
  /** bankProfileId: opened from an account's options sheet; a new mailbox starts with only that account ticked. */
  route?: { params?: { bankProfileId?: string } };
}

/** Mailboxes per user; same as MAX_MAILBOXES on the server. */
const MAX_MAILBOXES = 10;

export const EmailReadingScreen: React.FC<Props> = ({ navigation, route }) => {
  const forAccount = route?.params?.bankProfileId || null;
  /** The sheet's request is acted on once, not on every refresh. */
  const sheetHandled = useRef(false);
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const font = fonts();
  const banks = useBankStore((s) => s.bankProfiles);

  const p = {
    page: isDark ? colors.background : '#F3F6F4',
    card: isDark ? colors.card : '#FFFFFF',
    border: isDark ? 'rgba(250, 251, 252, 0.08)' : '#E1E9E4',
    divider: isDark ? 'rgba(250, 251, 252, 0.08)' : '#EEF3F0',
    ink: isDark ? '#FFFFFF' : '#0B1F17',
    muted: isDark ? 'rgba(250, 251, 252, 0.66)' : '#5B6B63',
    accent: isDark ? LIME : FOREST,
    onAccent: isDark ? FOREST : LIME,
    soft: isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8',
    warnBg: isDark ? 'rgba(255, 194, 77, 0.14)' : '#FFF1D6',
    warnFg: isDark ? '#FFC24D' : '#9A5B00',
    danger: isDark ? '#FF8A6B' : '#B42E17',
    trackOff: isDark ? 'rgba(250, 251, 252, 0.18)' : '#D5DFD9',
  };

  const [mailboxes, setMailboxes] = useState<Mailbox[] | null>(null);
  const [senders, setSenders] = useState<EmailSender[]>([]);
  const [step, setStep] = useState<'list' | 'intro' | 'setup'>('list');
  /** Set while changing the accounts of a connected mailbox. */
  const [editing, setEditing] = useState<Mailbox | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [historyDays, setHistoryDays] = useState(30);
  const [provider, setProvider] = useState<PhoneMailProvider>('gmail');
  const [busy, setBusy] = useState<string | null>(null);

  const accounts = useMemo(() => banks.filter((b) => !isCashProfile(b)), [banks]);
  const supported = (b: { bankName: string }) => senders.some((s) => isSameBank(b.bankName, s.bankName));

  const refresh = useCallback(async () => {
    const [list, snd] = await Promise.all([
      mailApi.list().catch(() => [] as Mailbox[]),
      mailApi.senders(),
      emailSyncService.refreshAvailability(),
    ]);
    setSenders(snd);
    setMailboxes(list);
    // From an account's sheet: show its mailbox if it has one, else start adding one for it.
    const gmailHere = emailSyncService.deviceMailboxes().some((d) => d.provider === 'gmail');
    const roomForOne =
      list.length < MAX_MAILBOXES && emailSyncService.providers().some((pv) => pv !== 'gmail' || !gmailHere);
    const startFor =
      !!forAccount && roomForOne && !sheetHandled.current && !list.some((m) => m.bankProfileIds.includes(forAccount));
    sheetHandled.current = true;
    setStep((cur) => (cur === 'list' && (list.length === 0 || startFor) ? 'intro' : cur));
  }, [forAccount]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const providers = emailSyncService.providers();
  /** Gmail: one per phone (Google sign-in holds one account). Outlook: any number. */
  const canAdd = (pv: PhoneMailProvider) =>
    providers.includes(pv) && (pv !== 'gmail' || !emailSyncService.deviceMailboxes().some((d) => d.provider === 'gmail'));
  const addable = providers.filter(canAdd);

  const startSetup = (box: Mailbox | null) => {
    setEditing(box);
    if (!box && !canAdd(provider) && addable[0]) setProvider(addable[0]);
    const fromSheet = forAccount && accounts.some((b) => b.id === forAccount) ? [forAccount] : null;
    setSelected(box ? box.bankProfileIds : fromSheet || accounts.filter(supported).map((b) => b.id));
    setHistoryDays(box ? box.historyDays : 30);
    setStep('setup');
  };

  const connect = async () => {
    if (selected.length === 0) return;
    setBusy('connect');
    try {
      if (editing) {
        await mailApi.update(editing.id, { bankProfileIds: selected });
      } else {
        await emailSyncService.connect(provider, selected, historyDays);
        await emailSyncService.check('connect');
      }
      setEditing(null);
      setStep('list');
      await refresh();
    } catch (e) {
      const code = e instanceof MailReadError ? e.code : null;
      if (code === 'cancelled') return;
      Alert.alert(
        'Couldn’t connect',
        code === 'scope_denied'
          ? 'Allow Regent to read your mail to add bank emails.'
          : code === 'unavailable'
            ? provider === 'gmail'
              ? 'Gmail needs Google Play services on this phone.'
              : 'Outlook isn’t available in this version.'
            : code === 'network'
              ? 'No internet connection.'
              : (e as Error)?.message || 'Try again.'
      );
    } finally {
      setBusy(null);
    }
  };

  const checkNow = async () => {
    setBusy('check');
    try {
      await emailSyncService.check('manual');
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const reconnect = async (box: Mailbox) => {
    setBusy(box.id);
    try {
      const address = await readerFor(box.provider === 'outlook' ? 'outlook' : 'gmail').connect();
      if (box.address && address !== box.address) {
        Alert.alert('Different account', `Choose ${box.address} to reconnect this mailbox.`);
        return;
      }
      await mailApi.update(box.id, { lastError: '' });
      await emailSyncService.check('manual');
      await refresh();
    } catch (e) {
      if (!(e instanceof MailReadError && e.code === 'cancelled')) Alert.alert('Couldn’t reconnect', 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const setPaused = async (box: Mailbox, paused: boolean) => {
    setMailboxes((list) => list?.map((m) => (m.id === box.id ? { ...m, status: paused ? 'paused' : 'active' } : m)) || null);
    await mailApi.update(box.id, { status: paused ? 'paused' : 'active' }).catch(() => refresh());
  };

  const disconnect = (box: Mailbox) => {
    Alert.alert('Disconnect this mailbox?', 'Transactions already added stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: async () => {
          setBusy(box.id);
          try {
            await emailSyncService.disconnect(box.id);
          } catch {
            Alert.alert('Couldn’t disconnect', 'Try again.');
          } finally {
            setBusy(null);
            refresh();
          }
        },
      },
    ]);
  };

  const back = () => {
    if (step === 'setup' && (editing || (mailboxes && mailboxes.length > 0))) {
      setEditing(null);
      setStep('list');
    } else if (step === 'setup') setStep('intro');
    else navigation.goBack();
  };

  const Header = (title?: string) => (
    <View style={[s.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <Pressable
        onPress={back}
        style={({ pressed }) => [s.backBtn, { backgroundColor: p.card, borderColor: p.border, opacity: pressed ? 0.7 : 1 }]}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Feather name="arrow-left" size={18} color={p.accent} />
      </Pressable>
      {title ? (
        <Text style={[s.headerTitle, { color: p.ink }, ff(font.display, '800')]} numberOfLines={1}>
          {title}
        </Text>
      ) : null}
    </View>
  );

  if (emailSyncService.supportedProviders().length === 0) {
    return (
      <View style={[s.container, { backgroundColor: p.page }]}>
        {Header()}
        <View style={s.center}>
          <Text style={[s.stateTitle, { color: p.ink }, ff(font.display, '800')]}>Android only</Text>
          <Text style={[s.stateSub, { color: p.muted }, ff(font.body, '500')]}>Reading bank emails isn’t possible on this device yet.</Text>
        </View>
      </View>
    );
  }

  if (mailboxes && mailboxes.length === 0 && addable.length === 0) {
    return (
      <View style={[s.container, { backgroundColor: p.page }]}>
        {Header()}
        <View style={s.center}>
          <Text style={[s.stateTitle, { color: p.ink }, ff(font.display, '800')]}>Coming soon</Text>
          <Text style={[s.stateSub, { color: p.muted }, ff(font.body, '500')]}>Bank emails isn’t available for your account yet.</Text>
        </View>
      </View>
    );
  }

  if (!mailboxes) {
    return (
      <View style={[s.container, { backgroundColor: p.page }]}>
        {Header()}
        <View style={s.center}>
          <ActivityIndicator color={p.accent} />
        </View>
      </View>
    );
  }

  /* Disclosure: before Google's account and consent screens (Google's Limited Use rules). */
  if (step === 'intro') {
    return (
      <View style={[s.container, { backgroundColor: p.page, paddingBottom: Math.max(insets.bottom, 16) + 10 }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={p.page} />
        {Header()}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
          <Animated.Text entering={FadeInDown.duration(450)} style={[s.title, { color: p.ink }, ff(font.display, '800')]} accessibilityRole="header">
            Add payments from your bank’s emails
          </Animated.Text>
          <Animated.View entering={FadeInDown.delay(120).duration(450)} style={s.points}>
            {/* Keep in line with the Privacy policy and Google's Limited Use rules */}
            <Point p={p} font={font} icon="shield">Only emails from your bank. Never any other email.</Point>
            <Point p={p} font={font} icon="smartphone">
              Read on this phone. Saved to your account: the amount, who it was with, the time, the account’s last digits and the
              reference. The email never leaves your phone.
            </Point>
            <Point p={p} font={font} icon="moon">Checks in the background, a few times an hour at most.</Point>
            <Point p={p} font={font} icon="toggle-right">Disconnect any time.</Point>
          </Animated.View>
          <Pressable onPress={() => usePrivacyModalStore.getState().openPrivacyModal()} style={s.link} accessibilityRole="link">
            <Text style={[s.linkText, { color: p.accent }, ff(font.semi, '600')]}>Read our Privacy policy</Text>
          </Pressable>
        </ScrollView>
        <View style={s.footer}>
          <Primary p={p} font={font} busy={false} label="Agree and continue" onPress={() => startSetup(null)} />
          <Pressable onPress={() => navigation.goBack()} style={s.secondary} accessibilityRole="button">
            <Text style={[s.secondaryText, { color: p.muted }, ff(font.semi, '600')]}>Not now</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  /* Choose accounts (and, for a new mailbox, how far back). */
  if (step === 'setup') {
    const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    return (
      <View style={[s.container, { backgroundColor: p.page, paddingBottom: Math.max(insets.bottom, 16) + 10 }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={p.page} />
        {Header(editing ? 'Accounts' : 'Connect mail')}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
          {!editing && addable.length > 1 && (
            <>
              <Text style={[s.sectionTitle, { color: p.muted }, ff(font.semi, '600')]}>Mailbox</Text>
              <View style={[s.chips, { marginBottom: 18 }]}>
                {addable.map((pv) => {
                  const on = provider === pv;
                  return (
                    <Pressable
                      key={pv}
                      onPress={() => setProvider(pv)}
                      style={[s.chip, { borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accent : p.card }]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[s.chipText, { color: on ? p.onAccent : p.ink }, ff(font.semi, '600')]}>
                        {pv === 'outlook' ? 'Outlook' : 'Gmail'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
          <Text style={[s.sectionTitle, { color: p.muted }, ff(font.semi, '600')]}>Accounts</Text>
          <View style={[s.group, { backgroundColor: p.card, borderColor: p.border }]}>
            {accounts.map((b, i) => {
              const on = selected.includes(b.id);
              const ok = supported(b);
              return (
                <Pressable
                  key={b.id}
                  onPress={() => ok && toggle(b.id)}
                  style={[s.row, i > 0 && { borderTopWidth: 1, borderTopColor: p.divider }, !ok && { opacity: 0.5 }]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: !ok }}
                >
                  <View style={[s.rowIcon, { backgroundColor: p.soft }]}>
                    <Feather name="home" size={16} color={p.accent} />
                  </View>
                  <View style={s.rowText}>
                    <Text style={[s.rowTitle, { color: p.ink }, ff(font.bold, '700')]} numberOfLines={1}>
                      {b.bankName}
                      {b.accountNumberSuffix ? ` ••${String(b.accountNumberSuffix).slice(-4)}` : ''}
                    </Text>
                    {!ok && <Text style={[s.rowSub, { color: p.muted }, ff(font.body, '500')]}>Not supported yet</Text>}
                  </View>
                  <Feather name={on ? 'check-circle' : 'circle'} size={22} color={on ? p.accent : p.trackOff} />
                </Pressable>
              );
            })}
          </View>

          {!editing && (
            <>
              <Text style={[s.sectionTitle, { color: p.muted, marginTop: 18 }, ff(font.semi, '600')]}>Add past emails</Text>
              <View style={s.chips}>
                {HISTORY.map((h) => {
                  const on = historyDays === h.days;
                  return (
                    <Pressable
                      key={h.days}
                      onPress={() => setHistoryDays(h.days)}
                      style={[s.chip, { borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accent : p.card }]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[s.chipText, { color: on ? p.onAccent : p.ink }, ff(font.semi, '600')]}>{h.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
        </ScrollView>
        <View style={s.footer}>
          <Primary p={p} font={font} busy={busy === 'connect'} label={editing ? 'Save' : provider === 'outlook' ? 'Continue with Microsoft' : 'Continue with Google'} onPress={connect} disabled={selected.length === 0} />
        </View>
      </View>
    );
  }

  /* Connected mailboxes */
  const onThisPhone = new Set(emailSyncService.deviceMailboxes().map((d) => d.id));
  const bankLabel = (id: string) => {
    const b = banks.find((x) => x.id === id);
    return b ? `${b.bankName}${b.accountNumberSuffix ? ` ••${String(b.accountNumberSuffix).slice(-4)}` : ''}` : null;
  };

  return (
    <View style={[s.container, { backgroundColor: p.page }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={p.page} />
      {Header('Bank emails')}
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: insets.bottom + 28 }]} showsVerticalScrollIndicator={false}>
        {mailboxes.map((box) => {
          const local = onThisPhone.has(box.id);
          const error = box.lastError ? ERRORS[box.lastError] || ERRORS.failed : null;
          const lastCheck = emailSyncService.lastCheckAt(box.id) ?? box.lastSyncedAt;
          return (
            <Animated.View key={box.id} entering={FadeInDown.duration(300)} style={[s.card, { backgroundColor: p.card, borderColor: p.border }]}>
              <View style={s.inlineRow}>
                <View style={[s.rowIcon, { backgroundColor: p.soft }]}>
                  <Feather name="mail" size={16} color={p.accent} />
                </View>
                <View style={s.rowText}>
                  <Text style={[s.rowTitle, { color: p.ink }, ff(font.bold, '700')]} numberOfLines={1}>
                    {box.address || (box.provider === 'outlook' ? 'Outlook' : 'Gmail')}
                  </Text>
                  <Text style={[s.rowSub, { color: p.muted }, ff(font.body, '500')]} numberOfLines={1}>
                    {!local ? 'Connected on another phone' : box.status === 'paused' ? 'Paused' : timeAgo(lastCheck)}
                  </Text>
                </View>
                {local && (
                  <Switch
                    value={box.status === 'active'}
                    onValueChange={(v) => setPaused(box, !v)}
                    trackColor={{ false: p.trackOff, true: p.accent }}
                    thumbColor={box.status === 'active' ? p.onAccent : '#FFFFFF'}
                    accessibilityLabel="Read this mailbox"
                  />
                )}
              </View>

              {error && local && (
                <View style={[s.warn, { backgroundColor: p.warnBg }]}>
                  <Text style={[s.warnText, { color: p.warnFg }, ff(font.semi, '600')]}>{error}</Text>
                  {NEEDS_RECONNECT.has(box.lastError || '') && (
                    <Pressable onPress={() => reconnect(box)} disabled={!!busy} accessibilityRole="button">
                      <Text style={[s.warnAction, { color: p.warnFg }, ff(font.bold, '700')]}>{busy === box.id ? '…' : 'Reconnect'}</Text>
                    </Pressable>
                  )}
                </View>
              )}

              <Pressable onPress={() => startSetup(box)} style={[s.accounts, { borderTopColor: p.divider }]} accessibilityRole="button">
                <Text style={[s.accountsText, { color: p.ink }, ff(font.body, '500')]} numberOfLines={2}>
                  {box.bankProfileIds.map(bankLabel).filter(Boolean).join(', ') || 'No accounts'}
                </Text>
                <Feather name="chevron-right" size={18} color={p.muted} />
              </Pressable>

              <View style={s.actions}>
                {local && (
                  <Pressable onPress={checkNow} disabled={!!busy || box.status !== 'active'} style={[s.ghost, { borderColor: p.border }]} accessibilityRole="button">
                    {busy === 'check' ? (
                      <ActivityIndicator color={p.accent} />
                    ) : (
                      <Text style={[s.ghostText, { color: p.accent }, ff(font.bold, '700')]}>Check now</Text>
                    )}
                  </Pressable>
                )}
                <Pressable onPress={() => disconnect(box)} disabled={!!busy} style={[s.ghost, { borderColor: p.border }]} accessibilityRole="button">
                  <Text style={[s.ghostText, { color: p.danger }, ff(font.bold, '700')]}>Disconnect</Text>
                </Pressable>
              </View>
            </Animated.View>
          );
        })}

        {addable.length > 0 && mailboxes.length < MAX_MAILBOXES && (
          <Pressable onPress={() => setStep('intro')} style={[s.addRow, { borderColor: p.border }]} accessibilityRole="button">
            <Feather name="plus" size={18} color={p.accent} />
            <Text style={[s.ghostText, { color: p.accent }, ff(font.bold, '700')]}>Connect mail</Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
};

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingBottom: 8 },
  backBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 28, letterSpacing: -0.5, flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  stateTitle: { fontSize: 24, letterSpacing: -0.4, textAlign: 'center' },
  stateSub: { fontSize: 15, lineHeight: 22, marginTop: 8, textAlign: 'center' },

  body: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 12 },
  title: { fontSize: 30, letterSpacing: -0.8, lineHeight: 34 },
  points: { marginTop: 22, gap: 14 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pointIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  pointText: { flex: 1, fontSize: 14, lineHeight: 20 },
  link: { marginTop: 14, alignSelf: 'flex-start', paddingVertical: 6 },
  linkText: { fontSize: 14, textDecorationLine: 'underline' },
  footer: { paddingHorizontal: 24, paddingTop: 8 },
  primary: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 16 },
  secondary: { height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  secondaryText: { fontSize: 15 },

  scroll: { paddingHorizontal: 20, paddingTop: 4 },
  sectionTitle: { fontSize: 13, marginBottom: 8, marginLeft: 4 },
  group: { borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, minHeight: 62 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15 },
  rowSub: { fontSize: 12.5, marginTop: 2 },
  chips: { flexDirection: 'row', gap: 10 },
  chip: { flex: 1, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 14 },

  card: { borderWidth: 1, borderRadius: 22, padding: 16, marginTop: 12 },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  warn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12 },
  warnText: { flex: 1, fontSize: 13 },
  warnAction: { fontSize: 13.5 },
  accounts: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, marginTop: 14, paddingTop: 12 },
  accountsText: { flex: 1, fontSize: 13.5, lineHeight: 19 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  ghost: { flex: 1, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 14.5 },
  addRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, borderRadius: 26, borderWidth: 1, borderStyle: 'dashed', marginTop: 14 },
});

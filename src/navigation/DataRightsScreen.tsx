// src/navigation/DataRightsScreen.tsx
//
// Your data rights (DPDP Act 2023, s.11–14): see a summary of your data and who processes it,
// correct it, erase it, withdraw consent, name a nominee and raise a complaint. Every request
// is saved on the server, emailed to the privacy team, answered within 24–48 hours and shown here.

import React from 'react';
import { RupeeRefreshScrollView } from '../components/RupeeRefreshScrollView';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Modal,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Font from 'expo-font';
import { format } from 'date-fns';
import { hi as hiLocale } from 'date-fns/locale/hi';
import { useTheme, showGlobalAlert, showGlobalConfirm } from '../store';
import { useContactInfo } from '../services/contactInfo';
import { DeleteAccountModal } from '../components/DeleteAccountModal';
import { LegalLanguagePicker } from '../components/LegalLanguagePicker';
import { useLegalLanguageStore } from '../store/legalLanguageStore';
import { dataRightsText, translateServer, DataRightsText } from '../constants/legal/dataRightsText';
import type { LegalLanguage } from '../constants/legalLanguages';
import {
  privacyRightsService,
  DataSummary,
  Nominee,
  RightsKind,
  RightsRequest,
} from '../services/privacyRightsService';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

type Tone = 'green' | 'blue' | 'orange' | 'red' | 'neutral';
const TONES: Record<Tone, { light: [string, string]; dark: [string, string] }> = {
  green: { light: ['#E3F2E8', '#0B3D2C'], dark: ['rgba(184,243,107,0.14)', LIME] },
  blue: { light: ['#DCEBFF', '#1450A3'], dark: ['rgba(59,130,246,0.18)', '#93C5FD'] },
  orange: { light: ['#FFE8D9', '#B23F00'], dark: ['rgba(255,138,76,0.18)', '#FFB38A'] },
  red: { light: ['#FFE3E3', '#C92A2A'], dark: ['rgba(224,49,49,0.2)', '#FFA8A8'] },
  neutral: { light: ['#F1F5F2', '#3A4A42'], dark: ['rgba(255,255,255,0.08)', '#C9D9D0'] },
};

const STATUS_TONE: Record<RightsRequest['status'], Tone> = {
  open: 'blue',
  in_progress: 'orange',
  done: 'green',
  rejected: 'neutral',
};

function fmtDateIn(lang: LegalLanguage, ms: number | null | undefined): string {
  if (!ms) return '';
  return format(new Date(Number(ms)), 'd MMM yyyy', lang === 'hi' ? { locale: hiLocale } : undefined);
}

/** The screen's words and date format in the language chosen for the privacy notice. */
function useText(): { t: DataRightsText; lang: LegalLanguage; fmtDate: (ms: number | null | undefined) => string; tr: (en: string) => string } {
  const lang = useLegalLanguageStore((st) => st.language);
  const t = dataRightsText(lang);
  return { t, lang, fmtDate: (ms) => fmtDateIn(lang, ms), tr: (en) => translateServer(t, en) };
}

export const DataRightsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { t, lang, fmtDate, tr } = useText();
  // Bricolage has no Devanagari: other scripts use the system font
  const display = lang === 'en' && Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const contacts = useContactInfo();

  const ink = colors.text;
  const muted = colors.textSecondary;
  const pageBg = isDark ? colors.background : '#F3F6F4';
  const surface = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const accent = isDark ? LIME : FOREST;
  const tone = (t: Tone) => (isDark ? TONES[t].dark : TONES[t].light);

  const [summary, setSummary] = React.useState<DataSummary | null>(null);
  const [requests, setRequests] = React.useState<RightsRequest[]>([]);
  const [loadError, setLoadError] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [showAllRecords, setShowAllRecords] = React.useState(false);

  const [form, setForm] = React.useState<RightsKind | null>(null);
  const [nomineeOpen, setNomineeOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [sum, reqs] = await Promise.all([privacyRightsService.summary(), privacyRightsService.requests()]);
      setSummary(sum);
      setRequests(reqs);
      setLoadError('');
    } catch (e: any) {
      setLoadError(e?.message || 'load_failed');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    // Loads from the server; state is set only when the answer arrives
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);


  const withdraw = () => {
    showGlobalConfirm({
      title: t.withdrawConfirm.title,
      message: t.withdrawConfirm.message,
      confirmText: t.withdrawConfirm.confirm,
      cancelText: t.withdrawConfirm.cancel,
      isDestructive: true,
      icon: 'user-x',
      onConfirm: () => setDeleteOpen(true),
    });
  };

  const records = summary?.records ?? [];
  const shownRecords = showAllRecords ? records : records.filter((r) => (r.count ?? 0) > 0).slice(0, 6);
  const hiddenCount = records.length - shownRecords.length;
  const lastAccept = summary?.consent.history.find((h) => h.action === 'accept');

  return (
    <View style={{ flex: 1, backgroundColor: pageBg }}>
      <View style={[s.header, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
        <Pressable onPress={() => navigation.goBack()} style={[s.roundBtn, { backgroundColor: surface }]} accessibilityLabel={t.back}>
          <Feather name="arrow-left" size={20} color={ink} />
        </Pressable>
        <Text style={[s.headerTitle, { color: ink }]}>{t.screenTitle}</Text>
        <View style={{ width: 44 }} />
      </View>
      <View style={s.langRow}>
        <LegalLanguagePicker isDark={isDark} />
      </View>

      <RupeeRefreshScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }}
        refreshing={refreshing}
        onRefresh={() => { setRefreshing(true); load(); }}
      >
        <Animated.View entering={FadeInDown.duration(380)} style={s.hero}>
          <View pointerEvents="none" style={[s.ring, { width: 220, height: 220, borderRadius: 110, right: -80, top: -100 }]} />
          <View style={s.heroIcon}>
            <Feather name="user-check" size={22} color={FOREST} />
          </View>
          <Text style={[s.heroTitle, { fontFamily: display, fontWeight: display ? undefined : '800' }]}>{t.heroTitle}</Text>
          <Text style={s.heroSub}>{t.heroSub}</Text>
        </Animated.View>

        {/* What we hold */}
        <Animated.View entering={FadeInDown.delay(80).duration(380)}>
          <Text style={[s.section, { color: muted }]}>{t.whatWeHold}</Text>
          <View style={[s.card, { backgroundColor: surface, borderColor: line }]}>
            {loading ? (
              <View style={s.center}>
                <ActivityIndicator color={accent} />
              </View>
            ) : loadError ? (
              <View style={s.center}>
                <Text style={[s.rowDetail, { color: muted, textAlign: 'center' }]}>{loadError === 'load_failed' ? t.loadFailed : loadError}</Text>
                <Pressable onPress={() => { setLoading(true); load(); }} style={[s.smallBtn, { backgroundColor: tone('green')[0] }]} accessibilityRole="button">
                  <Text style={[s.smallBtnText, { color: tone('green')[1] }]}>{t.tryAgain}</Text>
                </Pressable>
              </View>
            ) : summary ? (
              <View style={s.pad}>
                <Text style={[s.kicker, { color: muted }]}>{t.account}</Text>
                <Text style={[s.value, { color: ink }]}>{summary.account.name || t.noName}</Text>
                <Text style={[s.rowDetail, { color: muted }]}>
                  {[summary.account.email, summary.account.phone, tr(summary.account.signInMethod)].filter(Boolean).join(' · ')}
                </Text>
                {summary.account.createdAt ? (
                  <Text style={[s.rowDetail, { color: muted }]}>{t.memberSince(fmtDate(summary.account.createdAt))}</Text>
                ) : null}

                <View style={[s.divider, { backgroundColor: line }]} />
                <Text style={[s.kicker, { color: muted }]}>{t.inYourAccount}</Text>
                {shownRecords.length === 0 ? (
                  <Text style={[s.rowDetail, { color: muted }]}>{t.nothingSaved}</Text>
                ) : (
                  shownRecords.map((r) => (
                    <View key={r.key} style={s.kv}>
                      <Text style={[s.kvLabel, { color: ink }]}>{tr(r.label)}</Text>
                      <Text style={[s.kvValue, { color: muted }]}>{r.count === null ? '—' : r.count.toLocaleString('en-IN')}</Text>
                    </View>
                  ))
                )}
                {summary.account.profile.some((p) => p.held) ? (
                  <Text style={[s.rowDetail, { color: muted, marginTop: 6 }]}>
                    {t.profile(
                      summary.account.profile
                        .filter((p) => p.held)
                        .map((p) => (lang === 'en' ? p.label.toLowerCase() : tr(p.label)))
                        .join(', '),
                    )}
                  </Text>
                ) : null}
                {hiddenCount > 0 || showAllRecords ? (
                  <Pressable onPress={() => setShowAllRecords((v) => !v)} hitSlop={8} accessibilityRole="button">
                    <Text style={[s.link, { color: accent }]}>{showAllRecords ? t.showLess : t.showEverything}</Text>
                  </Pressable>
                ) : null}

                <View style={[s.divider, { backgroundColor: line }]} />
                <Text style={[s.kicker, { color: muted }]}>{t.onlyOnPhone}</Text>
                {summary.onPhoneOnly.map((line) => (
                  <View key={line} style={s.bullet}>
                    <Feather name="smartphone" size={13} color={muted} style={{ marginTop: 3 }} />
                    <Text style={[s.bulletText, { color: ink }]}>{tr(line)}</Text>
                  </View>
                ))}

                <View style={[s.divider, { backgroundColor: line }]} />
                <Text style={[s.kicker, { color: muted }]}>{t.whoProcesses}</Text>
                {summary.processors.map((p) => (
                  <View key={p.name} style={s.proc}>
                    <Text style={[s.kvLabel, { color: ink }]}>{p.name}</Text>
                    <Text style={[s.rowDetail, { color: muted, marginTop: 0 }]}>{tr(p.purpose)}</Text>
                  </View>
                ))}
                <Text style={[s.rowDetail, { color: muted, marginTop: 6 }]}>{t.neverSell}</Text>

                <View style={[s.divider, { backgroundColor: line }]} />
                <Text style={[s.kicker, { color: muted }]}>{t.howLong}</Text>
                {summary.retention.map((line) => (
                  <View key={line} style={s.bullet}>
                    <Feather name="clock" size={13} color={muted} style={{ marginTop: 3 }} />
                    <Text style={[s.bulletText, { color: ink }]}>{tr(line)}</Text>
                  </View>
                ))}

                {lastAccept ? (
                  <>
                    <View style={[s.divider, { backgroundColor: line }]} />
                    <Text style={[s.kicker, { color: muted }]}>{t.yourConsent}</Text>
                    <Text style={[s.bulletText, { color: ink }]}>
                      {t.agreedOn(lastAccept.termsVersion ?? '', lastAccept.privacyVersion ?? '', fmtDate(lastAccept.at))}
                    </Text>
                  </>
                ) : null}
              </View>
            ) : null}
          </View>
        </Animated.View>

        {/* Use your rights */}
        <Animated.View entering={FadeInDown.delay(160).duration(380)}>
          <Text style={[s.section, { color: muted }]}>{t.useRights}</Text>
          <View style={[s.card, { backgroundColor: surface, borderColor: line }]}>
            <Row icon="edit-3" t="blue" title={t.correctTitle} detail={t.correctDetail} onPress={() => setForm('correction')} />
            <Row
              icon="user-plus"
              t="green"
              title={t.nomineeTitle}
              detail={t.nomineeDetail}
              trailing={summary?.nominee.set ? t.added : undefined}
              onPress={() => setNomineeOpen(true)}
            />
            <Row icon="file-text" t="neutral" title={t.copyTitle} detail={t.copyDetail} onPress={() => setForm('summary')} />
            <Row icon="pause-circle" t="orange" title={t.withdrawTitle} detail={t.withdrawDetail} onPress={withdraw} />
            <Row icon="trash-2" t="red" title={t.eraseTitle} detail={t.eraseDetail} onPress={() => setDeleteOpen(true)} last />
          </View>
        </Animated.View>

        {/* Complaints */}
        <Animated.View entering={FadeInDown.delay(220).duration(380)}>
          <Text style={[s.section, { color: muted }]}>{t.complaints}</Text>
          <View style={[s.card, { backgroundColor: surface, borderColor: line }]}>
            <Row icon="alert-circle" t="orange" title={t.complaintTitle} detail={t.complaintDetail(contacts.grievanceOfficer)} onPress={() => setForm('grievance')} />
            <Row icon="help-circle" t="neutral" title={t.otherTitle} detail={t.otherDetail} onPress={() => setForm('other')} last />
          </View>
          <Text style={[s.footnote, { color: muted }]}>{t.boardNote}</Text>
        </Animated.View>

        {/* My requests */}
        {requests.length > 0 ? (
          <Animated.View entering={FadeInDown.delay(280).duration(380)}>
            <Text style={[s.section, { color: muted }]}>{t.yourRequests}</Text>
            <View style={[s.card, { backgroundColor: surface, borderColor: line }]}>
              {requests.map((r, i) => {
                const [bg, fg] = tone(STATUS_TONE[r.status] ?? 'blue');
                return (
                  <View key={r.id} style={[s.pad, i < requests.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}>
                    <View style={s.reqHead}>
                      <Text style={[s.rowTitle, { color: ink, flex: 1 }]}>{t.kind[r.kind] ?? r.kindLabel}</Text>
                      <View style={[s.pill, { backgroundColor: bg }]}>
                        <Text style={[s.pillText, { color: fg }]}>{t.status[r.status] ?? r.status}</Text>
                      </View>
                    </View>
                    <Text style={[s.rowDetail, { color: muted }]}>
                      {t.sent(fmtDate(r.createdAt))}
                      {r.resolvedAt ? t.answered(fmtDate(r.resolvedAt)) : t.replyBy(fmtDate(r.dueAt))}
                    </Text>
                    {r.response ? (
                      <View style={[s.answer, { backgroundColor: tone('green')[0] }]}>
                        <Text style={[s.bulletText, { color: ink }]}>{r.response}</Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </Animated.View>
        ) : null}
      </RupeeRefreshScrollView>

      <RequestSheet
        key={form ?? 'none'}
        kind={form}
        onClose={() => setForm(null)}
        onEditProfile={() => {
          setForm(null);
          navigation.navigate('EditProfile');
        }}
        onSent={(req) => {
          setForm(null);
          setRequests((list) => [req as RightsRequest, ...list]);
          load();
          showGlobalAlert(t.requestSent, t.requestSentBody(fmtDate(req.dueAt)));
        }}
      />
      {nomineeOpen ? <NomineeSheet visible onClose={() => setNomineeOpen(false)} onChanged={() => load()} /> : null}
      <DeleteAccountModal visible={deleteOpen} onClose={() => setDeleteOpen(false)} />
    </View>
  );
};

/** Theme values the sheets share with the screen. */
function useUi() {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const lang = useLegalLanguageStore((st) => st.language);
  const display = lang === 'en' && Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  return {
    insets,
    isDark,
    display,
    ink: colors.text,
    muted: colors.textSecondary,
    surface: colors.card,
    line: isDark ? colors.border : '#E1E9E4',
    accent: isDark ? LIME : FOREST,
    accentFg: isDark ? FOREST : LIME,
  };
}

/* Sheets ----------------------------------------------------------- */

function Row({
  icon,
  t,
  title,
  detail,
  onPress,
  last,
  trailing,
}: {
  icon: keyof typeof Feather.glyphMap;
  t: Tone;
  title: string;
  detail: string;
  onPress?: () => void;
  last?: boolean;
  trailing?: string;
}) {
  const { ink, muted, line, isDark } = useUi();
  const [bg, fg] = isDark ? TONES[t].dark : TONES[t].light;
  const rowStyle = [s.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }];
  const content = (
    <>
      <View style={[s.tile, { backgroundColor: bg }]}>
        <Feather name={icon} size={18} color={fg} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.rowTitle, { color: ink }]}>{title}</Text>
        <Text style={[s.rowDetail, { color: muted }]}>{detail}</Text>
      </View>
      {trailing ? <Text style={[s.trailing, { color: muted }]}>{trailing}</Text> : null}
      {onPress ? <Feather name="chevron-right" size={16} color={muted} /> : null}
    </>
  );
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => [...rowStyle, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={title}>
      {content}
    </Pressable>
  ) : (
    <View style={rowStyle}>{content}</View>
  );
}

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const { insets, surface, line, ink, muted, display } = useUi();
  const { t } = useText();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t.close} />
        <View style={[s.sheet, { backgroundColor: surface, paddingBottom: insets.bottom + 18 }]}>
          <View style={[s.grabber, { backgroundColor: line }]} />
          <View style={s.sheetHead}>
            <Text style={[s.sheetTitle, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel={t.close}>
              <Feather name="x" size={20} color={muted} />
            </Pressable>
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field(props: React.ComponentProps<typeof TextInput> & { label: string }) {
  const { muted, ink, line, isDark } = useUi();
  const { label, style, ...rest } = props;
  return (
    <View style={{ marginTop: 12 }}>
      <Text style={[s.kicker, { color: muted }]}>{label}</Text>
      <TextInput
        placeholderTextColor={muted}
        style={[s.input, { color: ink, borderColor: line, backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F7FAF8' }, style]}
        {...rest}
      />
    </View>
  );
}

function PrimaryButton({ label, onPress, busy, disabled }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const { accent, accentFg } = useUi();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.btn, { backgroundColor: accent, opacity: disabled ? 0.5 : 1 }, pressed && { transform: [{ scale: 0.98 }] }]}
      accessibilityRole="button"
    >
      {busy ? <ActivityIndicator color={accentFg} /> : <Text style={[s.btnText, { color: accentFg }]}>{label}</Text>}
    </Pressable>
  );
}

function RequestSheet({
  kind,
  onClose,
  onSent,
  onEditProfile,
}: {
  kind: RightsKind | null;
  onClose: () => void;
  onSent: (r: RightsRequest) => void;
  onEditProfile: () => void;
}) {
  const { muted, accent } = useUi();
  const { t } = useText();
  const [details, setDetails] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const f = kind ? t.forms[kind] : null;
  if (!f || !kind) return null;
  const send = async () => {
    if (f.required && !details.trim()) {
      setErr(t.needDetails);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      onSent(await privacyRightsService.createRequest(kind, details.trim()));
    } catch (e: any) {
      setErr(e?.message || t.sendFailed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible title={f.title} onClose={onClose}>
      <Text style={[s.bulletText, { color: muted }]}>{f.intro}</Text>
      {kind === 'correction' ? (
        <Pressable onPress={onEditProfile} hitSlop={8} accessibilityRole="link">
          <Text style={[s.link, { color: accent }]}>{t.openEditProfile}</Text>
        </Pressable>
      ) : null}
      <Field label={t.details} value={details} onChangeText={setDetails} placeholder={f.placeholder} multiline maxLength={2000} style={{ minHeight: 110, textAlignVertical: 'top' }} />
      {err ? <Animated.Text entering={FadeIn} style={s.error}>{err}</Animated.Text> : null}
      <PrimaryButton label={t.sendRequest} onPress={send} busy={busy} />
      <Text style={[s.footnote, { color: muted, textAlign: 'center' }]}>{t.replyNote}</Text>
    </Sheet>
  );
}

function NomineeSheet({ visible, onClose, onChanged }: { visible: boolean; onClose: () => void; onChanged: () => void }) {
  const { muted, accent, isDark } = useUi();
  const n = useText().t.nominee;
  const [current, setCurrent] = React.useState<Nominee | null>(null);
  const [name, setName] = React.useState('');
  const [contact, setContact] = React.useState('');
  const [relation, setRelation] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [loadingNominee, setLoadingNominee] = React.useState(true);
  const [err, setErr] = React.useState('');

  // Mounted only while open, so this runs once per opening
  const loadFailedText = n.loadFailed;
  React.useEffect(() => {
    privacyRightsService
      .nominee()
      .then((n) => {
        setCurrent(n);
        setName(n?.name ?? '');
        setContact(n?.contact ?? '');
        setRelation(n?.relation ?? '');
      })
      .catch((e) => setErr(e?.message || loadFailedText))
      .finally(() => setLoadingNominee(false));
    // Load once per opening; a language change doesn't reload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    if (!name.trim() || !contact.trim()) {
      setErr(n.needBoth);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await privacyRightsService.setNominee({ name: name.trim(), contact: contact.trim(), relation: relation.trim() });
      onChanged();
      onClose();
      showGlobalAlert(n.saved, n.savedBody(name.trim()));
    } catch (e: any) {
      setErr(e?.message || n.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    showGlobalConfirm({
      title: n.removeConfirm.title,
      message: n.removeConfirm.message,
      confirmText: n.removeConfirm.confirm,
      cancelText: n.removeConfirm.cancel,
      isDestructive: true,
      icon: 'user-minus',
      onConfirm: async () => {
        try {
          await privacyRightsService.removeNominee();
          onChanged();
          onClose();
        } catch (e: any) {
          showGlobalAlert(n.removeFailed, e?.message || n.tryAgain);
        }
      },
    });
  };

  return (
    <Sheet visible={visible} title={current ? n.titleCurrent : n.titleNew} onClose={onClose}>
      <Text style={[s.bulletText, { color: muted }]}>{n.intro}</Text>
      {loadingNominee ? (
        <View style={s.center}>
          <ActivityIndicator color={accent} />
        </View>
      ) : (
        <>
          <Field label={n.fullName} value={name} onChangeText={setName} placeholder={n.fullNamePh} maxLength={80} autoCapitalize="words" />
          <Field label={n.contact} value={contact} onChangeText={setContact} placeholder={n.contactPh} maxLength={254} autoCapitalize="none" keyboardType="email-address" />
          <Field label={n.relation} value={relation} onChangeText={setRelation} placeholder={n.relationPh} maxLength={40} />
          {err ? <Animated.Text entering={FadeIn} style={s.error}>{err}</Animated.Text> : null}
          <PrimaryButton label={current ? n.saveChanges : n.save} onPress={save} busy={busy} />
          {current ? (
            <Pressable onPress={remove} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'center' }}>
              <Text style={[s.link, { color: isDark ? '#FFA8A8' : '#C92A2A' }]}>{n.remove}</Text>
            </Pressable>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 6 },
  roundBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '700' },
  langRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingTop: 4 },

  hero: { marginTop: 10, borderRadius: 26, backgroundColor: FOREST, padding: 22, overflow: 'hidden' },
  ring: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(184,243,107,0.16)' },
  heroIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: '#FFFFFF', fontSize: 26, letterSpacing: -0.6, marginTop: 16 },
  heroSub: { color: '#D9E7DF', fontSize: 14, lineHeight: 20, marginTop: 6 },

  section: { fontSize: 13, fontWeight: '700', paddingHorizontal: 4, paddingTop: 22, paddingBottom: 10 },
  card: { borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  pad: { paddingHorizontal: 16, paddingVertical: 14 },
  center: { padding: 24, alignItems: 'center', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14 },
  tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowDetail: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  trailing: { fontSize: 12, fontWeight: '600' },

  kicker: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  value: { fontSize: 16, fontWeight: '700' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 14 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  kvLabel: { fontSize: 14, fontWeight: '500' },
  kvValue: { fontSize: 14, fontWeight: '600' },
  proc: { paddingVertical: 5 },
  bullet: { flexDirection: 'row', gap: 8, paddingVertical: 3 },
  bulletText: { flex: 1, fontSize: 14, lineHeight: 20 },
  link: { fontSize: 14, fontWeight: '700', marginTop: 10 },
  footnote: { fontSize: 12, lineHeight: 17, paddingHorizontal: 4, marginTop: 10 },

  smallBtn: { paddingHorizontal: 16, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  smallBtnText: { fontSize: 14, fontWeight: '700' },

  reqHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: { paddingHorizontal: 10, height: 24, borderRadius: 12, justifyContent: 'center' },
  pillText: { fontSize: 12, fontWeight: '700' },
  answer: { borderRadius: 14, padding: 12, marginTop: 10 },

  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sheetTitle: { fontSize: 22, letterSpacing: -0.4 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  error: { color: '#C92A2A', fontSize: 13, fontWeight: '600', marginTop: 10 },
  btn: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  btnText: { fontSize: 16, fontWeight: '700' },
});

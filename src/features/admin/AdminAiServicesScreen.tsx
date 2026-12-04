// AI services: one master switch per AI feature, what's busy on its own, and the free
// providers each feature tries, in order. Admins switch; every change goes to Audit logs.
// Turning a feature off asks for a short reason and when it should come back; users then see
// the same one-line notice the app shows when the free limits run out.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { adminService, type AdminAiService, type AdminAiServicesState } from '../../services/adminService';
import { AiServiceNotice } from '../../components/AiServiceNotice';
import { BrandSwitch } from '../../components/BrandSwitch';
import { DateTimePickerSheet } from '../../components/DateTimePickerSheet';
import { useAuthStore } from '../../store';
import { apiFetch } from '../../services/apiClient';

/** What picked a voice entry's category, in words (category engine sources). */
const CATEGORY_SOURCE_LABEL: Record<string, string> = {
  rule: 'Saved rule',
  history: 'Past choices',
  custom: 'Own tag',
  said: 'Word said',
  brand: 'Known brand',
  self: 'Own account',
  shared_rules: 'Shared rules',
  person: 'Person',
  direction: 'Money in/out',
  ai: 'AI',
  none: 'No guess',
};
import { aiStatus, formatBackTime, type AiServiceStatus } from '../../services/aiStatusService';
import {
  useAdminTheme,
  ff,
  AdminHeader,
  IconTile,
  Pill,
  SectionLabel,
  Segmented,
  HeroRings,
  FOREST,
  LIME,
  MIST,
  type Tint,
} from './adminTheme';

type Icon = React.ComponentProps<typeof Feather>['name'];
const ICONS: Record<AdminAiService['key'], { icon: Icon; tint: 'green' | 'blue' | 'coral' | 'lilac' }> = {
  chat: { icon: 'message-circle', tint: 'green' },
  scan: { icon: 'image', tint: 'blue' },
  statement: { icon: 'file-text', tint: 'coral' },
  voice: { icon: 'mic', tint: 'lilac' },
};
const REASONS = ['Maintenance', 'Upgrading models', 'High demand'];
type Resume = 'keep' | 'manual' | 'hour' | 'custom';

const minsLeft = (iso: string | null) => (iso ? Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 60_000)) : 0);
const clock = (iso: string) => formatBackTime(Date.parse(iso));

/** Furthest ahead the server accepts an automatic turn-on (7 days). */
const MAX_AHEAD_MS = 7 * 24 * 60 * 60_000;

/** Where the picker opens: two hours from now, on the next full hour. */
const suggestedTime = () => {
  const d = new Date(Date.now() + 2 * 60 * 60_000);
  d.setMinutes(0, 0, 0);
  return d;
};

export const AdminAiServicesScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { p, font, isDark } = useAdminTheme();
  const myId = useAuthStore((st) => st.user?.id);

  const [data, setData] = useState<AdminAiServicesState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [pausing, setPausing] = useState<{ svc: AdminAiService; edit: boolean } | null>(null);
  // How often people fix each field of a voice entry (last 30 days)
  const [voiceAccuracy, setVoiceAccuracy] = useState<{
    entries: number;
    fields: { field: string; corrected: number; total: number; rate: number | null }[];
    /** Per category source: how often the category it picked was fixed (flagged above 5%). */
    categorySources?: { source: string; corrected: number; total: number; rate: number | null; flagged: boolean }[];
  } | null>(null);
  useEffect(() => {
    apiFetch('/admin/ai/voice-accuracy')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setVoiceAccuracy(j))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await adminService.getAiServices());
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Couldn’t load AI services.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const save = async (svc: AdminAiService, body: { enabled: boolean; reason?: string | null; resumeAt?: string | null }) => {
    setSaving(svc.key);
    try {
      setData(await adminService.setAiService(svc.key, body));
      setError(null);
      setPausing(null);
      aiStatus.refresh(true);
    } catch (e: any) {
      setError(e?.message || 'Couldn’t save.');
    } finally {
      setSaving(null);
    }
  };

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Main');
  };

  const services = data?.services ?? [];
  const liveCount = services.filter((s) => s.state === 'live').length;
  const busyCount = services.filter((s) => s.state === 'busy').length;
  const offCount = services.filter((s) => s.state === 'paused').length;
  const allLive = services.length > 0 && liveCount === services.length;

  const subText = [{ fontSize: 12.5, color: p.muted }, ff(font.body, '500')];

  const pill = (s: AdminAiService): { label: string; tint: Tint } =>
    s.state === 'paused'
      ? { label: s.updatedBy && s.updatedBy === myId ? 'Off by you' : 'Off by admin', tint: p.tint.coral }
      : s.state === 'busy'
      ? { label: 'Busy', tint: p.tint.amber }
      : { label: 'Live', tint: p.tint.green };

  const detail = (s: AdminAiService) => {
    if (s.state === 'paused') {
      const since = s.updatedAt ? `Since ${clock(s.updatedAt)}` : 'Turned off';
      return s.resumeAt ? `${since} · on at ${clock(s.resumeAt)}` : since;
    }
    if (s.state === 'busy') return `Auto · retrying ${s.until ? clock(s.until) : 'soon'}`;
    const next = s.providers.find((pr) => !pr.restingUntil);
    return `${next ? next.label : 'Ready'} · ${s.usedToday ?? 0} today`;
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <AdminHeader
        title="AI services"
        leading={
          <TouchableOpacity
            onPress={goBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
            activeOpacity={0.7}
            style={[styles.iconBtn, { borderColor: p.line, backgroundColor: p.card }]}
          >
            <Feather name="arrow-left" size={18} color={p.text} />
          </TouchableOpacity>
        }
        onRefresh={load}
        refreshing={loading && !!data}
      />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }} showsVerticalScrollIndicator={false}>
        {!data && loading ? <ActivityIndicator style={{ marginTop: 60 }} color={isDark ? LIME : FOREST} /> : null}

        {error ? (
          <View style={[styles.error, { backgroundColor: p.tint.coral.bg }]}>
            <Feather name="alert-circle" size={16} color={p.tint.coral.fg} />
            <Text style={[{ flex: 1, fontSize: 13, color: p.tint.coral.fg }, ff(font.bodySemi, '600')]}>{error}</Text>
          </View>
        ) : null}

        {data ? (
          <>
            {/* Right now */}
            <View style={styles.hero}>
              <HeroRings big={200} small={130} />
              <View style={styles.heroRow}>
                <View style={[styles.heroIcon, { backgroundColor: allLive ? 'rgba(184,243,107,0.16)' : 'rgba(255,176,32,0.18)' }]}>
                  <Feather name={allLive ? 'check' : 'alert-circle'} size={18} color={allLive ? LIME : '#FFD27A'} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[{ fontSize: 22, color: '#FFFFFF' }, ff(font.displayBold, '700')]}>
                    {liveCount} of {services.length} live
                  </Text>
                  <Text style={[{ fontSize: 13, color: MIST, marginTop: 2 }, ff(font.body, '500')]}>
                    {allLive
                      ? 'Everything is working'
                      : [busyCount ? `${busyCount} busy on its own` : '', offCount ? `${offCount} turned off` : '']
                          .filter(Boolean)
                          .join(' · ')}
                  </Text>
                </View>
              </View>
            </View>

            <SectionLabel right={<Text style={subText}>Switch = master switch</Text>}>Services</SectionLabel>
            <View style={[styles.group, { backgroundColor: p.card, borderColor: p.line }]}>
              {services.map((s, i) => {
                const pl = pill(s);
                const ic = ICONS[s.key];
                return (
                  <View key={s.key} style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: p.divider }]}>
                    <View style={styles.rowTop}>
                      <IconTile tint={p.tint[ic.tint]}>
                        <Feather name={ic.icon} size={18} color={p.tint[ic.tint].fg} />
                      </IconTile>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[{ fontSize: 15, color: p.text }, ff(font.bodyBold, '700')]} numberOfLines={1}>
                          {s.name}
                        </Text>
                        <View style={styles.rowMeta}>
                          <Pill tint={pl.tint} label={pl.label} font={font} small />
                          <Text style={[subText, { flexShrink: 1 }]} numberOfLines={1}>
                            {detail(s)}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.switchBox}>
                        {saving === s.key ? (
                          <ActivityIndicator color={isDark ? LIME : FOREST} />
                        ) : (
                          <BrandSwitch
                            value={s.enabled}
                            disabled={!!saving}
                            onValueChange={(on) => (on ? save(s, { enabled: true }) : setPausing({ svc: s, edit: false }))}
                            accessibilityLabel={s.name}
                          />
                        )}
                      </View>
                    </View>
                    {s.state === 'paused' && s.message ? (
                      <View style={[styles.sees, { backgroundColor: p.bg }]}>
                        <Text style={[{ fontSize: 12.5, lineHeight: 18, color: p.sub }, ff(font.body, '500')]}>
                          Users see: “{s.message}”{' '}
                          <Text
                            onPress={() => setPausing({ svc: s, edit: true })}
                            accessibilityRole="link"
                            style={[{ color: p.link, textDecorationLine: 'underline' }, ff(font.bodyBold, '700')]}
                          >
                            Edit
                          </Text>
                        </Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>

            {/* Voice accuracy */}
            {voiceAccuracy && voiceAccuracy.entries > 0 ? (
              <>
                <SectionLabel right={<Text style={subText}>{voiceAccuracy.entries} entries · 30 days</Text>}>Voice: fixed by hand</SectionLabel>
                <View style={[styles.group, { backgroundColor: p.card, borderColor: p.line }]}>
                  {voiceAccuracy.fields.map((f, i) => (
                    <View key={f.field} style={[styles.change, i > 0 && { borderTopWidth: 1, borderTopColor: p.divider }]}>
                      <Text style={[{ flex: 1, fontSize: 14, color: p.text }, ff(font.bodySemi, '600')]}>
                        {f.field === 'note' ? 'Note' : f.field.charAt(0).toUpperCase() + f.field.slice(1)}
                      </Text>
                      <Text style={[{ fontSize: 14, color: (f.rate ?? 0) > 20 ? p.danger : p.text }, ff(font.bodyBold, '700')]}>
                        {f.rate === null ? '–' : `${f.rate}%`}
                      </Text>
                      <Text style={[subText, { marginLeft: 8 }]}>
                        {f.corrected}/{f.total}
                      </Text>
                    </View>
                  ))}
                </View>
                {voiceAccuracy.categorySources?.length ? (
                  <>
                    <SectionLabel right={<Text style={subText}>red above 5%</Text>}>Voice: category fixed, by source</SectionLabel>
                    <View style={[styles.group, { backgroundColor: p.card, borderColor: p.line }]}>
                      {voiceAccuracy.categorySources.map((s, i) => (
                        <View key={s.source} style={[styles.change, i > 0 && { borderTopWidth: 1, borderTopColor: p.divider }]}>
                          <Text style={[{ flex: 1, fontSize: 14, color: p.text }, ff(font.bodySemi, '600')]}>
                            {CATEGORY_SOURCE_LABEL[s.source] ?? s.source}
                          </Text>
                          <Text style={[{ fontSize: 14, color: s.flagged ? p.danger : p.text }, ff(font.bodyBold, '700')]}>
                            {s.rate === null ? '–' : `${s.rate}%`}
                          </Text>
                          <Text style={[subText, { marginLeft: 8 }]}>
                            {s.corrected}/{s.total}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </>
                ) : null}
              </>
            ) : null}

            {/* Audit */}
            {data.changes.length ? (
              <>
                <SectionLabel>Recent changes</SectionLabel>
                <View style={[styles.group, { backgroundColor: p.card, borderColor: p.line }]}>
                  {data.changes.slice(0, 6).map((c, i) => (
                    <View key={`${c.at}-${i}`} style={[styles.change, i > 0 && { borderTopWidth: 1, borderTopColor: p.divider }]}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[{ fontSize: 14, color: p.text }, ff(font.bodySemi, '600')]} numberOfLines={1}>
                          {c.reason}
                        </Text>
                        <Text style={[subText, { marginTop: 2 }]}>{c.by}</Text>
                      </View>
                      <Text style={subText}>{clock(c.at)}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            <Text style={[subText, { textAlign: 'center', marginTop: 18, lineHeight: 17 }]}>
              Turning a service off stops it for every user right away. Every change goes to Audit logs.
            </Text>
          </>
        ) : null}
      </ScrollView>

      {pausing ? (
        <PauseSheet
          svc={pausing.svc}
          edit={pausing.edit}
          saving={saving === pausing.svc.key}
          onCancel={() => setPausing(null)}
          onConfirm={(reason, resumeAt) => save(pausing.svc, { enabled: false, reason, resumeAt })}
        />
      ) : null}
    </View>
  );
};

const PauseSheet: React.FC<{
  svc: AdminAiService;
  /** The service is already off: change what users see and when it comes back. */
  edit?: boolean;
  saving: boolean;
  onCancel: () => void;
  onConfirm: (reason: string | null, resumeAt: string | null) => void;
}> = ({ svc, edit = false, saving, onCancel, onConfirm }) => {
  const insets = useSafeAreaInsets();
  const { p, font, isDark } = useAdminTheme();
  const current = edit && svc.resumeAt && Date.parse(svc.resumeAt) > Date.now() ? new Date(Date.parse(svc.resumeAt)) : null;
  const [reason, setReason] = useState(edit ? svc.reason ?? '' : '');
  const [resume, setResume] = useState<Resume>(current ? 'keep' : 'manual');
  // "Pick time" opens the app's date and time picker; the chosen time shows on the option
  const [customAt, setCustomAt] = useState<Date | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const ic = ICONS[svc.key];

  const resumeAt = useMemo(
    () =>
      resume === 'keep'
        ? current
        : resume === 'hour'
        ? new Date(Date.now() + 60 * 60_000)
        : resume === 'custom'
        ? customAt
        : null,
    [resume, customAt],
  );
  const preview: AiServiceStatus = { state: 'paused', until: resumeAt?.getTime() ?? null, reason: reason.trim() || null };
  const accent = isDark ? LIME : FOREST;
  const label = [{ fontSize: 13, color: p.text, marginTop: 18, marginBottom: 8 }, ff(font.bodyBold, '700')];

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Cancel" />
        <View style={[styles.sheet, { backgroundColor: p.card, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={[styles.grabber, { backgroundColor: p.line }]} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 }}>
            <IconTile tint={p.tint[ic.tint]} size={44}>
              <Feather name={ic.icon} size={20} color={p.tint[ic.tint].fg} />
            </IconTile>
            <View style={{ flex: 1 }}>
              <Text style={[{ fontSize: 21, color: p.text }, ff(font.display, '800')]}>
                {edit ? 'Edit what users see' : `Turn off ${svc.name}?`}
              </Text>
              <Text style={[{ fontSize: 13, color: p.sub, marginTop: 2 }, ff(font.body, '500')]}>
                {edit ? `${svc.name} stays off. Users see the new message at once.` : 'All users, right away. The server stops answering too.'}
              </Text>
            </View>
          </View>

          <Text style={label}>Reason users see</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            {REASONS.map((r) => {
              const on = reason === r;
              return (
                <TouchableOpacity
                  key={r}
                  onPress={() => setReason(on ? '' : r)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  activeOpacity={0.8}
                  style={[styles.option, { borderColor: on ? accent : p.line, backgroundColor: on ? accent : p.card }]}
                >
                  <Text style={[{ fontSize: 13, color: on ? (isDark ? FOREST : '#FFFFFF') : p.text }, ff(font.bodySemi, '600')]}>{r}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="Optional, e.g. Upgrading models"
            placeholderTextColor={p.muted}
            multiline
            textAlignVertical="top"
            accessibilityLabel="Reason users see"
            style={[styles.input, { borderColor: p.line, backgroundColor: p.bg, color: p.text }, ff(font.body, '500')]}
          />
          <Text style={[{ fontSize: 11, color: p.muted, marginTop: 6, marginLeft: 4 }, ff(font.body, '500')]}>
            The return time is added for you.
          </Text>

          <Text style={label}>Turn back on</Text>
          <Segmented<Resume>
            value={resume}
            onChange={(id) => (id === 'custom' ? setPicking(true) : setResume(id))}
            options={[
              ...(current ? [{ id: 'keep' as Resume, label: formatBackTime(current.getTime()) }] : []),
              { id: 'manual', label: 'Myself' },
              { id: 'hour', label: 'In 1 hour' },
              { id: 'custom', label: customAt ? formatBackTime(customAt.getTime()) : 'Pick time' },
            ]}
          />
          <DateTimePickerSheet
            visible={picking}
            mode="datetime"
            title="Turn back on at"
            confirmLabel="Set time"
            value={customAt ?? suggestedTime()}
            minimumDate={new Date()}
            maximumDate={new Date(Date.now() + MAX_AHEAD_MS)}
            onClose={() => setPicking(false)}
            onConfirm={(d) => {
              setPicking(false);
              // A time already gone would turn it straight back on
              if (d.getTime() <= Date.now() + 60_000) return setPickError('Pick a time later than now.');
              if (d.getTime() > Date.now() + MAX_AHEAD_MS) return setPickError('Pick a time within 7 days.');
              setPickError(null);
              setCustomAt(d);
              setResume('custom');
            }}
          />
          {pickError ? (
            <Text style={[{ fontSize: 12, color: p.danger, marginTop: 6, marginLeft: 4 }, ff(font.bodySemi, '600')]}>{pickError}</Text>
          ) : null}

          <Text style={label}>Preview</Text>
          <View style={{ backgroundColor: p.bg, borderRadius: 22, padding: 12 }}>
            <AiServiceNotice service={svc.key} status={preview} />
          </View>

          <TouchableOpacity
            onPress={() => onConfirm(reason.trim() || null, resumeAt ? resumeAt.toISOString() : null)}
            disabled={saving}
            accessibilityRole="button"
            activeOpacity={0.85}
            style={[styles.primary, { backgroundColor: isDark ? LIME : FOREST }]}
          >
            {saving ? (
              <ActivityIndicator color={isDark ? FOREST : LIME} />
            ) : (
              <Text style={[{ fontSize: 16, color: isDark ? FOREST : LIME }, ff(font.bodyBold, '700')]}>{edit ? 'Save' : `Turn off ${svc.name}`}</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onCancel}
            accessibilityRole="button"
            activeOpacity={0.8}
            style={[styles.secondary, { borderColor: p.line, backgroundColor: p.card }]}
          >
            <Text style={[{ fontSize: 15, color: p.text }, ff(font.bodySemi, '600')]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  iconBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 16, marginBottom: 12 },
  hero: { backgroundColor: FOREST, borderRadius: 24, padding: 18, overflow: 'hidden' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  row: { paddingVertical: 14 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  switchBox: { minWidth: 52, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  sees: { marginTop: 10, marginLeft: 52, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  group: { borderRadius: 24, borderWidth: 1, paddingHorizontal: 16 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center' },
  option: { height: 34, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, maxHeight: 140, borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14, lineHeight: 20 },
  primary: { marginTop: 20, height: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  secondary: { marginTop: 10, height: 50, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});

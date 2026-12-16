// Admin → Settings → App status: maintenance mode (canvas boards M3 to M5,
// docs/plans/maintenance-mode.md). Turning it on blocks the app for everyone but admins within
// about 30 seconds; every change goes to Audit logs. MAINTENANCE_MODE on the server is the backup
// switch and is shown here, read-only.

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, Modal, Pressable } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { adminService, type AdminMaintenanceState } from '../../services/adminService';
import { checkMaintenance } from '../../services/maintenanceService';
import { ToggleSquash } from '../../components/ToggleSquash';
import { DateTimePickerSheet } from '../../components/DateTimePickerSheet';
import { KeyboardSheetModal } from '../../components/KeyboardSheetModal';
import { MaintenanceView } from '../../components/MaintenanceScreen';
import { DEFAULT_MAINTENANCE_MESSAGE, formatBackBy } from '../../utils/maintenance';
import { useAuthStore } from '../../store';
import { useAdminTheme, ff, AdminHeader, IconTile, Pill, SectionLabel, Segmented, FOREST, LIME } from './adminTheme';

type BackBy = 'none' | 'hour' | 'custom';

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();

const backByLabel = (iso: string) => {
  const f = formatBackBy(iso);
  return f ? `${f.day}, ${f.time} ${f.ampm}` : 'Pick time';
};

export const AdminMaintenanceScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { p, font, isDark } = useAdminTheme();
  const myId = useAuthStore((st) => st.user?.id);

  const [data, setData] = useState<AdminMaintenanceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const [message, setMessage] = useState('');
  const [backBy, setBackBy] = useState<BackBy>('none');
  const [customAt, setCustomAt] = useState<Date | null>(null);
  /** The picker's starting time and earliest time, set when it opens. */
  const [picking, setPicking] = useState<false | { value: Date; min: Date }>(false);
  const [confirming, setConfirming] = useState(false);
  const [notify, setNotify] = useState(true);
  /** Open with the time to show, or false when closed. */
  const [previewing, setPreviewing] = useState<false | { until: string | null }>(false);

  const fill = (d: AdminMaintenanceState) => {
    setMessage(d.admin.message || '');
    const until = d.admin.until && Date.parse(d.admin.until) > Date.now() ? new Date(d.admin.until) : null;
    setCustomAt(until);
    setBackBy(until ? 'custom' : 'none');
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await adminService.getMaintenance();
      setData(d);
      fill(d);
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Couldn’t load app status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    adminService
      .getMaintenance()
      .then((d) => {
        if (!alive) return;
        setData(d);
        fill(d);
      })
      .catch((e: any) => alive && setError(e?.message || 'Couldn’t load app status.'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const untilIso = (): string | undefined =>
    backBy === 'hour'
      ? new Date(Date.now() + 60 * 60_000).toISOString()
      : backBy === 'custom' && customAt
        ? customAt.toISOString()
        : undefined;

  const save = async (on: boolean, withNotify = false) => {
    setSaving(true);
    setNote(null);
    try {
      const res = await adminService.setMaintenance({
        on,
        message: message.trim() || undefined,
        until: on ? untilIso() : undefined,
        notify: on && withNotify,
      });
      setData(res);
      fill(res);
      setError(null);
      setConfirming(false);
      setNote(
        on
          ? res.notified
            ? 'Maintenance is on. Push notification sent.'
            : 'Maintenance is on. Users see the screen within 30 seconds.'
          : res.envOn
            ? 'Your switch is off, but MAINTENANCE_MODE on the server keeps it on.'
            : 'Maintenance is off. The app is open again.',
      );
      checkMaintenance();
    } catch (e: any) {
      setError(e?.message || 'Couldn’t save.');
    } finally {
      setSaving(false);
    }
  };

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Main');
  };

  const adminOn = !!data?.admin.on;
  const accent = isDark ? LIME : FOREST;
  const subText = [{ fontSize: 12.5, color: p.muted }, ff(font.body, '500')];
  const label = [{ fontSize: 13, color: p.text, marginTop: 18, marginBottom: 8 }, ff(font.bodyBold, '700')];
  const changed = data?.admin.changedAt
    ? `Turned ${adminOn ? 'on' : 'off'} ${clock(data.admin.changedAt)} by ${data.admin.changedBy === myId ? 'you' : 'an admin'}`
    : null;

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <AdminHeader
        title="App status"
        subtitle="Maintenance mode for everyone"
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

      <KeyboardAwareScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
        showsVerticalScrollIndicator={false}
      >
        {!data && loading ? <ActivityIndicator style={{ marginTop: 60 }} color={accent} /> : null}

        {error ? (
          <View style={[styles.banner, { backgroundColor: p.tint.coral.bg }]}>
            <Feather name="alert-circle" size={16} color={p.tint.coral.fg} />
            <Text style={[{ flex: 1, fontSize: 13, color: p.tint.coral.fg }, ff(font.bodySemi, '600')]}>{error}</Text>
          </View>
        ) : null}
        {note ? (
          <View style={[styles.banner, { backgroundColor: p.tint.green.bg }]}>
            <Feather name="check-circle" size={16} color={p.tint.green.fg} />
            <Text style={[{ flex: 1, fontSize: 13, color: p.tint.green.fg }, ff(font.bodySemi, '600')]}>{note}</Text>
          </View>
        ) : null}

        {data ? (
          <>
            {/* The switch (M3 / M5) */}
            <View style={[styles.card, { backgroundColor: p.card, borderColor: data.on ? p.dangerLine : p.line }]}>
              <View style={styles.rowTop}>
                <IconTile tint={data.on ? p.tint.coral : p.tint.green}>
                  <Feather name="tool" size={18} color={data.on ? p.tint.coral.fg : p.tint.green.fg} />
                </IconTile>
                <View style={{ flex: 1 }}>
                  <Text style={[{ fontSize: 16, color: p.text }, ff(font.bodyBold, '700')]}>Maintenance mode</Text>
                  <Text style={[subText, { marginTop: 2 }]}>{changed || 'Blocks the app for everyone but admins'}</Text>
                </View>
                {saving ? (
                  <ActivityIndicator color={accent} />
                ) : (
                  <ToggleSquash
                    value={adminOn}
                    onValueChange={(v) => (v ? setConfirming(true) : save(false))}
                    accessibilityLabel="Maintenance mode"
                  />
                )}
              </View>
              <View style={{ marginTop: 12, flexDirection: 'row' }}>
                <Pill
                  tint={data.on ? p.tint.coral : p.tint.green}
                  label={data.on ? 'ON · users see the maintenance screen' : 'OFF · app is open to everyone'}
                  font={font}
                  small
                />
              </View>
            </View>

            {/* What users see */}
            <SectionLabel>What users see</SectionLabel>
            <Text style={[label, { marginTop: 4 }]}>Message</Text>
            <TextInput
              value={message}
              onChangeText={setMessage}
              placeholder={DEFAULT_MAINTENANCE_MESSAGE}
              placeholderTextColor={p.muted}
              maxLength={160}
              multiline
              textAlignVertical="top"
              accessibilityLabel="Message users see"
              style={[styles.input, { borderColor: p.line, backgroundColor: p.card, color: p.text }, ff(font.body, '500')]}
            />
            <Text style={[subText, { marginTop: 6, marginLeft: 4, fontSize: 11 }]}>Leave empty to use the line above.</Text>

            <Text style={label}>Back by (optional)</Text>
            <Segmented<BackBy>
              value={backBy}
              onChange={(id) =>
                id === 'custom'
                  ? setPicking({ value: customAt ?? new Date(Date.now() + 2 * 60 * 60_000), min: new Date() })
                  : setBackBy(id)
              }
              options={[
                { id: 'none', label: 'Not set' },
                { id: 'hour', label: 'In 1 hour' },
                { id: 'custom', label: customAt ? backByLabel(customAt.toISOString()) : 'Pick time' },
              ]}
            />
            <DateTimePickerSheet
              visible={!!picking}
              mode="datetime"
              title="Back by"
              confirmLabel="Set time"
              value={picking ? picking.value : undefined}
              minimumDate={picking ? picking.min : undefined}
              onClose={() => setPicking(false)}
              onConfirm={(d) => {
                setPicking(false);
                if (d.getTime() <= Date.now() + 60_000) return setError('Pick a time later than now.');
                setError(null);
                setCustomAt(d);
                setBackBy('custom');
              }}
            />

            <View style={styles.actions}>
              <TouchableOpacity onPress={() => setPreviewing({ until: untilIso() ?? null })} accessibilityRole="button" activeOpacity={0.7} style={styles.link}>
                <Feather name="eye" size={15} color={accent} />
                <Text style={[{ fontSize: 14, color: accent }, ff(font.bodyBold, '700')]}>Preview the screen</Text>
              </TouchableOpacity>
              {adminOn ? (
                <TouchableOpacity
                  onPress={() => save(true)}
                  disabled={saving}
                  accessibilityRole="button"
                  activeOpacity={0.8}
                  style={[styles.saveBtn, { backgroundColor: accent, opacity: saving ? 0.6 : 1 }]}
                >
                  <Text style={[{ fontSize: 14, color: isDark ? FOREST : '#FFFFFF' }, ff(font.bodyBold, '700')]}>Save changes</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Backup switch on the server */}
            <SectionLabel>Server switch</SectionLabel>
            <View style={[styles.card, styles.rowTop, { backgroundColor: p.card, borderColor: data.envOn ? p.dangerLine : p.line }]}>
              <IconTile tint={data.envOn ? p.tint.coral : p.tint.blue}>
                <Feather name="server" size={18} color={data.envOn ? p.tint.coral.fg : p.tint.blue.fg} />
              </IconTile>
              <View style={{ flex: 1 }}>
                <Text style={[{ fontSize: 14, color: p.text }, ff(font.bodyBold, '700')]}>
                  MAINTENANCE_MODE is {data.envOn ? 'on' : 'off'}
                </Text>
                <Text style={[subText, { marginTop: 2, lineHeight: 17 }]}>
                  {data.envOn
                    ? 'Set on Render, so maintenance stays on whatever this switch says. Remove it on Render to end it.'
                    : 'Set it to 1 on Render to force maintenance even if this page is broken. Render restarts, which takes a few minutes.'}
                </Text>
              </View>
            </View>

            <Text style={[subText, { textAlign: 'center', marginTop: 18, lineHeight: 17 }]}>
              Admins can always use the app. Every change goes to Audit logs.
            </Text>
          </>
        ) : null}
      </KeyboardAwareScrollView>

      {/* Turn on: confirm (M4) */}
      <KeyboardSheetModal visible={confirming} onClose={() => setConfirming(false)} closeLabel="Cancel">
        <View style={[styles.sheet, { backgroundColor: p.card, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={[styles.grabber, { backgroundColor: p.line }]} />
          <IconTile tint={p.tint.coral} size={48}>
            <Feather name="alert-triangle" size={22} color={p.tint.coral.fg} />
          </IconTile>
          <Text style={[{ fontSize: 22, color: p.text, marginTop: 14 }, ff(font.display, '800')]}>Turn on maintenance?</Text>
          <Text style={[{ fontSize: 14, lineHeight: 20, color: p.sub, marginTop: 8 }, ff(font.body, '500')]}>
            Everyone except admins will see the maintenance screen within a minute and can’t use the app until you turn it off.
          </Text>
          <Pressable
            onPress={() => setNotify((v) => !v)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: notify }}
            style={[styles.check, { backgroundColor: p.bg }]}
          >
            <View style={[styles.box, { borderColor: accent, backgroundColor: notify ? accent : 'transparent' }]}>
              {notify ? <Feather name="check" size={13} color={isDark ? FOREST : LIME} /> : null}
            </View>
            <Text style={[{ fontSize: 14, color: p.text }, ff(font.bodySemi, '600')]}>Also send a push notification</Text>
          </Pressable>
          <TouchableOpacity
            onPress={() => save(true, notify)}
            disabled={saving}
            accessibilityRole="button"
            activeOpacity={0.85}
            style={[styles.primary, { backgroundColor: p.danger, opacity: saving ? 0.6 : 1 }]}
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={[{ fontSize: 15, color: '#FFFFFF' }, ff(font.bodyBold, '700')]}>Turn on</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setConfirming(false)}
            accessibilityRole="button"
            activeOpacity={0.7}
            style={[styles.secondary, { borderColor: p.line }]}
          >
            <Text style={[{ fontSize: 15, color: p.text }, ff(font.bodySemi, '600')]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </KeyboardSheetModal>

      {/* What users will see */}
      <Modal
        visible={!!previewing}
        animationType="fade"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setPreviewing(false)}
      >
        <MaintenanceView message={message.trim()} until={previewing ? previewing.until : null} />
        <TouchableOpacity
          onPress={() => setPreviewing(false)}
          accessibilityRole="button"
          accessibilityLabel="Close preview"
          activeOpacity={0.8}
          style={[styles.closePreview, { top: insets.top + 8 }]}
        >
          <Feather name="x" size={14} color="#FFFFFF" />
          <Text style={[{ fontSize: 12.5, color: '#FFFFFF' }, ff(font.bodyBold, '700')]}>Preview · Close</Text>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  iconBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 16, marginBottom: 12 },
  card: { borderRadius: 24, borderWidth: 1, padding: 16 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { minHeight: 76, maxHeight: 140, borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 6 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  saveBtn: { height: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 16 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, padding: 14, borderRadius: 14, minHeight: 48 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  primary: { marginTop: 20, height: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  secondary: { marginTop: 10, height: 50, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  closePreview: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(11,31,23,0.82)',
  },
});

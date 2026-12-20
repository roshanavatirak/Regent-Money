// src/features/subscriptions/subscriptionUi.tsx
//
// Pieces the three subscription screens share: theme colours, the screen header, chips,
// the letter tile, and the reminder editor (on/off, days before, time).

import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Font from 'expo-font';
import { useTheme } from '../../store';
import { ToggleSquash } from '../../components/ToggleSquash';
import { MerchantLogo } from '../../components/MerchantLogo';
import { DateTimePickerSheet } from '../../components/DateTimePickerSheet';
import { serviceIconFor } from './subscriptionSuggestions';
import { DAY_PRESETS, TIME_PRESETS, timeLabel, type Reminder } from './subscriptionModel';

export const FOREST = '#0B3D2C';
export const LIME = '#B8F36B';

export function useSubTheme() {
  const { colors, isDark } = useTheme();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  return {
    isDark,
    ink: colors.text,
    muted: colors.textSecondary,
    pageBg: isDark ? colors.background : '#F3F6F4',
    surface: colors.card,
    line: isDark ? colors.border : '#E1E9E4',
    divider: isDark ? colors.border : '#EEF3F0',
    accent: isDark ? LIME : FOREST,
    onAccent: isDark ? FOREST : '#FFFFFF',
    chip: isDark ? 'rgba(255,255,255,0.08)' : '#FFFFFF',
    field: isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4',
    soon: isDark ? '#FFB38A' : '#B23F00',
    heading: { fontFamily: display, fontWeight: display ? undefined : ('800' as const) },
  };
}

export const Header: React.FC<{ title: string; onBack: () => void; backIcon?: 'arrow-left' | 'x'; right?: React.ReactNode; center?: boolean }> = ({
  title,
  onBack,
  backIcon = 'arrow-left',
  right,
  center,
}) => {
  const t = useSubTheme();
  return (
    <View style={s.header}>
      <Pressable onPress={onBack} style={[s.roundBtn, { backgroundColor: t.chip }]} accessibilityRole="button" accessibilityLabel={backIcon === 'x' ? 'Close' : 'Back'}>
        <Feather name={backIcon} size={20} color={t.ink} />
      </Pressable>
      <Text style={[s.headerTitle, center && { fontSize: 17, textAlign: 'center' }, { color: t.ink }, t.heading]} numberOfLines={1}>
        {title}
      </Text>
      {right ?? (center ? <View style={{ width: 44 }} /> : null)}
    </View>
  );
};

export const RoundButton: React.FC<{ icon: React.ComponentProps<typeof Feather>['name']; label: string; onPress: () => void; filled?: boolean }> = ({
  icon,
  label,
  onPress,
  filled,
}) => {
  const t = useSubTheme();
  return (
    <Pressable onPress={onPress} style={[s.roundBtn, { backgroundColor: filled ? FOREST : t.chip }]} accessibilityRole="button" accessibilityLabel={label}>
      <Feather name={icon} size={filled ? 20 : 18} color={filled ? LIME : t.ink} />
    </Pressable>
  );
};

export const Chip: React.FC<{ label: string; on: boolean; onPress: () => void }> = ({ label, on, onPress }) => {
  const t = useSubTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[s.chip, { borderColor: on ? t.accent : t.line, backgroundColor: on ? t.accent : t.chip }]}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
    >
      <Text style={[s.chipText, { color: on ? t.onAccent : t.ink }]}>{label}</Text>
    </Pressable>
  );
};

/** The service's logo when it is a known brand, else a tag-style icon for what it is (Wi-Fi, gym…). */
export const ServiceLogo: React.FC<{ name: string; size: number; variant?: 'solid' | 'soft'; dim?: boolean }> = ({ name, size, variant = 'soft', dim }) => {
  const { category, icon } = serviceIconFor(name);
  return <MerchantLogo names={[name]} category={category} icon={icon} variant={variant} size={size} style={dim ? { opacity: 0.45 } : undefined} />;
};

export const LetterTile: React.FC<{ name: string; dim?: boolean }> = ({ name, dim }) => <ServiceLogo name={name} size={40} dim={dim} />;

export const SectionTitle: React.FC<{ title: string; right?: string }> = ({ title, right }) => {
  const t = useSubTheme();
  return (
    <View style={s.sectionRow}>
      <Text style={[s.sectionTitle, { color: t.ink }]}>{title}</Text>
      {right ? <Text style={[s.sectionRight, { color: t.muted }]}>{right}</Text> : null}
    </View>
  );
};

/** On/off, how many days before (or a custom number), and at what time. */
export const ReminderEditor: React.FC<{ value: Reminder; onChange: (r: Reminder) => void; preview?: string }> = ({
  value,
  onChange,
  preview,
}) => {
  const t = useSubTheme();
  const [custom, setCustom] = useState(!DAY_PRESETS.includes(value.daysBefore));
  const [timeOpen, setTimeOpen] = useState(false);
  const otherTime = !TIME_PRESETS.includes(value.time);
  const set = (changes: Partial<Reminder>) => onChange({ ...value, ...changes });
  const [h, m] = value.time.split(':').map(Number);

  return (
    <View style={[s.card, { backgroundColor: t.surface, paddingTop: 6, paddingBottom: 16 }]}>
      <View style={s.toggleRow}>
        <Text style={[s.toggleText, { color: t.ink }]}>Remind me before it renews</Text>
        <ToggleSquash value={value.on} onValueChange={(on) => set({ on })} accessibilityLabel="Reminder" />
      </View>
      {value.on ? (
        <>
          <Text style={[s.label, { color: t.muted }]}>How many days before</Text>
          <View style={s.chips}>
            {DAY_PRESETS.map((n) => (
              <Chip
                key={n}
                label={n === 0 ? 'On the day' : `${n} day${n === 1 ? '' : 's'}`}
                on={!custom && value.daysBefore === n}
                onPress={() => {
                  setCustom(false);
                  set({ daysBefore: n });
                }}
              />
            ))}
            <Chip
              label="Custom"
              on={custom}
              onPress={() => {
                setCustom(true);
                if (value.daysBefore === 0) set({ daysBefore: 5 });
              }}
            />
          </View>
          {custom ? (
            <View style={[s.stepper, { backgroundColor: t.field }]}>
              <Pressable onPress={() => set({ daysBefore: Math.max(1, value.daysBefore - 1) })} style={[s.stepBtn, { backgroundColor: t.surface }]} accessibilityRole="button" accessibilityLabel="One day fewer">
                <Feather name="minus" size={18} color={t.accent} />
              </Pressable>
              <Text style={[s.stepText, { color: t.ink }]}>
                {value.daysBefore} day{value.daysBefore === 1 ? '' : 's'} before
              </Text>
              <Pressable onPress={() => set({ daysBefore: Math.min(30, value.daysBefore + 1) })} style={[s.stepBtn, { backgroundColor: t.surface }]} accessibilityRole="button" accessibilityLabel="One day more">
                <Feather name="plus" size={18} color={t.accent} />
              </Pressable>
            </View>
          ) : null}
          <Text style={[s.label, { color: t.muted, marginTop: 16 }]}>At what time</Text>
          <View style={s.chips}>
            {TIME_PRESETS.map((time) => (
              <Chip key={time} label={timeLabel(time)} on={value.time === time} onPress={() => set({ time })} />
            ))}
            <Chip label={otherTime ? timeLabel(value.time) : 'Other time'} on={otherTime} onPress={() => setTimeOpen(true)} />
          </View>
          {preview ? (
            <View style={[s.preview, { backgroundColor: t.isDark ? 'rgba(184,243,107,0.10)' : '#EEF8DF' }]}>
              <Feather name="bell" size={15} color={t.accent} />
              <Text style={[s.previewText, { color: t.accent }]}>{preview}</Text>
            </View>
          ) : null}
        </>
      ) : null}
      <DateTimePickerSheet
        visible={timeOpen}
        mode="time"
        title="Reminder time"
        confirmLabel="Done"
        value={new Date(2000, 0, 1, h || 9, m || 0)}
        onClose={() => setTimeOpen(false)}
        onConfirm={(d) => {
          set({ time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
          setTimeOpen(false);
        }}
      />
    </View>
  );
};

/** A bottom sheet in the same shape as the account picker: grabber, title, content. */
export const Sheet: React.FC<{ visible: boolean; title: string; onClose: () => void; children: React.ReactNode }> = ({
  visible,
  title,
  onClose,
  children,
}) => {
  const t = useSubTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { backgroundColor: t.surface, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={[s.grabber, { backgroundColor: t.isDark ? 'rgba(255,255,255,0.18)' : '#D5DED9' }]} />
          <Text style={[s.sheetTitle, { color: t.ink }, t.heading]}>{title}</Text>
          {children}
        </View>
      </View>
    </Modal>
  );
};

/** A radio row in a Sheet. */
export const SheetOption: React.FC<{ label: string; on: boolean; onPress: () => void; last?: boolean }> = ({ label, on, onPress, last }) => {
  const t = useSubTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[s.sheetRow, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.line }]}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
    >
      <Text style={[s.sheetRowText, { color: t.ink }]}>{label}</Text>
      <View style={[s.radio, { borderColor: on ? t.accent : t.line }]}>{on ? <View style={[s.radioDot, { backgroundColor: t.accent }]} /> : null}</View>
    </Pressable>
  );
};

export const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center' },
  sheetTitle: { fontSize: 22, letterSpacing: -0.4, marginTop: 18, marginBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  sheetRowText: { flex: 1, fontSize: 15, fontWeight: '600' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8 },
  roundBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, fontSize: 20, letterSpacing: -0.3 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontSize: 13.5, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 22, marginBottom: 10, marginHorizontal: 4 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  sectionRight: { fontSize: 12.5 },
  card: { borderRadius: 22, paddingHorizontal: 16 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  toggleText: { flex: 1, fontSize: 15, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600', marginTop: 6, marginBottom: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, height: 52, borderRadius: 16, paddingHorizontal: 6 },
  stepBtn: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stepText: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '700' },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  previewText: { flex: 1, fontSize: 13.5, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72 },
  rowTitle: { fontSize: 15, fontWeight: '700' },
  rowSub: { fontSize: 12.5, marginTop: 2 },
  amount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  hero: { marginTop: 8, borderRadius: 28, padding: 22, overflow: 'hidden', backgroundColor: FOREST },
  heroRing: { position: 'absolute', right: -70, top: -70, width: 220, height: 220, borderRadius: 110, borderWidth: 28, borderColor: 'rgba(184,243,107,0.08)' },
  heroLabel: { color: '#B5CEC1', fontSize: 14, fontWeight: '600' },
  heroAmount: { color: '#FFFFFF', fontSize: 46, letterSpacing: -1.8, marginTop: 2, fontVariant: ['tabular-nums'] },
  heroSub: { color: '#B5CEC1', fontSize: 13.5, marginTop: 2 },
  bigButton: { height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  bigButtonText: { fontSize: 15, fontWeight: '700' },
  smallButton: { height: 36, paddingHorizontal: 16, borderRadius: 999, justifyContent: 'center' },
  smallButtonText: { fontSize: 13, fontWeight: '700' },
});

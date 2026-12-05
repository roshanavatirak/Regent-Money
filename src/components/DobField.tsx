// src/components/DobField.tsx
//
// Date of birth for sign-up (email and Google) and the Terms screen. Opens the app's own
// calendar (DateTimePickerSheet), starting on the year list. The latest date allowed is today
// minus 18 years, worked out each time the calendar opens, so it moves forward every day.
// The server checks the age again (DPDP Act s.9: no accounts for children).

import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { startOfDay, subYears } from 'date-fns';
import { DateTimePickerSheet } from './DateTimePickerSheet';
import { calculateAge, formatToDDMMYYYY, parseDDMMYYYY } from './DobDatePickerModal';
import { useTheme } from '../store';

export const MIN_SIGNUP_AGE = 18;

/** Latest date of birth allowed today (18 years ago). */
export function latestAdultDob(now = new Date()): Date {
  return subYears(startOfDay(now), MIN_SIGNUP_AGE);
}

/** True when a DD/MM/YYYY date of birth is 18 or more years ago. */
export function isAdultDob(dob: string | null | undefined): boolean {
  return calculateAge(dob || null).isAdult;
}

interface DobFieldProps {
  /** DD/MM/YYYY, or '' when none picked yet */
  value: string;
  onChange: (dob: string) => void;
  /** Sign-up screens are always light; the Terms screen follows the app theme. */
  light?: boolean;
  /** The short "18 or older" line under the field. */
  showHelp?: boolean;
}

export function DobField({ value, onChange, light = false, showHelp = true }: DobFieldProps) {
  const { colors, isDark: themeDark } = useTheme();
  const isDark = !light && themeDark;
  const [open, setOpen] = useState(false);
  const [limits, setLimits] = useState(() => ({ max: latestAdultDob(), min: subYears(startOfDay(new Date()), 100) }));

  const P = isDark
    ? { box: colors.card, border: 'rgba(255,255,255,0.25)', label: colors.textSecondary, labelBg: colors.background, ink: colors.text, muted: colors.textSecondary, accent: '#B8F36B', pillBg: 'rgba(184,243,107,0.14)', pillInk: '#B8F36B' }
    : { box: '#FFFFFF', border: '#B5CEC1', label: '#5E7A6C', labelBg: '#F3F6F4', ink: '#0B1F17', muted: '#5E7A6C', accent: '#0B3D2C', pillBg: '#E3F2E8', pillInk: '#0B3D2C' };

  const picked = parseDDMMYYYY(value);
  const { age } = calculateAge(value || null);
  const shown = picked ? value.split('/').join(' / ') : '';

  const openPicker = () => {
    // Fresh limits each time: the 18-year line moves forward every day
    const now = new Date();
    setLimits({ max: latestAdultDob(now), min: subYears(startOfDay(now), 100) });
    setOpen(true);
  };

  return (
    <View>
      <Pressable
        onPress={openPicker}
        style={[s.box, { backgroundColor: P.box, borderColor: open ? P.accent : P.border }, open && s.boxOpen]}
        accessibilityRole="button"
        accessibilityLabel={picked ? `Date of birth, ${value}. Change` : 'Date of birth. Opens the calendar'}
      >
        <Text style={[s.label, { color: open ? P.accent : P.label, backgroundColor: P.labelBg }]}>Date of birth</Text>
        <Text style={[s.value, { color: picked ? P.ink : P.muted }]}>{picked ? shown : 'DD / MM / YYYY'}</Text>
        <Feather name="calendar" size={20} color={P.accent} />
      </Pressable>

      {picked && age !== null ? (
        <View style={[s.pill, { backgroundColor: P.pillBg }]}>
          <Feather name="check" size={14} color={P.pillInk} />
          <Text style={[s.pillText, { color: P.pillInk }]}>{age} years old</Text>
        </View>
      ) : null}

      {showHelp ? (
        <View style={s.help}>
          <Feather name="shield" size={14} color={P.muted} />
          <Text style={[s.helpText, { color: P.muted }]}>
            You must be 18 or older to use Regent. We use this only to check your age.
          </Text>
        </View>
      ) : null}

      <DateTimePickerSheet
        visible={open}
        mode="date"
        title="Your date of birth"
        initialView={picked ? 'calendar' : 'year'}
        value={picked ?? undefined}
        maximumDate={limits.max}
        minimumDate={limits.min}
        onClose={() => setOpen(false)}
        onConfirm={(d) => {
          setOpen(false);
          onChange(formatToDDMMYYYY(d));
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  box: {
    marginTop: 10,
    height: 60,
    borderRadius: 16,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  boxOpen: { borderWidth: 2, paddingHorizontal: 15.5 },
  label: { position: 'absolute', top: -10, left: 12, paddingHorizontal: 6, fontSize: 12.5, fontWeight: '600' },
  value: { flex: 1, fontSize: 17 },
  pill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  pillText: { fontSize: 13, fontWeight: '600' },
  help: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 12, marginHorizontal: 2 },
  helpText: { flex: 1, fontSize: 13, lineHeight: 18 },
});

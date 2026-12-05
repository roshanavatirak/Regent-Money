// src/components/LegalLanguagePicker.tsx
//
// "English | हिंदी" switch for the legal screens. Writes the shared choice, so the Terms,
// Privacy policy and sign-up consent all follow it.

import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LEGAL_LANGUAGES } from '../constants/legalLanguages';
import { useLegalLanguageStore } from '../store/legalLanguageStore';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

export const LegalLanguagePicker: React.FC<{ isDark?: boolean }> = ({ isDark = false }) => {
  const language = useLegalLanguageStore((s) => s.language);
  const setLanguage = useLegalLanguageStore((s) => s.setLanguage);
  const track = isDark ? 'rgba(255,255,255,0.08)' : '#E9EFEB';
  const onBg = isDark ? LIME : FOREST;
  const onFg = isDark ? FOREST : LIME;
  const offFg = isDark ? '#C9D9D0' : '#3A4A42';

  return (
    <View style={s.wrap} accessibilityRole="radiogroup" accessibilityLabel="Language">
      <Feather name="globe" size={14} color={offFg} />
      <View style={[s.track, { backgroundColor: track }]}>
        {LEGAL_LANGUAGES.map((l) => {
          const on = l.code === language;
          return (
            <Pressable
              key={l.code}
              onPress={() => setLanguage(l.code)}
              style={[s.opt, on && { backgroundColor: onBg }]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={l.english}
              hitSlop={4}
            >
              <Text style={[s.optText, { color: on ? onFg : offFg }]}>{l.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { flexDirection: 'row', borderRadius: 16, padding: 3 },
  opt: { paddingHorizontal: 12, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  optText: { fontSize: 13, fontWeight: '700' },
});

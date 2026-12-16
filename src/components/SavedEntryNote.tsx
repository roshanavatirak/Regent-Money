// src/components/SavedEntryNote.tsx
//
// On the scan review pages: the entry a row seems to repeat, so the user can compare the two.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { format } from 'date-fns';
import { niceName } from '../constants/bankBrand';
import type { SavedEntry } from '../utils/duplicateMatch';

export const SavedEntryNote: React.FC<{ entry: SavedEntry; account: string; isDark: boolean }> = ({ entry, account, isDark }) => {
  const ink = isDark ? '#FFD27A' : '#8A5A00';
  const details = [
    niceName(entry.name || '') || 'No name',
    `₹${entry.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
    entry.timestamp > 0 ? format(new Date(entry.timestamp), 'd MMM, HH:mm') : '',
    account,
  ].filter(Boolean);
  return (
    <View style={[s.box, { backgroundColor: isDark ? 'rgba(245,159,0,0.14)' : '#FFF4E0' }]}>
      <Text style={[s.label, { color: ink }]}>Already saved</Text>
      <Text style={[s.text, { color: ink }]}>{details.join(' · ')}</Text>
    </View>
  );
};

const s = StyleSheet.create({
  box: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 },
  label: { fontSize: 12, fontWeight: '700' },
  text: { fontSize: 13, lineHeight: 18, marginTop: 2 },
});

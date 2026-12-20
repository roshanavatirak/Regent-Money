// src/components/MergePeopleView.tsx
//
// "Same person?" The user ticks every name that is one person, adds any other name (Karan and
// Arjun look nothing alike, only they know), picks the name to show or types one, and merges.
// Shown inside PersonPickerSheet in place of its list, or on its own (MergePeopleSheet) from a
// person's page. MergeSuggestionCard opens it; MergedBar offers Undo.

import React, { useMemo, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, TextInput, StyleSheet, Platform } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../store';
import { usePeerStore } from '../store/peerStore';
import { normalizeName, searchContacts, contactKeyLabel } from '../services/counterpartyResolver';
import { contactPaymentCounts, mergePeople } from '../services/counterpartyService';
import type { Contact } from '../types/peer';
import { Avatar, niceName } from './PersonPickerSheet';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

/** "6 payments · gauri@okaxis" / "Borrow & Lend" / "". */
export function personDetail(c: Contact, counts: ReadonlyMap<string, number>, withLoans: ReadonlySet<string>): string {
  const n = counts.get(c.id) ?? 0;
  const parts: string[] = [];
  if (n > 0) parts.push(`${n} payment${n === 1 ? '' : 's'}`);
  const key = contactKeyLabel(c);
  if (key) parts.push(key);
  if (parts.length === 0 && withLoans.has(c.id)) parts.push('Borrow & Lend');
  return parts.join(' · ');
}

interface Props {
  /** Ticked to start with: the same person by spelling, capitals or a shared UPI ID. */
  sure: Contact[];
  /** Shown unticked: the same first name and nothing more. */
  maybe: Contact[];
  counts: ReadonlyMap<string, number>;
  onClose: () => void;
  /** targetId keeps the others; called with the ticked ids and the name to show. */
  onMerge: (targetId: string, ids: string[], displayName: string) => void;
}

export const MergePeopleView: React.FC<Props> = ({ sure, maybe, counts, onClose, onMerge }) => {
  const { colors, isDark } = useTheme();
  const contacts = usePeerStore((s) => s.contacts);
  const entries = usePeerStore((s) => s.entries);
  const withLoans = useMemo(() => new Set(entries.filter((e) => !e.deletedAt).map((e) => e.contactId)), [entries]);

  const [listed, setListed] = useState<Contact[]>(() => [...sure, ...maybe]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(sure.map((c) => c.id)));
  const [showAs, setShowAs] = useState<string>(() => niceName(sure[0]?.displayName));
  const [custom, setCustom] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');

  const ink = colors.text;
  const muted = colors.textSecondary;
  const line = isDark ? colors.border : '#E1E9E4';
  const accent = isDark ? LIME : FOREST;
  const onAccent = isDark ? FOREST : '#FFFFFF';
  const fieldBg = isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4';
  const maybeIds = useMemo(() => new Set(maybe.map((c) => c.id)), [maybe]);

  const chosen = listed.filter((c) => ticked.has(c.id));
  // One chip per name, whatever its capitals ("GAURI…" and "Gauri…" are one choice)
  const names = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of chosen) {
      const label = niceName(c.displayName);
      const key = normalizeName(label) || label.toLowerCase();
      if (!label || seen.has(key)) continue;
      seen.add(key);
      out.push(label);
    }
    return out;
  }, [chosen]);
  const shownName = custom !== null ? custom.trim() : names.includes(showAs) ? showAs : names[0] ?? '';
  const ready = chosen.length >= 2 && !!shownName;

  const results = useMemo(() => {
    if (!searching) return [];
    const ids = new Set(listed.map((c) => c.id));
    const pool = contacts.filter((c) => !ids.has(c.id));
    return query.trim() ? searchContacts(pool, query).slice(0, 8) : [];
  }, [searching, query, contacts, listed]);

  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const add = (c: Contact) => {
    setListed((prev) => [...prev, c]);
    setTicked((prev) => new Set(prev).add(c.id));
    setSearching(false);
    setQuery('');
  };

  const merge = () => {
    if (!ready) return;
    // Keep the one with the most payments; the rest join it
    const target = [...chosen].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))[0];
    onMerge(target.id, chosen.map((c) => c.id), shownName);
  };

  const chip = (label: string, on: boolean, onPress: () => void, dashed = false, icon?: React.ReactNode) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={[
        s.chip,
        { borderColor: on ? accent : line, backgroundColor: on ? accent : 'transparent' },
        dashed && !on && { borderStyle: 'dashed' },
      ]}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
    >
      {icon}
      <Text style={[s.chipText, { color: on ? onAccent : ink }]}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <View style={s.header}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          <Text style={[s.title, { color: ink }]}>Same person?</Text>
          <Text style={[s.sub, { color: muted }]}>Tick every name that is this one person</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back">
          <Feather name="x" size={20} color={muted} />
        </Pressable>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 520 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        {listed.map((c) => {
          const on = ticked.has(c.id);
          const detail = [personDetail(c, counts, withLoans), maybeIds.has(c.id) ? 'could be someone else' : '']
            .filter(Boolean)
            .join(' · ');
          return (
            <Pressable
              key={c.id}
              onPress={() => toggle(c.id)}
              style={({ pressed }) => [s.row, { borderBottomColor: line }, pressed && { opacity: 0.7 }]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={c.displayName}
            >
              <Avatar name={c.displayName} kind={c.kind} />
              <View style={s.rowBody}>
                <Text style={[s.rowTitle, { color: ink }]} numberOfLines={1}>
                  {c.displayName}
                </Text>
                {detail ? (
                  <Text style={[s.detail, { color: muted }]} numberOfLines={1}>
                    {detail}
                  </Text>
                ) : null}
              </View>
              <View style={[s.box, { borderColor: on ? accent : line, backgroundColor: on ? accent : 'transparent' }]}>
                {on ? <Feather name="check" size={15} color={onAccent} /> : null}
              </View>
            </Pressable>
          );
        })}

        {searching ? (
          <View style={{ paddingTop: 12 }}>
            <View style={[s.search, { backgroundColor: fieldBg }]}>
              <Feather name="search" size={16} color={muted} />
              <TextInput
                value={query}
                onChangeText={(t) => setQuery(t.slice(0, 60))}
                placeholder="Search a name or UPI ID"
                placeholderTextColor={muted}
                autoFocus
                autoCorrect={false}
                style={[s.input, { color: ink }]}
                accessibilityLabel="Search people"
              />
              <Pressable onPress={() => { setSearching(false); setQuery(''); }} hitSlop={10} accessibilityLabel="Close search">
                <Feather name="x" size={16} color={muted} />
              </Pressable>
            </View>
            {results.map((c) => {
              const detail = personDetail(c, counts, withLoans);
              return (
                <Pressable
                  key={c.id}
                  onPress={() => add(c)}
                  style={({ pressed }) => [s.row, { borderBottomColor: line }, pressed && { opacity: 0.7 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${c.displayName}`}
                >
                  <Avatar name={c.displayName} kind={c.kind} />
                  <View style={s.rowBody}>
                    <Text style={[s.rowTitle, { color: ink }]} numberOfLines={1}>
                      {c.displayName}
                    </Text>
                    {detail ? (
                      <Text style={[s.detail, { color: muted }]} numberOfLines={1}>
                        {detail}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[s.addText, { color: accent }]}>Add</Text>
                </Pressable>
              );
            })}
            {query.trim() && results.length === 0 ? (
              <Text style={[s.empty, { color: muted }]}>No one called “{query.trim()}”.</Text>
            ) : null}
          </View>
        ) : (
          <Pressable
            onPress={() => setSearching(true)}
            style={({ pressed }) => [s.row, { borderBottomWidth: 0 }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
          >
            <View style={[s.iconTile, { backgroundColor: fieldBg }]}>
              <Feather name="plus" size={18} color={accent} />
            </View>
            <Text style={[s.rowTitle, { color: accent, fontWeight: '700' }]}>Add another name</Text>
          </Pressable>
        )}

        {names.length > 0 ? (
          <View style={{ paddingTop: 14 }}>
            <Text style={[s.label, { color: muted }]}>Show as</Text>
            <View style={s.chips}>
              {names.map((n) => chip(n, custom === null && n === shownName, () => { setCustom(null); setShowAs(n); }))}
              {chip('Type a name', custom !== null, () => setCustom((v) => v ?? ''), true,
                <Feather name="edit-2" size={13} color={custom !== null ? onAccent : ink} />)}
            </View>
            {custom !== null ? (
              <TextInput
                value={custom}
                onChangeText={(t) => setCustom(t.slice(0, 60))}
                placeholder="Name to show"
                placeholderTextColor={muted}
                autoFocus
                autoCapitalize="words"
                style={[s.customInput, { color: ink, borderColor: accent }]}
                accessibilityLabel="Name to show"
              />
            ) : null}
          </View>
        ) : null}

        <View style={s.note}>
          <Feather name="info" size={15} color={muted} style={{ marginTop: 1 }} />
          <Text style={[s.noteText, { color: muted }]}>
            Their payments, UPI IDs and Borrow & Lend move to one person. You can undo it.
          </Text>
        </View>

        <Pressable
          onPress={merge}
          disabled={!ready}
          style={({ pressed }) => [s.button, { backgroundColor: ready ? accent : line }, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready }}
        >
          <Text style={[s.buttonText, { color: ready ? onAccent : muted }]}>
            {chosen.length < 2 ? 'Tick at least 2 names' : !shownName ? 'Type a name first' : `Merge ${chosen.length} into one`}
          </Text>
        </Pressable>
      </ScrollView>
    </>
  );
};

/** "3 names look like one person · Merge". */
export const MergeSuggestionCard: React.FC<{ people: Contact[]; onPress: () => void; style?: any }> = ({ people, onPress, style }) => {
  const { colors, isDark } = useTheme();
  return (
    <View
      style={[
        s.card,
        { backgroundColor: isDark ? 'rgba(184,243,107,0.10)' : '#EEF8DF', borderColor: isDark ? 'rgba(184,243,107,0.25)' : '#D5EDB0' },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row' }}>
        {people.slice(0, 3).map((c, i) => (
          <View key={c.id} style={i > 0 ? { marginLeft: -10 } : undefined}>
            <Avatar name={c.displayName} kind={c.kind} size={28} />
          </View>
        ))}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.cardTitle, { color: colors.text }]}>{people.length} names look like one person</Text>
        <Text style={[s.cardSub, { color: colors.textSecondary }]}>Merge them so payments stay together</Text>
      </View>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [s.cardBtn, { backgroundColor: isDark ? LIME : FOREST }, pressed && { opacity: 0.85 }]}
        accessibilityRole="button"
        accessibilityLabel="Merge look-alike names"
      >
        <Text style={[s.cardBtnText, { color: isDark ? FOREST : '#FFFFFF' }]}>Merge</Text>
      </Pressable>
    </View>
  );
};

/** "2 names are now one person · Undo". */
export const MergedBar: React.FC<{ count: number; onUndo: () => void; style?: any }> = ({ count, onUndo, style }) => (
  <View style={[s.undoBar, style]}>
    <Feather name="check" size={18} color={LIME} />
    <Text style={s.undoText}>{count} names are now one person</Text>
    <Pressable onPress={onUndo} hitSlop={8} style={s.undoBtn} accessibilityRole="button" accessibilityLabel="Undo merge">
      <Text style={s.undoBtnText}>Undo</Text>
    </Pressable>
  </View>
);

/** The "Same person?" sheet on its own, for a person's page. Merges, then reports who stayed. */
export const MergePeopleSheet: React.FC<{
  visible: boolean;
  sure: Contact[];
  maybe: Contact[];
  onClose: () => void;
  onMerged: (targetId: string, count: number, undo: () => void) => void;
}> = ({ visible, sure, maybe, onClose, onMerged }) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const contacts = usePeerStore((st) => st.contacts);
  const counts = useMemo(() => (visible ? contactPaymentCounts() : new Map<string, number>()), [visible, contacts]);
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
          {visible ? (
            <MergePeopleView
              sure={sure}
              maybe={maybe}
              counts={counts}
              onClose={onClose}
              onMerge={(targetId, ids, name) => {
                try {
                  onMerged(targetId, ids.length, mergePeople(targetId, ids, name));
                } catch {
                  // The person went away meanwhile
                }
                onClose();
              }}
            />
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 10 },
  title: { fontSize: 17, fontWeight: '700' },
  sub: { fontSize: 12.5, marginTop: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  detail: { fontSize: 12.5, marginTop: 2 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  iconTile: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, borderRadius: 14, paddingHorizontal: 12 },
  input: { flex: 1, fontSize: 15, fontWeight: '600', paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  addText: { fontSize: 14, fontWeight: '700' },
  empty: { fontSize: 14, paddingVertical: 14, textAlign: 'center' },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 8, marginLeft: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 13.5, fontWeight: '700' },
  customInput: { marginTop: 10, height: 46, borderRadius: 14, borderWidth: 1.5, paddingHorizontal: 12, fontSize: 15, fontWeight: '600' },
  note: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginTop: 16 },
  noteText: { flex: 1, fontSize: 12.5, lineHeight: 17 },
  button: { height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  buttonText: { fontSize: 15, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 14 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, borderWidth: 1, paddingVertical: 12, paddingLeft: 14, paddingRight: 12 },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  cardSub: { fontSize: 12, marginTop: 2 },
  cardBtn: { height: 36, paddingHorizontal: 16, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  cardBtnText: { fontSize: 13, fontWeight: '700' },
  undoBar: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, minHeight: 52, paddingLeft: 16, paddingRight: 8, backgroundColor: FOREST },
  undoText: { flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  undoBtn: { height: 44, paddingHorizontal: 12, justifyContent: 'center' },
  undoBtnText: { color: LIME, fontSize: 14, fontWeight: '700' },
});

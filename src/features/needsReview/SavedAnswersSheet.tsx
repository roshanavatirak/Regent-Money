// "Saved answers": what the user told us to do with every SMS of a template (money in / out,
// or not). Each can be forgotten, so a box ticked by mistake can be undone.

import React, { useCallback, useEffect, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, ActivityIndicator, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { format } from 'date-fns';
import { useTheme } from '../../store';
import { apiFetch } from '../../services/apiClient';
import { fetchSavedAnswers, type SavedAnswer } from './savedAnswers';
import { niceName } from '../../constants/bankBrand';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const ANSWER_WORDS: Record<SavedAnswer['answer'], { text: string; icon: 'slash' | 'arrow-down-left' | 'arrow-up-right' }> = {
  money_in: { text: 'Money in, without asking', icon: 'arrow-down-left' },
  not_money_in: { text: 'Not money in', icon: 'slash' },
  money_out: { text: 'Money out, without asking', icon: 'arrow-up-right' },
  not_money_out: { text: 'Not money out', icon: 'slash' },
};


export const SavedAnswersSheet: React.FC<{ visible: boolean; onClose: () => void; onChanged?: (count: number) => void }> = ({
  visible,
  onClose,
  onChanged,
}) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };

  const [items, setItems] = useState<SavedAnswer[] | null>(null);
  const [errorText, setErrorText] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErrorText('');
    try {
      const list = await fetchSavedAnswers();
      setItems(list);
      onChanged?.(list.length);
    } catch (e: any) {
      setErrorText(e?.message || 'Could not load your saved answers.');
      setItems((cur) => cur ?? []);
    }
  }, [onChanged]);

  useEffect(() => {
    if (visible) {
      setItems(null);
      load();
    }
  }, [visible]);

  const forget = async (key: string) => {
    setRemoving(key);
    setErrorText('');
    try {
      const res = await apiFetch(`/sync/sms-template-rule/${encodeURIComponent(key)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      const next = (items || []).filter((i) => i.templateKey !== key);
      setItems(next);
      onChanged?.(next.length);
    } catch {
      setErrorText('Could not remove it. Try again.');
    } finally {
      setRemoving(null);
    }
  };

  if (!visible) return null;

  const ink = colors.text;
  const muted = colors.textSecondary;
  const pageBg = isDark ? colors.background : '#F3F6F4';
  const surface = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const red = isDark ? '#FFA8A8' : '#C92A2A';

  return (
    <Modal visible animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={[s.container, { backgroundColor: pageBg, maxHeight: windowHeight * 0.85, paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
          <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#C9D4CE' }]} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8 }}>
            <View style={s.head}>
              <View style={{ flex: 1 }}>
                <Text style={[s.title, { color: ink }, heading]}>Saved answers</Text>
                <Text style={[s.sub, { color: muted }]}>
                  Bank messages like these are handled the way you said. Remove one to be asked again.
                </Text>
              </View>
              <Pressable onPress={onClose} style={[s.close, { backgroundColor: surface }]} accessibilityLabel="Close">
                <Feather name="x" size={18} color={ink} />
              </Pressable>
            </View>

            {errorText ? (
              <View style={s.errorRow}>
                <Feather name="alert-circle" size={14} color={red} />
                <Text style={[s.errorText, { color: red }]}>{errorText}</Text>
              </View>
            ) : null}

            {items === null ? (
              <ActivityIndicator style={{ marginTop: 32 }} color={isDark ? LIME : FOREST} />
            ) : items.length === 0 ? (
              <View style={[s.empty, { backgroundColor: surface, borderColor: line }]}>
                <Feather name="message-square" size={20} color={muted} />
                <Text style={[s.emptyText, { color: muted }]}>
                  No saved answers. When you check a payment and tick “Treat messages like this the same way”, it shows up here.
                </Text>
              </View>
            ) : (
              <View style={[s.list, { backgroundColor: surface, borderColor: line }]}>
                {items.map((it, idx) => {
                  const out = it.answer === 'not_money_in' || it.answer === 'not_money_out';
                  const words = ANSWER_WORDS[it.answer] ?? ANSWER_WORDS.not_money_in;
                  return (
                    <Animated.View
                      key={it.templateKey}
                      exiting={FadeOut.duration(150)}
                      layout={LinearTransition.duration(200)}
                      style={[s.row, idx < items.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}
                    >
                      <View style={[s.icon, { backgroundColor: out ? (isDark ? 'rgba(245,159,0,0.18)' : '#FFF1D6') : isDark ? 'rgba(184,243,107,0.14)' : '#E3F2E8' }]}>
                        <Feather name={words.icon} size={16} color={out ? (isDark ? '#FFD27A' : '#8A5A00') : isDark ? LIME : '#0B6B3A'} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[s.name, { color: ink }]} numberOfLines={1}>
                          {niceName(it.label || '') || 'A bank message'}
                        </Text>
                        <Text style={[s.meta, { color: muted }]} numberOfLines={1}>
                          {words.text} · {format(new Date(it.updatedAt), 'd MMM yyyy')}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => forget(it.templateKey)}
                        disabled={removing === it.templateKey}
                        hitSlop={8}
                        style={({ pressed }) => [s.remove, { borderColor: isDark ? colors.border : '#DCE5E0' }, pressed && { opacity: 0.7 }]}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove saved answer for ${it.label || 'this bank message'}`}
                      >
                        {removing === it.templateKey ? (
                          <ActivityIndicator size="small" color={ink} />
                        ) : (
                          <Text style={[s.removeText, { color: ink }]}>Remove</Text>
                        )}
                      </Pressable>
                    </Animated.View>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  container: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 10, overflow: 'hidden', width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 4, marginBottom: 16 },
  title: { fontSize: 24, letterSpacing: -0.5 },
  sub: { fontSize: 14, marginTop: 2, lineHeight: 19 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10, paddingHorizontal: 4 },
  errorText: { flex: 1, fontSize: 13, fontWeight: '600' },
  empty: { borderWidth: 1, borderRadius: 22, padding: 18, alignItems: 'center', gap: 8 },
  emptyText: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  list: { borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  icon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 15, fontWeight: '600' },
  meta: { fontSize: 12, marginTop: 2 },
  remove: { height: 34, minWidth: 80, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  removeText: { fontSize: 13, fontWeight: '700' },
});

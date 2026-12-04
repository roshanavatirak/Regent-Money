// Admin: the welcome tour new users see on Home. Each step points at a spot in the app, says one
// line, and has rules for who sees it. Publishing makes it live with no app update.

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiFetch } from '../../services/apiClient';
import { AdminHeader, ff, useAdminTheme, FOREST, LIME } from './adminTheme';
import { RULES, RULE_LABELS, TARGETS, TARGET_LABELS, type TourRule, type TourStep, type TourTargetId } from '../tour/tourSchema';

interface AdminTourState {
  version: number;
  steps: TourStep[];
  updatedAt: string | null;
}

const LIMITS = { maxSteps: 12, title: 40, body: 160 };
const freshId = () => `step-${Date.now().toString(36)}`;

export const AdminTourScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { p, font, isDark } = useAdminTheme();
  const [state, setState] = useState<AdminTourState | null>(null);
  const [steps, setSteps] = useState<TourStep[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setProblems([]);
    try {
      const res = await apiFetch('/admin/onboarding-tour');
      const json = await res.json();
      if (!res.ok) throw new Error(typeof json?.message === 'string' ? json.message : `Couldn't load (${res.status})`);
      setState(json);
      setSteps(json.steps || []);
    } catch (e: any) {
      setProblems([e?.message || "Couldn't load the tour."]);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const dirty = !!state && JSON.stringify(state.steps) !== JSON.stringify(steps);
  const update = (id: string, patch: Partial<TourStep>) => setSteps((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const move = (i: number, by: number) =>
    setSteps((list) => {
      const j = i + by;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const toggleRule = (s: TourStep, r: TourRule) =>
    update(s.id, { rules: s.rules.includes(r) ? s.rules.filter((x) => x !== r) : [...s.rules, r] });
  const addStep = () => {
    const step: TourStep = { id: freshId(), target: 'home.quick', title: '', body: '', rules: [], enabled: true };
    setSteps((list) => [...list, step]);
    setOpen(step.id);
  };

  const publish = async () => {
    if (!state) return;
    setSaving(true);
    setProblems([]);
    setNotice('');
    try {
      const res = await apiFetch('/admin/onboarding-tour', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ steps, baseVersion: state.version }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const list: string[] = Array.isArray(json?.message) ? json.message : [json?.message || `Couldn't publish (${res.status})`];
        setProblems(list);
        return;
      }
      setState(json);
      setSteps(json.steps);
      setNotice(`Published as version ${json.version}. New users see it on their next visit to Home.`);
    } catch (e: any) {
      setProblems([e?.message || "Couldn't publish. Try again."]);
    } finally {
      setSaving(false);
    }
  };

  const chip = (on: boolean) => [s.chip, { borderColor: on ? (isDark ? LIME : FOREST) : p.line, backgroundColor: on ? (isDark ? LIME : FOREST) : 'transparent' }];
  const chipText = (on: boolean) => [s.chipText, ff(font.bodySemi, '600'), { color: on ? (isDark ? FOREST : LIME) : p.sub }];

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <AdminHeader
        eyebrow="Onboarding"
        title="Welcome tour"
        subtitle={state ? `Live: version ${state.version || 'default'} · ${steps.filter((x) => x.enabled).length} steps on` : undefined}
        leading={
          <Pressable onPress={() => navigation.goBack()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back" style={{ marginRight: 8 }}>
            <Feather name="chevron-left" size={24} color={p.text} />
          </Pressable>
        }
        onRefresh={load}
        refreshing={loading}
      />
      {loading && !state ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={p.link} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 120, gap: 10 }} keyboardShouldPersistTaps="handled">
          <Text style={[s.help, ff(font.body, '500'), { color: p.sub }]}>
            Steps show in this order on a new user's first Home. A step shows only when all its rules hold. Words in braces fill in:
            {' {netWorth} {bankCount} {spent} {firstName}'}.
          </Text>

          {steps.map((step, i) => {
            const expanded = open === step.id;
            return (
              <View key={step.id} style={[s.card, { backgroundColor: p.card, borderColor: p.line, opacity: step.enabled ? 1 : 0.6 }]}>
                <View style={s.row}>
                  <View style={{ gap: 2 }}>
                    <Pressable onPress={() => move(i, -1)} disabled={i === 0} hitSlop={6} accessibilityLabel="Move up">
                      <Feather name="chevron-up" size={18} color={i === 0 ? p.line : p.sub} />
                    </Pressable>
                    <Pressable onPress={() => move(i, 1)} disabled={i === steps.length - 1} hitSlop={6} accessibilityLabel="Move down">
                      <Feather name="chevron-down" size={18} color={i === steps.length - 1 ? p.line : p.sub} />
                    </Pressable>
                  </View>
                  <Pressable style={{ flex: 1 }} onPress={() => setOpen(expanded ? null : step.id)} accessibilityRole="button">
                    <Text style={[s.title, ff(font.bodyBold, '700'), { color: p.text }]} numberOfLines={1}>
                      {i + 1}. {step.title || 'New step'}
                    </Text>
                    <Text style={[s.meta, ff(font.body, '500'), { color: p.sub }]} numberOfLines={1}>
                      {TARGET_LABELS[step.target]} · {step.rules.length ? step.rules.map((r) => RULE_LABELS[r]).join(', ') : 'Everyone'}
                    </Text>
                  </Pressable>
                  <Switch value={step.enabled} onValueChange={(v) => update(step.id, { enabled: v })} trackColor={{ false: p.line, true: '#16A34A' }} thumbColor="#FFFFFF" />
                </View>

                {expanded && (
                  <View style={{ gap: 8, marginTop: 12 }}>
                    <Text style={[s.label, ff(font.bodySemi, '600'), { color: p.sub }]}>Points at</Text>
                    <View style={s.chips}>
                      {TARGETS.map((t: TourTargetId) => (
                        <Pressable key={t} onPress={() => update(step.id, { target: t })} style={chip(step.target === t)}>
                          <Text style={chipText(step.target === t)}>{TARGET_LABELS[t]}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <Text style={[s.label, ff(font.bodySemi, '600'), { color: p.sub }]}>Title</Text>
                    <TextInput
                      value={step.title}
                      onChangeText={(v) => update(step.id, { title: v.slice(0, LIMITS.title) })}
                      style={[s.input, ff(font.body, '500'), { color: p.text, borderColor: p.line, backgroundColor: p.soft }]}
                      placeholder="Everything you have"
                      placeholderTextColor={p.muted}
                    />
                    <Text style={[s.label, ff(font.bodySemi, '600'), { color: p.sub }]}>Line ({step.body.length}/{LIMITS.body})</Text>
                    <TextInput
                      value={step.body}
                      onChangeText={(v) => update(step.id, { body: v.slice(0, LIMITS.body) })}
                      multiline
                      style={[s.input, s.multi, ff(font.body, '500'), { color: p.text, borderColor: p.line, backgroundColor: p.soft }]}
                      placeholder="One plain line about this part"
                      placeholderTextColor={p.muted}
                    />
                    <Text style={[s.label, ff(font.bodySemi, '600'), { color: p.sub }]}>Show when (all must hold; none = everyone)</Text>
                    <View style={s.chips}>
                      {RULES.map((r) => (
                        <Pressable key={r} onPress={() => toggleRule(step, r)} style={chip(step.rules.includes(r))}>
                          <Text style={chipText(step.rules.includes(r))}>{RULE_LABELS[r]}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <Pressable onPress={() => setSteps((list) => list.filter((x) => x.id !== step.id))} style={s.remove} accessibilityRole="button">
                      <Feather name="trash-2" size={15} color={p.danger} />
                      <Text style={[s.meta, ff(font.bodySemi, '600'), { color: p.danger }]}>Remove step</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}

          {steps.length < LIMITS.maxSteps && (
            <Pressable onPress={addStep} style={[s.add, { borderColor: p.line }]} accessibilityRole="button">
              <Feather name="plus" size={16} color={p.link} />
              <Text style={[s.title, ff(font.bodyBold, '700'), { color: p.link }]}>Add a step</Text>
            </Pressable>
          )}

          {problems.map((m) => (
            <Text key={m} style={[s.meta, ff(font.bodySemi, '600'), { color: p.danger }]}>
              {m}
            </Text>
          ))}
          {!!notice && <Text style={[s.meta, ff(font.bodySemi, '600'), { color: p.success }]}>{notice}</Text>}
        </ScrollView>
      )}

      {state && (
        <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) + 8, backgroundColor: p.bg, borderTopColor: p.line }]}>
          <Pressable
            onPress={() => setSteps(state.steps)}
            disabled={!dirty || saving}
            style={[s.secondary, { borderColor: p.line, opacity: dirty ? 1 : 0.5 }]}
            accessibilityRole="button"
          >
            <Text style={[s.title, ff(font.bodySemi, '600'), { color: p.text }]}>Undo changes</Text>
          </Pressable>
          <Pressable
            onPress={publish}
            disabled={!dirty || saving}
            style={[s.primary, { backgroundColor: FOREST, opacity: dirty ? 1 : 0.5 }]}
            accessibilityRole="button"
          >
            {saving ? <ActivityIndicator color={LIME} /> : <Text style={[s.title, ff(font.bodyBold, '700'), { color: LIME }]}>Publish</Text>}
          </Pressable>
        </View>
      )}
    </View>
  );
};

const s = StyleSheet.create({
  help: { fontSize: 13, lineHeight: 19, marginBottom: 4 },
  card: { borderWidth: 1, borderRadius: 20, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 14.5 },
  meta: { fontSize: 12.5, marginTop: 2 },
  label: { fontSize: 12, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { fontSize: 12 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  multi: { minHeight: 72, textAlignVertical: 'top' },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, height: 54 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  secondary: { flex: 1, height: 50, borderRadius: 25, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  primary: { flex: 1, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
});

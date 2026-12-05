// Feedback on Regent's answers, in two forms:
//   ReportAnswerSheet   - the flag: one sheet of reasons, "Other" opens a text box (flow A)
//   InlineFeedbackCard  - thumbs down: a small card inside the chat (flow C)
//   FeedbackThanks      - the line the card becomes once sent, with Undo
//   ReportToast         - the quiet toast after a flag report, with Undo
// Nothing is sent here: the chat screen sends after the Undo window closes.

import React, { useEffect, useState } from 'react';
import { Modal, View, Text, Pressable, TextInput, StyleSheet, Platform } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { useTheme } from '../../store';
import { canSend, FLAG_REASONS, THUMBS_REASONS, type Reason, type ReasonId } from './reportReasons';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const usePalette = () => {
  const { colors, isDark } = useTheme();
  return {
    isDark,
    ink: colors.text,
    body: colors.textSecondary,
    surface: colors.card,
    field: isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4',
    line: isDark ? colors.border : '#DCE5E0',
    soft: isDark ? 'rgba(255,255,255,0.08)' : '#EEF3F0',
    accent: isDark ? LIME : FOREST,
    onAccent: isDark ? FOREST : '#FFFFFF',
    ctaText: isDark ? FOREST : LIME,
    danger: isDark ? '#FFB29E' : '#9A2F0B',
  };
};

/* ---------------- Chips ---------------- */

const ReasonChips: React.FC<{
  reasons: Reason[];
  value: ReasonId | null;
  onChange: (id: ReasonId) => void;
  small?: boolean;
}> = ({ reasons, value, onChange, small }) => {
  const c = usePalette();
  return (
    <View style={[s.chips, small && { gap: 6 }]}>
      {reasons.map((r) => {
        const on = r.id === value;
        const other = r.id === 'other';
        return (
          <Pressable
            key={r.id}
            onPress={() => onChange(r.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={({ pressed }) => [
              small ? s.chipSm : s.chip,
              { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.accent : c.surface },
              other && !on && { borderStyle: 'dashed' },
              pressed && { opacity: 0.8 },
            ]}
          >
            {on ? (
              <Feather name="check" size={small ? 12 : 14} color={c.isDark ? FOREST : LIME} />
            ) : other ? (
              <Feather name="plus" size={small ? 12 : 14} color={c.ink} />
            ) : null}
            <Text style={[small ? s.chipTextSm : s.chipText, { color: on ? c.onAccent : c.ink }]}>{r.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
};

/* ---------------- A · Report sheet ---------------- */

export const ReportAnswerSheet: React.FC<{
  visible: boolean;
  initialReason?: ReasonId | null;
  onClose: () => void;
  onSubmit: (reason: ReasonId, note: string) => void;
}> = ({ visible, initialReason = null, onClose, onSubmit }) => {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const [reason, setReason] = useState<ReasonId | null>(initialReason);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (visible) {
      setReason(initialReason);
      setNote('');
    }
  }, [visible, initialReason]);

  const other = reason === 'other';
  const ready = canSend(reason, note);

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { backgroundColor: c.surface, paddingBottom: Math.max(insets.bottom, 16) + 14 }]}>
          <View style={[s.grabber, { backgroundColor: c.line }]} />
          <View style={s.headRow}>
            <View style={{ flex: 1 }}>
              <Text style={[s.title, { color: c.ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}>
                What went wrong?
              </Text>
              <Text style={[s.sub, { color: c.body }]}>Pick one. It helps Regent get better.</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close" style={[s.close, { backgroundColor: c.soft }]}>
              <Feather name="x" size={16} color={c.ink} />
            </Pressable>
          </View>

          <View style={{ marginTop: 20 }}>
            <ReasonChips reasons={FLAG_REASONS} value={reason} onChange={setReason} />
          </View>

          <Text style={[s.label, { color: c.ink }]}>
            {other ? 'Tell us what happened' : 'Add a note'}
            {!other ? <Text style={{ color: c.body, fontWeight: '500' }}> (optional)</Text> : null}
          </Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder={other ? 'What was wrong with this answer?' : 'e.g. My SBI balance is different'}
            placeholderTextColor={c.body}
            multiline
            textAlignVertical="top"
            accessibilityLabel={other ? 'Tell us what happened' : 'Add a note'}
            style={[
              s.input,
              { color: c.ink, backgroundColor: other ? c.surface : c.field, borderColor: other ? c.accent : c.line },
              other && { borderWidth: 1.5, minHeight: 96 },
            ]}
          />

          <View style={s.privacy}>
            <Feather name="lock" size={13} color={c.body} />
            <Text style={[s.privacyText, { color: c.body }]}>We send this answer and your question to the Regent team.</Text>
          </View>

          <Pressable
            onPress={() => reason && ready && onSubmit(reason, note)}
            disabled={!ready}
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready }}
            style={({ pressed }) => [s.cta, { backgroundColor: c.accent, opacity: ready ? 1 : 0.45 }, pressed && { opacity: 0.85 }]}
          >
            <Text style={[s.ctaText, { color: c.ctaText }]}>
              {reason ? 'Send report' : 'Pick a reason'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/* ---------------- C · Inline card ---------------- */

export const InlineFeedbackCard: React.FC<{
  onClose: () => void;
  onSubmit: (reason: ReasonId, note: string) => void;
  /** Opens the full report sheet for harmful content. */
  onHarmful: () => void;
}> = ({ onClose, onSubmit, onHarmful }) => {
  const c = usePalette();
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [note, setNote] = useState('');
  const ready = canSend(reason, note);
  const other = reason === 'other';

  // A reason other than Other sends at once; Other waits for the words
  const pick = (id: ReasonId) => {
    setReason(id);
    if (id !== 'other') onSubmit(id, '');
  };

  return (
    <Animated.View entering={FadeInDown.duration(180)} style={[s.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <View style={s.cardHead}>
        <Text style={[s.cardTitle, { color: c.ink }]}>What was off?</Text>
        <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close" style={[s.closeSm, { backgroundColor: c.soft }]}>
          <Feather name="x" size={13} color={c.ink} />
        </Pressable>
      </View>
      <View style={{ marginTop: 10 }}>
        <ReasonChips reasons={THUMBS_REASONS} value={reason} onChange={pick} small />
      </View>
      {other ? (
        <View style={[s.inlineInput, { borderColor: c.accent }]}>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Tell us more"
            placeholderTextColor={c.body}
            multiline
            autoFocus
            accessibilityLabel="Tell us more"
            style={[s.inlineText, { color: c.ink }]}
          />
          <Pressable
            onPress={() => ready && onSubmit('other', note)}
            disabled={!ready}
            accessibilityRole="button"
            accessibilityLabel="Send"
            style={[s.sendSm, { backgroundColor: c.accent, opacity: ready ? 1 : 0.4 }]}
          >
            <Feather name="arrow-up" size={16} color={c.ctaText} />
          </Pressable>
        </View>
      ) : null}
      <View style={s.cardFoot}>
        <Text style={[s.footText, { color: c.body }]}>Sends this answer and your question</Text>
        <Pressable onPress={onHarmful} hitSlop={8} accessibilityRole="button" style={s.harmful}>
          <Feather name="flag" size={12} color={c.danger} />
          <Text style={[s.harmfulText, { color: c.danger }]}>Harmful? Report</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
};

/* ---------------- C · Thanks line ---------------- */

export const FeedbackThanks: React.FC<{ onUndo?: () => void }> = ({ onUndo }) => {
  const c = usePalette();
  return (
    <Animated.View entering={FadeInDown.duration(160)} accessibilityLiveRegion="polite" style={[s.thanks, { backgroundColor: c.surface, borderColor: c.line, paddingRight: onUndo ? 5 : 12 }]}>
      <Feather name="check" size={13} color={c.isDark ? LIME : '#0B6B3A'} />
      <Text style={[s.thanksText, { color: c.ink }]}>Thanks for the feedback</Text>
      {onUndo ? (
        <Pressable onPress={onUndo} hitSlop={6} accessibilityRole="button" style={[s.undoSm, { backgroundColor: c.soft }]}>
          <Text style={[s.undoSmText, { color: c.accent }]}>Undo</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
};

/* ---------------- A · Toast ---------------- */

export const ReportToast: React.FC<{ onUndo: () => void }> = ({ onUndo }) => (
  <Animated.View
    entering={FadeInDown.duration(200)}
    exiting={FadeOutDown.duration(180)}
    accessibilityLiveRegion="polite"
    style={s.toast}
  >
    <View style={s.toastIcon}>
      <Feather name="check" size={14} color={LIME} />
    </View>
    <Text style={s.toastText}>Thanks. We’ll review this answer.</Text>
    <Pressable onPress={onUndo} hitSlop={8} accessibilityRole="button" style={{ padding: 6 }}>
      <Text style={s.toastUndo}>Undo</Text>
    </Pressable>
  </Animated.View>
);

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 18 },
  title: { fontSize: 24, letterSpacing: -0.3 },
  sub: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipSm: { height: 34, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipText: { fontSize: 14, fontWeight: '600' },
  chipTextSm: { fontSize: 13, fontWeight: '600' },
  label: { marginTop: 20, fontSize: 13, fontWeight: '700' },
  input: {
    marginTop: 8,
    minHeight: 48,
    maxHeight: 160,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 14,
    lineHeight: 20,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  privacy: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  privacyText: { fontSize: 12, flex: 1 },
  cta: { marginTop: 16, height: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontSize: 16, fontWeight: '700' },

  card: { marginTop: 8, borderWidth: 1, borderRadius: 20, padding: 14 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  closeSm: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  inlineInput: { marginTop: 10, flexDirection: 'row', alignItems: 'flex-end', gap: 8, borderWidth: 1.5, borderRadius: 16, paddingVertical: 8, paddingLeft: 12, paddingRight: 8 },
  inlineText: { flex: 1, fontSize: 14, lineHeight: 20, maxHeight: 120, paddingVertical: 4, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  sendSm: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  cardFoot: { marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  footText: { fontSize: 12, flexShrink: 1 },
  harmful: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  harmfulText: { fontSize: 12, fontWeight: '700' },

  thanks: { marginTop: 6, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 999, paddingVertical: 5, paddingLeft: 10 },
  thanksText: { fontSize: 13, fontWeight: '600' },
  undoSm: { height: 26, paddingHorizontal: 10, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  undoSmText: { fontSize: 12, fontWeight: '700' },

  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: FOREST,
    borderRadius: 18,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 8,
    marginBottom: 10,
    shadowColor: '#0B1F17',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  toastIcon: { width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(184,243,107,0.16)', alignItems: 'center', justifyContent: 'center' },
  toastText: { flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  toastUndo: { color: LIME, fontSize: 13, fontWeight: '700' },
});

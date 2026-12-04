// "Add expense" on Home opens this: type it or say it, or import from any bank.
// Two large actions on top, two import tiles below; one word each, no fine print.
// "Photos" covers screenshots and diary pages alike: the scan tells them apart.

import React from 'react';
import { Modal, View, Text, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { useTheme } from '../../store';
import type { GlobalScanKind } from './globalScanService';
import { useAiService, type AiServiceKey } from '../../services/aiStatusService';
import { AiServiceNotice } from '../../components/AiServiceNotice';
import { MicGlyph } from '../../components/MicGlyph';

const FOREST = '#0B3D2C';
const FOREST_RAISED = '#124B37';
const LIME = '#B8F36B';

type Props = {
  visible: boolean;
  onClose: () => void;
  onTypeIt: () => void;
  onSayIt: () => void;
  onScan: (kind: GlobalScanKind) => void;
};

type Icon = React.ComponentProps<typeof Feather>['name'];

export const AddTransactionSheet: React.FC<Props> = ({ visible, onClose, onTypeIt, onSayIt, onScan }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;

  const ink = colors.text;
  const muted = colors.textSecondary;
  const surface = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const soft = isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8';
  const softInk = isDark ? LIME : FOREST;

  // AI features that are busy or paused grey out; "Type it" never needs AI
  const scanAi = useAiService('scan', visible);
  const statementAi = useAiService('statement', visible);
  const voiceAi = useAiService('voice', visible);
  const aiFor: Record<GlobalScanKind, typeof scanAi> = { screenshot: scanAi, diary: scanAi, statement: statementAi };
  // One notice: both imports down reads as "Imports are ...", else the one that's down
  const down: { key: AiServiceKey; ai: typeof scanAi } | null =
    !scanAi.live && !statementAi.live
      ? { key: 'statement', ai: statementAi }
      : !scanAi.live
      ? { key: 'scan', ai: scanAi }
      : !statementAi.live
      ? { key: 'statement', ai: statementAi }
      : !voiceAi.live
      ? { key: 'voice', ai: voiceAi }
      : null;
  const tag = (ai: typeof scanAi) => (ai.status.state === 'paused' ? 'Paused' : 'Busy');
  const tagBg = isDark ? 'rgba(255,255,255,0.08)' : '#FFFFFF';

  const imports: { kind: GlobalScanKind; label: string; icon: Icon; a11y: string }[] = [
    { kind: 'screenshot', label: 'Photos', icon: 'image', a11y: 'Import photos: screenshots, receipts or diary pages' },
    { kind: 'statement', label: 'Statement', icon: 'file-text', a11y: 'Import a statement' },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { backgroundColor: surface, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#D5DED9' }]} />
          <Text style={[s.title, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}>Add transaction</Text>

          <View style={s.row}>
            <Pressable
              onPress={onTypeIt}
              style={({ pressed }) => [s.big, { backgroundColor: isDark ? LIME : FOREST }, pressed && s.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Type it"
            >
              <View style={[s.bigIcon, { backgroundColor: isDark ? 'rgba(11,61,44,0.12)' : FOREST_RAISED }]}>
                <Feather name="edit-2" size={18} color={isDark ? FOREST : LIME} />
              </View>
              <Text style={[s.bigLabel, { color: isDark ? FOREST : '#FFFFFF' }]}>Type it</Text>
            </Pressable>
            <Pressable
              onPress={onSayIt}
              disabled={!voiceAi.live}
              style={({ pressed }) => [
                s.big,
                { backgroundColor: voiceAi.live ? soft : isDark ? 'rgba(255,255,255,0.05)' : '#EEF3F0' },
                pressed && s.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Say it"
              accessibilityState={{ disabled: !voiceAi.live }}
            >
              <View style={s.tileTop}>
                <View style={[s.bigIcon, { backgroundColor: surface }, !voiceAi.live && s.faded]}>
                  <MicGlyph size={20} color={softInk} />
                </View>
                {!voiceAi.live ? (
                  <Text style={[s.tag, { backgroundColor: tagBg, color: muted }]}>{tag(voiceAi)}</Text>
                ) : null}
              </View>
              <Text style={[s.bigLabel, { color: voiceAi.live ? ink : muted }]}>Say it</Text>
            </Pressable>
          </View>

          <Text style={[s.section, { color: muted }]}>Import from any bank</Text>
          <View style={s.row}>
            {imports.map((o) => {
              const live = aiFor[o.kind].live;
              return (
                <Pressable
                  key={o.kind}
                  onPress={() => onScan(o.kind)}
                  disabled={!live}
                  style={({ pressed }) => [
                    s.small,
                    { borderColor: line },
                    !live && { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F7F9F8' },
                    pressed && s.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={o.a11y}
                  accessibilityState={{ disabled: !live }}
                >
                  <View style={[s.smallIcon, { backgroundColor: soft }, !live && s.faded]}>
                    <Feather name={o.icon} size={18} color={softInk} />
                  </View>
                  <Text style={[s.smallLabel, { color: live ? ink : muted }]} numberOfLines={1}>{o.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {down ? (
            <View style={{ marginTop: 16 }}>
              <AiServiceNotice
                service={down.key}
                status={down.ai.status}
                alt="Type it instead"
                onRetry={down.ai.retry}
                retrying={down.ai.retrying}
              />
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center' },
  title: { fontSize: 22, letterSpacing: -0.4, marginTop: 18 },
  row: { flexDirection: 'row', gap: 10, marginTop: 18 },
  big: { flex: 1, height: 104, borderRadius: 22, padding: 14, justifyContent: 'space-between' },
  bigIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bigLabel: { fontSize: 16, fontWeight: '700' },
  section: { fontSize: 13, fontWeight: '700', marginTop: 22, marginBottom: -8 },
  small: { flex: 1, height: 64, borderRadius: 18, borderWidth: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 12 },
  smallIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  smallLabel: { fontSize: 15, fontWeight: '600' },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tag: { fontSize: 11, fontWeight: '700', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, overflow: 'hidden' },
  faded: { opacity: 0.55 },
  pressed: { opacity: 0.7, transform: [{ scale: 0.98 }] },
});

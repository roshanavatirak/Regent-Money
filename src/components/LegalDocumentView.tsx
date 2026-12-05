// src/components/LegalDocumentView.tsx
//
// Shared reader for the Terms of service and Privacy policy.
//   variant="sheet":      slides up over the app, can be closed
//   variant="fullscreen": first-run agreement, can't be skipped
// The text comes from src/constants/legalContent.ts.
//
// Layout: label and language switch, title, version and date; "In short"; "On this page"
// (tap to jump); numbered sections; the contact block as cards. Emails and links are tappable.
import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, Modal, ScrollView, Pressable, Linking, NativeSyntheticEvent, NativeScrollEvent, TextStyle } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, FadeInDown } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { useTheme } from '../store';
import { LegalContact, LegalContactRow, LegalDocument, LegalPoint, LEGAL_PUBLISHER } from '../constants/legalContent';
import { legalUi } from '../constants/legal/ui';
import { useLegalLanguageStore } from '../store/legalLanguageStore';
import { LegalLanguagePicker } from './LegalLanguagePicker';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

export interface LegalFooterContext {
  reachedEnd: boolean;
  scrollToEnd: () => void;
}

interface Props {
  visible: boolean;
  doc: LegalDocument;
  variant: 'sheet' | 'fullscreen';
  icon: keyof typeof Feather.glyphMap;
  /** Small label above the title, e.g. "Privacy" */
  eyebrow?: string;
  /** Title shown at the top; defaults to the document title */
  title?: string;
  /** Line under the title; defaults to the version and date */
  subtitle?: string;
  showProgress?: boolean;
  /** Label of the first card (the document's summary lines); defaults to "In short" */
  summaryLabel?: string;
  /** Opens Privacy → Your data rights; without it that contact row isn't tappable */
  onOpenDataRights?: () => void;
  onClose?: () => void;
  footer: (ctx: LegalFooterContext) => React.ReactNode;
}

// Web links and email addresses inside the text
const LINK_RE = /(https?:\/\/[^\s)]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;
const TRAILING = /[.,;:।]+$/;

const openLink = (target: string) => {
  const url = target.includes('@') && !/^https?:/i.test(target) ? `mailto:${target}` : target;
  Linking.openURL(url).catch(() => {});
};

/** Text with its emails and links drawn as tappable links. */
function linked(text: string, linkStyle: TextStyle): React.ReactNode[] {
  return text.split(LINK_RE).map((part, i) => {
    if (i % 2 === 0) return part;
    const tail = part.match(TRAILING)?.[0] ?? '';
    const target = tail ? part.slice(0, -tail.length) : part;
    return (
      <React.Fragment key={`${i}-${target}`}>
        <Text style={linkStyle} onPress={() => openLink(target)} accessibilityRole="link">
          {target.replace(/^https?:\/\//i, '')}
        </Text>
        {tail}
      </React.Fragment>
    );
  });
}

const ROW_ICON: Record<LegalContactRow['icon'], keyof typeof Feather.glyphMap> = {
  mail: 'mail',
  complaint: 'message-circle',
  board: 'flag',
  link: 'external-link',
  privacy: 'shield',
};

export const LegalDocumentView: React.FC<Props> = ({
  visible,
  doc,
  variant,
  icon,
  eyebrow,
  title,
  subtitle,
  showProgress,
  summaryLabel,
  onOpenDataRights,
  onClose,
  footer,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const language = useLegalLanguageStore((st) => st.language);
  const ui = legalUi(language);
  // Bricolage has no Devanagari: other scripts use the system font
  const display = language === 'en' && Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const scrollRef = useRef<ScrollView>(null);
  const sectionY = useRef<number[]>([]);
  const [reachedEnd, setReachedEnd] = useState(false);
  const progress = useSharedValue(0);
  const progressStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  if (!visible) return null;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    const scrollable = Math.max(1, contentSize.height - layoutMeasurement.height);
    const p = Math.min(1, Math.max(0, contentOffset.y / scrollable));
    progress.value = withTiming(p, { duration: 80 });
    if (!reachedEnd && layoutMeasurement.height + contentOffset.y >= contentSize.height - 32) setReachedEnd(true);
  };

  // Short documents that fit on screen count as read
  const onContentSize = (_w: number, h: number) => {
    if (!reachedEnd && h > 0 && h < 500) setReachedEnd(true);
  };

  const scrollToEnd = () => {
    scrollRef.current?.scrollToEnd({ animated: true });
    setTimeout(() => {
      setReachedEnd(true);
      progress.value = withTiming(1, { duration: 200 });
    }, 450);
  };

  const jumpTo = (i: number) => {
    const y = sectionY.current[i];
    if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, y - 4), animated: true });
  };

  const ink = colors.text;
  const muted = colors.textSecondary;
  const body = isDark ? '#C9D9D0' : '#3A4A42';
  const surface = colors.card;
  const line = isDark ? colors.border : '#E6ECE8';
  const accent = isDark ? LIME : FOREST;
  const soft = isDark ? 'rgba(255,255,255,0.06)' : '#EEF4F0';
  const chevron = isDark ? 'rgba(255,255,255,0.35)' : '#9AB0A4';
  const linkStyle: TextStyle = {
    color: accent,
    fontWeight: '600',
    textDecorationLine: 'underline',
    textDecorationColor: isDark ? 'rgba(184,243,107,0.5)' : '#9CC5AE',
  };
  const isFull = variant === 'fullscreen';

  const renderRow = (row: LegalContactRow, last: boolean) => {
    const action = row.action;
    const onPress =
      action?.kind === 'email'
        ? () => openLink(action.to)
        : action?.kind === 'url'
          ? () => openLink(action.url)
          : action?.kind === 'dataRights' && onOpenDataRights
            ? onOpenDataRights
            : undefined;
    const tail = !onPress ? null : action?.kind === 'url' ? 'external-link' : 'chevron-right';
    return (
      <Pressable
        key={`${row.label}-${row.value}`}
        onPress={onPress}
        disabled={!onPress}
        style={({ pressed }) => [s.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }, pressed && { opacity: 0.6 }]}
        accessibilityRole={onPress ? (action?.kind === 'dataRights' ? 'button' : 'link') : 'text'}
        accessibilityLabel={`${row.label}: ${row.value}`}
      >
        <View style={[s.rowIcon, { backgroundColor: soft }]}>
          <Feather name={ROW_ICON[row.icon]} size={18} color={accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.rowLabel, { color: muted }]}>{row.label}</Text>
          <Text style={[s.rowValue, { color: ink }]}>{row.value}</Text>
        </View>
        {tail && <Feather name={tail} size={16} color={chevron} />}
      </Pressable>
    );
  };

  const renderContact = (c: LegalContact) => (
    <View>
      {c.officer ? (
        <View style={[s.card, s.officerCard, { borderColor: line, backgroundColor: surface }]}>
          <View style={s.officerHead}>
            <View style={[s.avatar, { backgroundColor: soft }]}>
              <Feather name="user" size={22} color={accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[s.officerRole, { color: muted }]}>{c.officer.role}</Text>
              <Text style={[s.officerName, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}>{c.officer.name}</Text>
              {c.officer.org ? <Text style={[s.officerOrg, { color: muted }]}>{c.officer.org}</Text> : null}
            </View>
          </View>
          <View style={[s.officerRows, { borderTopColor: line }]}>{c.primary.map((r, i) => renderRow(r, i === c.primary.length - 1))}</View>
          {c.reply ? (
            <View style={[s.replyBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F4F6F5' }]}>
              <Feather name="clock" size={14} color={muted} />
              <Text style={[s.replyText, { color: ink }]}>{c.reply}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={[s.card, s.rowsCard, { borderColor: line }]}>{c.primary.map((r, i) => renderRow(r, i === c.primary.length - 1))}</View>
      )}
      {c.more?.length ? (
        <View style={[s.card, s.rowsCard, { borderColor: line, marginTop: 14 }]}>{c.more.map((r, i) => renderRow(r, i === c.more!.length - 1))}</View>
      ) : null}
    </View>
  );

  const renderPoints = (points: LegalPoint[]) => (
    <View style={{ marginTop: 14 }}>
      {points.map((pt, i) => (
        <View key={pt.title} style={[s.point, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line, paddingTop: 14 }]}>
          <Text style={[s.pointTitle, { color: ink }]}>{pt.title}</Text>
          <Text style={[s.pointText, { color: body }]}>{linked(pt.text, linkStyle)}</Text>
        </View>
      ))}
    </View>
  );

  const content = (
    <View style={{ flex: 1 }}>
      {/* Header */}
      <View style={[s.header, { borderBottomColor: line }]}>
        <View style={s.eyebrowRow}>
          <View style={s.eyebrow}>
            <Feather name={icon} size={15} color={accent} />
            {eyebrow ? <Text style={[s.eyebrowText, { color: accent }]}>{eyebrow}</Text> : null}
          </View>
          <LegalLanguagePicker isDark={isDark} />
        </View>
        <Text style={[s.title, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]} accessibilityRole="header">
          {title || doc.title}
        </Text>
        {subtitle ? (
          <Text style={[s.subtitle, { color: muted }]}>{subtitle}</Text>
        ) : (
          <View style={s.metaRow}>
            <View style={[s.versionPill, { backgroundColor: soft }]}>
              <Text style={[s.versionText, { color: accent }]}>{ui.versionPill(doc.version)}</Text>
            </View>
            <Text style={[s.metaText, { color: muted }]}>{ui.effectiveLine(doc.effective)}</Text>
          </View>
        )}
        {showProgress && (
          <View style={[s.track, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E9EFEB' }]} accessibilityElementsHidden>
            <Animated.View style={[s.trackFill, { backgroundColor: isDark ? LIME : '#16A34A' }, progressStyle]} />
          </View>
        )}
      </View>

      {/* Body */}
      <ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        onContentSizeChange={onContentSize}
        scrollEventThrottle={32}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.bodyPad}
      >
        <Animated.View
          entering={FadeInDown.duration(380)}
          style={[
            s.summary,
            {
              backgroundColor: isDark ? 'rgba(184,243,107,0.08)' : '#F1F7F3',
              borderColor: isDark ? 'rgba(184,243,107,0.18)' : '#DCEBE1',
            },
          ]}
        >
          <Text style={[s.capsLabel, { color: accent, marginBottom: 4 }]}>{summaryLabel ?? ui.inShort}</Text>
          {doc.summary.map((l) => (
            <View key={l} style={s.summaryRow}>
              <View style={[s.check, { backgroundColor: LIME }]}>
                <Feather name="check" size={13} color={FOREST} />
              </View>
              <Text style={[s.summaryText, { color: ink }]}>{l}</Text>
            </View>
          ))}
        </Animated.View>

        <View style={[s.card, s.toc, { borderColor: line }]} accessibilityLabel={ui.onThisPage}>
          <Text style={[s.capsLabel, { color: muted, paddingTop: 12, paddingBottom: 6 }]}>{ui.onThisPage}</Text>
          {doc.sections.map((sec, i) => (
            <Pressable
              key={sec.heading}
              onPress={() => jumpTo(i)}
              style={({ pressed }) => [s.tocRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line }, pressed && { opacity: 0.6 }]}
              accessibilityRole="link"
            >
              <Text style={[s.tocNum, { color: muted }]}>{String(i + 1).padStart(2, '0')}</Text>
              <Text style={[s.tocText, { color: ink }]}>{sec.heading}</Text>
              <Feather name="chevron-right" size={16} color={chevron} />
            </Pressable>
          ))}
        </View>

        {doc.sections.map((sec, i) => (
          <View
            key={sec.heading}
            style={[s.section, { borderTopColor: line }]}
            onLayout={(e) => {
              sectionY.current[i] = e.nativeEvent.layout.y;
            }}
          >
            <View style={s.headingRow}>
              <View style={[s.num, { backgroundColor: soft }]}>
                <Text style={[s.numText, { color: accent }]}>{String(i + 1).padStart(2, '0')}</Text>
              </View>
              <Text style={[s.heading, { color: ink }]} accessibilityRole="header">
                {sec.heading}
              </Text>
            </View>
            <View style={{ marginTop: 14 }}>
              {sec.contact
                ? renderContact(sec.contact)
                : sec.paragraphs?.map((p, j) => (
                    <Text key={p} style={[s.para, { color: body }, j === 0 && { marginTop: 0 }]}>
                      {linked(p, linkStyle)}
                    </Text>
                  ))}
              {sec.points?.length ? renderPoints(sec.points) : null}
              {sec.list?.length ? (
                <View style={[s.card, { borderColor: line, marginTop: 14, overflow: 'hidden' }]}>
                  {sec.list.map((item, j) => (
                    <View key={item.title} style={[s.listRow, j > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line }]}>
                      <Text style={[s.listTitle, { color: ink }]}>{item.title}</Text>
                      <Text style={[s.listText, { color: body }]}>{item.text}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {sec.note ? (
                <View style={s.noteRow}>
                  <Feather name="globe" size={15} color={muted} style={{ marginTop: 3 }} />
                  <Text style={[s.noteText, { color: muted }]}>{sec.note}</Text>
                </View>
              ) : null}
            </View>
          </View>
        ))}

        <Text style={[s.publisher, { color: muted, borderTopColor: line }]}>
          {LEGAL_PUBLISHER}
          {'\n'}
          {ui.footerLine(doc.title, doc.version, doc.effective)}
        </Text>
      </ScrollView>

      {/* Footer */}
      <View style={[s.footer, { borderTopColor: line, paddingBottom: Math.max(insets.bottom, 16) + 10 }]}>
        {footer({ reachedEnd, scrollToEnd })}
      </View>
    </View>
  );

  if (isFull) {
    return (
      <Modal visible animationType="slide" statusBarTranslucent onRequestClose={() => {}}>
        <View style={{ flex: 1, backgroundColor: surface, paddingTop: insets.top + 8 }}>{content}</View>
      </Modal>
    );
  }

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { backgroundColor: surface, marginTop: insets.top + 24 }]}>
          <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#D5DED9' }]} />
          {content}
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { flex: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 10, overflow: 'hidden', width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 8 },

  header: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrowText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  title: { fontSize: 28, lineHeight: 34, letterSpacing: -0.6, marginTop: 12 },
  subtitle: { fontSize: 13, lineHeight: 18, marginTop: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  versionPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 },
  versionText: { fontSize: 13, fontWeight: '600' },
  metaText: { fontSize: 13 },
  track: { height: 3, borderRadius: 2, marginTop: 14, overflow: 'hidden' },
  trackFill: { height: 3, borderRadius: 2 },

  bodyPad: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 24 },
  capsLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  summary: { borderRadius: 20, borderWidth: 1, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10 },
  summaryRow: { flexDirection: 'row', gap: 12, paddingVertical: 7 },
  check: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  summaryText: { flex: 1, fontSize: 15, lineHeight: 23 },

  card: { borderWidth: 1, borderRadius: 20 },
  toc: { marginTop: 16, paddingHorizontal: 16, paddingBottom: 6 },
  tocRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 14 },
  tocNum: { width: 22, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tocText: { flex: 1, fontSize: 15 },

  section: { marginTop: 24, paddingTop: 28, borderTopWidth: StyleSheet.hairlineWidth },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  num: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  numText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  heading: { flex: 1, fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  para: { fontSize: 15, lineHeight: 23, marginTop: 12 },
  point: { paddingBottom: 14 },
  pointTitle: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  pointText: { fontSize: 15, lineHeight: 23, marginTop: 4 },

  listRow: { paddingHorizontal: 16, paddingVertical: 12 },
  listTitle: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  listText: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  noteRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  noteText: { flex: 1, fontSize: 14, lineHeight: 21 },

  officerCard: { borderRadius: 24, padding: 20 },
  officerHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  officerRole: { fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  officerName: { fontSize: 22, lineHeight: 26, letterSpacing: -0.3, marginTop: 3 },
  officerOrg: { fontSize: 13, marginTop: 1 },
  officerRows: { marginTop: 16, borderTopWidth: StyleSheet.hairlineWidth },
  replyBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, marginTop: 6 },
  replyText: { fontSize: 13, fontWeight: '600' },
  rowsCard: { paddingHorizontal: 16 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { fontSize: 12, lineHeight: 16 },
  rowValue: { fontSize: 15, lineHeight: 21, fontWeight: '600', marginTop: 2 },

  publisher: { fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 32, paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth },
  footer: { paddingHorizontal: 20, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth },
});

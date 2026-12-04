// The one notice shown when an AI feature is busy or paused: a white strip, a forest circle
// with a lime icon, a bold title and one short line, plus Retry when retrying can help.
// variant "composer" takes the place of the chat input (same pill shape and height);
// "strip" sits under the buttons it explains.

import React from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../store';
import { noticeCopy, type AiServiceKey, type AiServiceStatus } from '../services/aiStatusService';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

type Props = {
  service: AiServiceKey;
  status: AiServiceStatus;
  variant?: 'composer' | 'strip';
  /** Something that still works, shown first in the line ("Type it instead"). */
  alt?: string;
  onRetry?: () => void;
  retrying?: boolean;
  nativeID?: string;
};

export const AiServiceNotice: React.FC<Props> = ({ service, status, variant = 'strip', alt, onRetry, retrying, nativeID }) => {
  const { colors, isDark } = useTheme();
  const { title, line, canRetry } = noticeCopy(service, status, { alt });
  const composer = variant === 'composer';
  const showRetry = canRetry && !!onRetry;

  const surface = colors.card;
  const border = isDark ? colors.border : composer ? '#DCE5E0' : '#E1E9E4';
  const circle = isDark ? 'rgba(184,243,107,0.16)' : FOREST;
  const icon = LIME;
  const retryBg = composer ? (isDark ? LIME : FOREST) : isDark ? 'rgba(255,255,255,0.08)' : '#EEF3F0';
  const retryFg = composer ? (isDark ? FOREST : LIME) : isDark ? LIME : FOREST;
  const size = composer ? 40 : 32;

  return (
    <View
      nativeID={nativeID}
      accessibilityRole="summary"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${title}. ${line}`}
      style={[
        composer ? s.composer : s.strip,
        { backgroundColor: surface, borderColor: border, paddingRight: showRetry ? 6 : 16 },
      ]}
    >
      <View style={[s.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: circle }]}>
        <Feather name={status.state === 'paused' ? 'pause-circle' : 'clock'} size={composer ? 17 : 15} color={icon} />
      </View>
      <View style={s.body}>
        <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>
          {title}
        </Text>
        {/* Wraps: an admin's reason can be as long as they like */}
        <Text style={[s.line, { color: colors.textSecondary }]}>{line}</Text>
      </View>
      {showRetry ? (
        <Pressable
          onPress={onRetry}
          disabled={retrying}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Retry"
          style={({ pressed }) => [
            composer ? s.retryLg : s.retrySm,
            { backgroundColor: retryBg },
            pressed && { opacity: 0.75 },
          ]}
        >
          {retrying ? (
            <ActivityIndicator size="small" color={retryFg} />
          ) : (
            <Text style={[s.retryText, { color: retryFg, fontSize: composer ? 14 : 13 }]}>Retry</Text>
          )}
        </Pressable>
      ) : null}
    </View>
  );
};

const s = StyleSheet.create({
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 28,
    minHeight: 58,
    paddingVertical: 6,
    paddingLeft: 8,
  },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 10,
    paddingLeft: 12,
    shadowColor: '#0B1F17',
    shadowOpacity: 0.04,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  circle: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  title: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
  line: { fontSize: 12.5, lineHeight: 17, fontWeight: '500' },
  retryLg: { height: 44, minWidth: 76, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  retrySm: { height: 32, minWidth: 64, paddingHorizontal: 14, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontWeight: '700' },
});

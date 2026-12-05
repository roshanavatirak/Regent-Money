// src/components/TermsAndConditionsModal.tsx
//
// First run (readOnly = false): full screen. Read to the end, give a date of birth (18+) if we
// don't have one, tick the box, accept.
// Updated terms (updated = true): the same screen, opening with what changed (DPDP: fresh
// consent for a material change). Later (readOnly = true): bottom sheet showing when you accepted.

import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, Linking } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { useTheme, useAuthStore, usePrivacyModalStore } from '../store';
import { authService } from '../services/authService';
import { buildTerms, legalChanges } from '../constants/legalContent';
import { legalUi } from '../constants/legal/ui';
import { useLegalLanguageStore } from '../store/legalLanguageStore';
import { useContactInfo } from '../services/contactInfo';
import { LegalDocumentView } from './LegalDocumentView';
import { DobField, isAdultDob } from './DobField';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

interface TermsAndConditionsModalProps {
  visible: boolean;
  readOnly?: boolean;
  /** The person agreed to older versions: show what changed and ask again. */
  updated?: boolean;
  onDismiss?: () => void;
  onAccepted?: () => void;
}

export const TermsAndConditionsModal: React.FC<TermsAndConditionsModalProps> = ({ visible, readOnly = false, updated = false, onDismiss, onAccepted }) => {
  const { colors, isDark } = useTheme();
  const user = useAuthStore((s) => s.user);
  const language = useLegalLanguageStore((st) => st.language);
  const ui = legalUi(language);
  const [agreed, setAgreed] = useState(false);
  // Someone who already confirmed their age, or gave an adult date of birth, isn't asked again
  const ageAlreadyConfirmed = Boolean(user?.ageConfirmedAt);
  const knownDob = user?.dob && isAdultDob(user.dob) ? user.dob : '';
  const askDob = !ageAlreadyConfirmed && !knownDob;
  const [dob, setDob] = useState('');
  const ageOk = !askDob || isAdultDob(dob);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');

  const ink = colors.text;
  const muted = colors.textSecondary;
  const accent = isDark ? LIME : FOREST;
  const accentFg = isDark ? FOREST : LIME;

  const accept = async () => {
    if (!agreed || !ageOk || loading) return;
    setLoading(true);
    setErrorText('');
    try {
      await authService.acceptTerms(ageOk, (askDob ? dob : knownDob) || undefined);
      onAccepted?.();
      onDismiss?.();
    } catch (e) {
      console.warn('[TermsModal] Failed to accept terms:', e);
      setErrorText(ui.saveFailed);
    } finally {
      setLoading(false);
    }
  };

  const contactInfo = useContactInfo();
  const BASE_TERMS = React.useMemo(() => buildTerms(contactInfo, language), [contactInfo, language]);
  // Updated terms open with what changed, in place of the usual "In short" lines
  const TERMS = React.useMemo(
    () => (updated && !readOnly ? { ...BASE_TERMS, summary: legalChanges(language) } : BASE_TERMS),
    [BASE_TERMS, updated, readOnly, language],
  );
  const canAccept = agreed && ageOk;

  // Read-only also opens from Welcome and sign-up, before any account exists: only say
  // "you accepted" to a signed-in user who really has.
  const hasAccepted = Boolean(user?.termsAccepted);
  const acceptedOn = user?.termsAcceptedAt ? format(new Date(Number(user.termsAcceptedAt)), 'd MMM yyyy') : null;

  if (readOnly) {
    return (
      <LegalDocumentView
        visible={visible}
        doc={TERMS}
        variant="sheet"
        icon="file-text"
        eyebrow={ui.termsEyebrow}
        onClose={onDismiss}
        footer={() => (
          <View>
            {hasAccepted && (
              <View style={s.acceptedRow}>
                <Feather name="check-circle" size={15} color={isDark ? LIME : '#16A34A'} />
                <Text style={[s.acceptedText, { color: muted }]}>
                  {acceptedOn ? ui.acceptedOn(acceptedOn) : ui.accepted}
                </Text>
              </View>
            )}
            <Pressable
              onPress={onDismiss}
              style={({ pressed }) => [s.btn, { backgroundColor: accent }, !hasAccepted && { marginTop: 0 }, pressed && { transform: [{ scale: 0.98 }] }]}
              accessibilityRole="button"
            >
              <Text style={[s.btnText, { color: accentFg }]}>{ui.done}</Text>
            </Pressable>
          </View>
        )}
      />
    );
  }

  return (
    <LegalDocumentView
      visible={visible}
      doc={TERMS}
      variant="fullscreen"
      icon="file-text"
      eyebrow={ui.termsEyebrow}
      title={updated ? ui.updatedTitle : ui.beforeYouStart}
      subtitle={updated ? ui.updatedSubtitle : ui.versionLine(TERMS.version, TERMS.effective)}
      summaryLabel={updated ? ui.whatsChanged : undefined}
      showProgress
      footer={({ reachedEnd, scrollToEnd }) => (
        <View>
          {askDob && (
            <View style={[s.dobRow, !reachedEnd && { opacity: 0.45 }]} pointerEvents={reachedEnd ? 'auto' : 'none'}>
              <DobField value={dob} onChange={setDob} showHelp={false} />
              {dob && !isAdultDob(dob) ? (
                <Text style={[s.error, { color: isDark ? '#FFA8A8' : '#C92A2A' }]}>Regent Money is for people aged 18 and over.</Text>
              ) : null}
            </View>
          )}
          <Pressable
            onPress={() => reachedEnd && setAgreed((v) => !v)}
            disabled={!reachedEnd}
            style={[s.agreeRow, !reachedEnd && { opacity: 0.45 }]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed, disabled: !reachedEnd }}
          >
            <View style={[s.box, agreed ? { backgroundColor: accent, borderColor: accent } : { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#C9D4CE' }]}>
              {agreed && (
                <Animated.View entering={ZoomIn.duration(160)}>
                  <Feather name="check" size={14} color={accentFg} />
                </Animated.View>
              )}
            </View>
            <Text style={[s.agreeText, { color: ink }]}>
              {ui.agreePrefix}
              <Text
                style={{ color: isDark ? LIME : '#0B6B3A', fontWeight: '700' }}
                onPress={() => usePrivacyModalStore.getState().openPrivacyModal()}
                accessibilityRole="link"
              >
                {ui.agreeLink}
              </Text>
              {ui.agreeSuffix}
            </Text>
          </Pressable>

          {errorText ? (
            <Animated.Text entering={FadeIn.duration(200)} style={[s.error, { color: isDark ? '#FFA8A8' : '#C92A2A' }]}>
              {errorText}
            </Animated.Text>
          ) : null}

          {reachedEnd ? (
            <Pressable
              onPress={accept}
              disabled={!canAccept || loading}
              style={({ pressed }) => [s.btn, { backgroundColor: accent, opacity: canAccept ? 1 : 0.5 }, pressed && canAccept && { transform: [{ scale: 0.98 }] }]}
              accessibilityRole="button"
            >
              {loading ? (
                <ActivityIndicator color={accentFg} />
              ) : (
                <View style={s.btnRow}>
                  <Text style={[s.btnText, { color: accentFg }]}>{updated ? ui.agreeAndContinue : ui.acceptAndContinue}</Text>
                  <Feather name="arrow-right" size={17} color={accentFg} />
                </View>
              )}
            </Pressable>
          ) : (
            <Pressable
              onPress={scrollToEnd}
              style={[s.btn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E9EFEB' }]}
              accessibilityRole="button"
              accessibilityHint="Scrolls to the end of the terms"
            >
              <View style={s.btnRow}>
                <Text style={[s.btnText, { color: ink }]}>{ui.readToEnd}</Text>
                <Feather name="arrow-down" size={16} color={ink} />
              </View>
            </Pressable>
          )}

          {updated && (
            <View style={s.declineRow}>
              <Text style={[s.declineText, { color: muted }]}>{ui.dontAgree}</Text>
              <Pressable onPress={() => authService.logOut().catch(() => undefined)} hitSlop={8} accessibilityRole="button">
                <Text style={[s.declineLink, { color: ink }]}>{ui.signOut}</Text>
              </Pressable>
              <Text style={[s.declineText, { color: muted }]}>·</Text>
              <Pressable onPress={() => Linking.openURL(contactInfo.deleteAccountUrl).catch(() => undefined)} hitSlop={8} accessibilityRole="link">
                <Text style={[s.declineLink, { color: ink }]}>{ui.deleteAccount}</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    />
  );
};

const s = StyleSheet.create({
  agreeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dobRow: { marginBottom: 14 },
  box: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  agreeText: { flex: 1, fontSize: 14, lineHeight: 20 },
  error: { fontSize: 13, fontWeight: '600', marginTop: 10 },
  acceptedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  acceptedText: { fontSize: 13 },
  btn: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  declineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 12 },
  declineText: { fontSize: 13 },
  declineLink: { fontSize: 13, fontWeight: '700' },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btnText: { fontSize: 16, fontWeight: '700' },
});
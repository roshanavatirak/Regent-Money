// src/components/PrivacyPolicyModal.tsx
//
// Privacy policy as a bottom sheet. Text comes from src/constants/legalContent.ts.

import React from 'react';
import { Text, StyleSheet, Pressable } from 'react-native';
import { useTheme, useAuthStore } from '../store';
import { navigationRef } from '../navigation/navigationRef';
import { buildPrivacy } from '../constants/legalContent';
import { useContactInfo } from '../services/contactInfo';
import { LegalDocumentView } from './LegalDocumentView';
import { useLegalLanguageStore } from '../store/legalLanguageStore';
import { legalUi } from '../constants/legal/ui';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

interface PrivacyPolicyModalProps {
  visible: boolean;
  onDismiss: () => void;
}

export const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({ visible, onDismiss }) => {
  const { isDark } = useTheme();
  const contactInfo = useContactInfo();
  const language = useLegalLanguageStore((st) => st.language);
  const doc = React.useMemo(() => buildPrivacy(contactInfo, language), [contactInfo, language]);
  // "Raise a complaint in the app" opens Your data rights, which needs a signed-in account
  const signedIn = useAuthStore((st) => Boolean(st.user?.termsAccepted));
  const openDataRights = signedIn
    ? () => {
        onDismiss();
        if (navigationRef.isReady()) navigationRef.navigate('DataRights');
      }
    : undefined;
  return (
    <LegalDocumentView
      visible={visible}
      doc={doc}
      variant="sheet"
      icon="shield"
      eyebrow={legalUi(language).privacyEyebrow}
      onOpenDataRights={openDataRights}
      onClose={onDismiss}
      footer={() => (
        <Pressable
          onPress={onDismiss}
          style={({ pressed }) => [s.btn, { backgroundColor: isDark ? LIME : FOREST }, pressed && { transform: [{ scale: 0.98 }] }]}
          accessibilityRole="button"
        >
          <Text style={[s.btnText, { color: isDark ? FOREST : LIME }]}>{legalUi(language).done}</Text>
        </Pressable>
      )}
    />
  );
};

const s = StyleSheet.create({
  btn: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 16, fontWeight: '700' },
});
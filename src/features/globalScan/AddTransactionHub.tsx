// What "Add expense" on Home opens: the Add transaction sheet, and for the scan options the
// whole global-scan flow (pick files → read them → review with an account per row → import).

import React, { useState } from 'react';
import { Modal, View, Text, TextInput, Pressable, ActivityIndicator, StyleSheet, Platform } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Font from 'expo-font';
import { useTheme, showGlobalAlert } from '../../store';
import { UploadError, isPasswordRequired } from '../../services/uploadFile';
import { AddTransactionSheet } from './AddTransactionSheet';
import { GlobalReviewModal } from './GlobalReviewModal';
import { MAX_SCAN_FILES, scanGlobal, type GlobalScanKind, type PickedFile, type ScanRowResult } from './globalScanService';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

type Props = {
  visible: boolean;
  onClose: () => void;
  onTypeIt: () => void;
  onSayIt: () => void;
  onLinkAccount: () => void;
};

const READING: Record<GlobalScanKind, (n: number) => string> = {
  screenshot: (n) => (n > 1 ? `Reading ${n} photos` : 'Reading your photo'),
  statement: () => 'Reading your statement',
  diary: () => 'Reading your diary page',
};
const SOURCE: Record<GlobalScanKind, (n: number) => string> = {
  screenshot: (n) => `From ${n} photo${n === 1 ? '' : 's'}`,
  statement: () => 'From your statement',
  diary: () => 'From your diary page',
};

export const AddTransactionHub: React.FC<Props> = ({ visible, onClose, onTypeIt, onSayIt, onLinkAccount }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;

  const [working, setWorking] = useState('');
  const [review, setReview] = useState<{ rows: ScanRowResult[]; label: string; importedFrom: 'image' | 'statement' } | null>(null);
  const [pdf, setPdf] = useState<{ files: PickedFile[]; error: string | null } | null>(null);
  const [password, setPassword] = useState('');

  const run = async (kind: GlobalScanKind, files: PickedFile[], pwd?: string) => {
    setWorking(READING[kind](files.length));
    try {
      const res = await scanGlobal(kind, files, pwd);
      const failed = res.files.filter((f) => !f.ok);
      if (res.rows.length === 0) {
        showGlobalAlert(
          'No transactions found',
          failed[0]?.error || 'We couldn’t find any transactions. Try a clearer screenshot or a different file.',
        );
        return;
      }
      setReview({
        rows: res.rows,
        importedFrom: kind === 'statement' ? 'statement' : 'image',
        label:
          SOURCE[kind](res.files.length - failed.length) +
          (failed.length ? ` (${failed.length} couldn’t be read)` : ''),
      });
    } catch (e: any) {
      if (e instanceof UploadError && isPasswordRequired(e.body)) {
        setPdf({ files, error: pwd ? 'That password didn’t work. Try again.' : null });
        return;
      }
      if (e instanceof UploadError && e.status === 429) {
        showGlobalAlert('Daily scan limit reached', e.message);
        return;
      }
      showGlobalAlert('Couldn’t scan', e?.message || 'Try again in a minute.');
    } finally {
      setWorking('');
    }
  };

  const startScan = async (kind: GlobalScanKind) => {
    onClose();
    // iOS won't open a picker while the sheet is still sliding away
    if (Platform.OS === 'ios') await new Promise((r) => setTimeout(r, 400));
    try {
      if (kind === 'statement') {
        const doc = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
        if (doc.canceled || !doc.assets?.[0]?.uri) return;
        const a = doc.assets[0];
        await run(kind, [{ uri: a.uri, name: a.name, mimeType: a.mimeType, webFile: (a as any).file }]);
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: kind === 'screenshot',
        selectionLimit: kind === 'screenshot' ? MAX_SCAN_FILES : 1,
        quality: 1,
      });
      if (result.canceled || !result.assets?.length) return;
      const assets = result.assets.slice(0, MAX_SCAN_FILES);
      await run(
        kind,
        assets.map((a, i) => ({ uri: a.uri, name: a.fileName || `scan-${i + 1}.jpg`, mimeType: a.mimeType, webFile: (a as any).file })),
      );
    } catch (e: any) {
      showGlobalAlert('Couldn’t open your files', e?.message || 'Try again.');
    }
  };

  const submitPassword = () => {
    const pwd = password.trim();
    if (!pdf) return;
    if (!pwd) return setPdf({ ...pdf, error: 'Enter the PDF password.' });
    const files = pdf.files;
    setPdf(null);
    setPassword('');
    run('statement', files, pwd);
  };

  const ink = colors.text;
  const muted = colors.textSecondary;
  const surface = colors.card;
  const field = isDark ? colors.border : '#DCE5E0';
  const accent = isDark ? LIME : FOREST;
  const accentFg = isDark ? FOREST : LIME;
  const red = isDark ? '#FFA8A8' : '#C92A2A';

  return (
    <>
      <AddTransactionSheet
        visible={visible}
        onClose={onClose}
        onTypeIt={() => {
          onClose();
          onTypeIt();
        }}
        onSayIt={() => {
          onClose();
          onSayIt();
        }}
        onScan={startScan}
      />

      <Modal visible={!!working} transparent animationType="fade" statusBarTranslucent>
        <Animated.View entering={FadeIn.duration(200)} style={s.workingOverlay}>
          <View style={[s.workingCard, { backgroundColor: surface }]}>
            <ActivityIndicator size="large" color={accent} />
            <Text style={[s.workingText, { color: ink }]}>{working}</Text>
            <Text style={[s.workingSub, { color: muted }]}>Finding the account for each one</Text>
          </View>
        </Animated.View>
      </Modal>

      <Modal visible={!!pdf} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setPdf(null)}>
        <View style={s.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPdf(null)} accessibilityLabel="Close" />
          <KeyboardAvoidingView behavior="padding" style={{ width: '100%' }}>
            <View style={[s.sheet, { backgroundColor: surface, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
              <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#D5DED9' }]} />
              <Text style={[s.sheetTitle, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}>This statement is locked</Text>
              <Text style={[s.sheetSub, { color: muted }]}>Enter its PDF password. It’s used once to open the file and never saved.</Text>
              <View style={[s.input, { borderColor: pdf?.error ? red : field }]}>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="PDF password"
                  placeholderTextColor={muted}
                  secureTextEntry
                  autoFocus
                  autoCapitalize="none"
                  onSubmitEditing={submitPassword}
                  style={[s.inputText, { color: ink }]}
                  accessibilityLabel="PDF password"
                />
              </View>
              {!!pdf?.error && <Text style={[s.error, { color: red }]}>{pdf.error}</Text>}
              <Pressable onPress={submitPassword} style={[s.cta, { backgroundColor: accent }]} accessibilityRole="button">
                <Text style={[s.ctaText, { color: accentFg }]}>Open statement</Text>
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {review && (
        <GlobalReviewModal
          visible
          rows={review.rows}
          sourceLabel={review.label}
          importedFrom={review.importedFrom}
          onClose={() => setReview(null)}
          onLinkAccount={() => {
            setReview(null);
            onLinkAccount();
          }}
        />
      )}
    </>
  );
};

const s = StyleSheet.create({
  workingOverlay: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', alignItems: 'center', justifyContent: 'center', padding: 32 },
  workingCard: { borderRadius: 24, paddingVertical: 28, paddingHorizontal: 24, alignItems: 'center', minWidth: 240 },
  workingText: { fontSize: 15, fontWeight: '600', marginTop: 14, textAlign: 'center' },
  workingSub: { fontSize: 13, marginTop: 4, textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center' },
  sheetTitle: { fontSize: 22, letterSpacing: -0.4, marginTop: 18 },
  sheetSub: { fontSize: 14, marginTop: 4 },
  input: { height: 52, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, justifyContent: 'center', marginTop: 16 },
  inputText: { fontSize: 15, paddingVertical: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  error: { fontSize: 13, fontWeight: '600', marginTop: 8 },
  cta: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  ctaText: { fontSize: 16, fontWeight: '700' },
});

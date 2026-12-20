// Pick the account a scanned row belongs to (or a transfer side). Same sheet as the
// "Pay from" picker in ManualTransactionScreen, plus: why an account is suggested,
// "Always use this for <merchant>", and "Not mine — skip".

import React, { useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { ToggleSquash } from '../../components/ToggleSquash';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { useTheme } from '../../store';
import type { BankProfileType } from '../../store';
import { BankIcon } from '../../components/BankIcon';
import { getBankCode } from '../../constants/bankBrand';
import { isCashProfile } from '../../services/cashService';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

type Props = {
  visible: boolean;
  title: string;
  subtitle: string;
  accounts: BankProfileType[];
  selectedId: string | null;
  /** Shown under the suggested account. */
  suggestedId?: string | null;
  suggestedReason?: string;
  /** Offer "Always use this for <merchant>" (ordinary rows only). */
  rememberFor?: string;
  /** Leave out this account (the other side of a transfer). */
  excludeId?: string | null;
  onPick: (id: string, remember: boolean) => void;
  onSkip?: () => void;
  /** Offer a button that clears the pick (e.g. "Not set"). */
  onClear?: () => void;
  clearLabel?: string;
  onLinkAccount?: () => void;
  onClose: () => void;
};

export const AccountPickerSheet: React.FC<Props> = ({
  visible,
  title,
  subtitle,
  accounts,
  selectedId,
  suggestedId,
  suggestedReason,
  rememberFor,
  excludeId,
  onPick,
  onSkip,
  onClear,
  clearLabel = 'Clear',
  onLinkAccount,
  onClose,
}) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  // Mounted fresh for each pick, so this always starts off
  const [remember, setRemember] = useState(false);

  const ink = colors.text;
  const muted = colors.textSecondary;
  const surface = colors.card;
  const line = isDark ? colors.border : '#DCE5E0';
  const accent = isDark ? LIME : FOREST;
  const green = isDark ? LIME : '#0B6B3A';
  const list = accounts.filter((a) => a.id !== excludeId);

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { backgroundColor: surface, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={[s.grabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#D5DED9' }]} />
          <Text style={[s.title, { color: ink, fontFamily: display, fontWeight: display ? undefined : '800' }]}>{title}</Text>
          <Text style={[s.sub, { color: muted }]}>{subtitle}</Text>

          <ScrollView style={{ maxHeight: 360, marginTop: 8 }}>
            {list.map((b, i) => {
              const selected = b.id === selectedId;
              const cash = isCashProfile(b);
              return (
                <Pressable
                  key={b.id}
                  onPress={() => onPick(b.id, remember)}
                  style={[s.bankRow, i < list.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <BankIcon code={cash ? 'CASH' : getBankCode(b.bankName)} name={b.bankName} size={38} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[s.bankRowName, { color: ink }]} numberOfLines={1}>{cash ? 'Cash' : b.bankName}</Text>
                    <Text style={[s.bankRowSub, { color: muted }]}>
                      {cash ? 'Cash in hand' : `${b.accountType || 'Savings'} ending ${b.accountNumberSuffix}`}
                    </Text>
                    {b.id === suggestedId && !!suggestedReason && (
                      <Text style={[s.reason, { color: green }]} numberOfLines={2}>{suggestedReason}</Text>
                    )}
                  </View>
                  <Text style={[s.bankRowBal, { color: ink }]}>{inr(Number(b.currentBalance) || 0)}</Text>
                  <View style={[s.radio, { borderColor: selected ? accent : line }]}>
                    {selected && <View style={[s.radioDot, { backgroundColor: accent }]} />}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          {!!rememberFor && (
            <View style={[s.remember, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4' }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.rememberTitle, { color: ink }]} numberOfLines={1}>Always use this for {rememberFor}</Text>
                <Text style={[s.rememberSub, { color: muted }]}>Next scans pick it for you</Text>
              </View>
              <ToggleSquash
                value={remember}
                onValueChange={setRemember}
                accessibilityLabel={`Always use this account for ${rememberFor}`}
              />
            </View>
          )}

          <View style={s.actions}>
            {onSkip && (
              <Pressable onPress={onSkip} style={[s.dashed, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]} accessibilityRole="button">
                <Text style={[s.dashedText, { color: accent }]}>Not mine — skip</Text>
              </Pressable>
            )}
            {onClear && (
              <Pressable onPress={onClear} style={[s.dashed, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]} accessibilityRole="button">
                <Text style={[s.dashedText, { color: accent }]}>{clearLabel}</Text>
              </Pressable>
            )}
            {onLinkAccount && (
              <Pressable onPress={onLinkAccount} style={[s.dashed, { borderColor: isDark ? 'rgba(255,255,255,0.3)' : '#9DB2A7' }]} accessibilityRole="button">
                <Feather name="plus" size={15} color={accent} />
                <Text style={[s.dashedText, { color: accent }]}>Link another account</Text>
              </Pressable>
            )}
          </View>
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
  sub: { fontSize: 14, marginTop: 4 },
  bankRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  bankRowName: { fontSize: 15, fontWeight: '600' },
  bankRowSub: { fontSize: 12, marginTop: 2 },
  reason: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  bankRowBal: { fontSize: 14, fontWeight: '700' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  remember: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16 },
  rememberTitle: { fontSize: 14, fontWeight: '600' },
  rememberSub: { fontSize: 12, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  dashed: { flex: 1, height: 48, borderRadius: 24, borderWidth: 1.5, borderStyle: 'dashed', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  dashedText: { fontSize: 14, fontWeight: '600' },
});

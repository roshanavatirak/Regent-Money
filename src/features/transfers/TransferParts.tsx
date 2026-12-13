// Self transfer screen parts (canvas: Transfer detail, Delete a transfer, Account list rows):
// the route chips "SBI •• 4020 → BoB •• 6002", the Other side row and the delete sheet.

import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { BankIcon } from '../../components/BankIcon';
import { getBankCode } from '../../constants/bankBrand';
import { chipLabel, type ChipAccount } from './selfTransfer';

export { chipLabel, shortBankName, type ChipAccount } from './selfTransfer';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

interface Palette {
  ink: string;
  muted: string;
  chip: string;
  line: string;
  isDark: boolean;
}

function AccountChip({
  account,
  dashed,
  onPress,
  p,
}: {
  account: ChipAccount;
  /** The other side: shown, not changed here. */
  dashed?: boolean;
  onPress?: () => void;
  p: Palette;
}) {
  const body = (
    <>
      <BankIcon code={getBankCode(account.bankName)} name={account.bankName} size={26} />
      <Text style={[s.chipText, { color: dashed ? p.muted : p.ink }]} numberOfLines={1}>
        {chipLabel(account)}
      </Text>
      {onPress ? <Feather name="chevron-down" size={12} color={p.muted} style={{ marginLeft: 2 }} /> : null}
    </>
  );
  const style = [
    s.chip,
    dashed
      ? { backgroundColor: p.isDark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.55)', borderWidth: 1, borderStyle: 'dashed' as const, borderColor: p.isDark ? p.line : '#B5CEC1' }
      : { backgroundColor: p.chip },
  ];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [...style, pressed && { opacity: 0.75 }]}
      accessibilityRole="button"
      accessibilityLabel={`Account ${chipLabel(account)}. Tap to change`}
    >
      {body}
    </Pressable>
  );
}

/**
 * Where the money went: from → to. This side's chip can be tapped to change its account; the
 * other side's is dashed. With the other account unknown, a "Link account" chip takes its place.
 */
export function TransferRoute({
  own,
  other,
  direction,
  onOwnPress,
  onLinkPress,
  p,
}: {
  own: ChipAccount | null;
  other: ChipAccount | null;
  /** 'out' = money left `own`; 'in' = money arrived in `own`. */
  direction: 'out' | 'in';
  onOwnPress: () => void;
  onLinkPress: () => void;
  p: Palette;
}) {
  const accent = direction === 'in' ? (p.isDark ? LIME : '#0B6B3A') : p.isDark ? '#FFA8A8' : '#B42318';
  const ownChip = own ? (
    <AccountChip account={own} onPress={onOwnPress} p={p} />
  ) : (
    <Pressable onPress={onOwnPress} style={[s.chip, { backgroundColor: p.chip, paddingLeft: 12 }]} accessibilityRole="button">
      <Text style={[s.chipText, { color: p.ink }]}>Pick account</Text>
    </Pressable>
  );
  const otherChip = other ? (
    <AccountChip account={other} dashed p={p} />
  ) : (
    <Pressable
      onPress={onLinkPress}
      hitSlop={8}
      style={({ pressed }) => [s.chip, s.linkChip, { backgroundColor: p.isDark ? LIME : FOREST }, pressed && { opacity: 0.8 }]}
      accessibilityRole="button"
      accessibilityLabel="Link account"
    >
      <Feather name="link-2" size={13} color={p.isDark ? FOREST : LIME} />
      <Text style={[s.chipText, { color: p.isDark ? FOREST : LIME }]}>Link account</Text>
    </Pressable>
  );
  return (
    <View style={s.route}>
      {direction === 'in' ? otherChip : ownChip}
      <Feather name="arrow-right" size={18} color={accent} />
      {direction === 'in' ? ownChip : otherChip}
    </View>
  );
}

/** "Other side" row in the details card; opens that entry. */
export function OtherSideRow({
  account,
  direction,
  amountText,
  when,
  onPress,
  p,
}: {
  account: ChipAccount | null;
  /** Direction of the OTHER side. */
  direction: 'out' | 'in';
  amountText: string;
  when: string;
  onPress: () => void;
  p: Palette;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.row, { borderBottomColor: p.line, borderBottomWidth: StyleSheet.hairlineWidth }, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={`Other side: ${direction === 'out' ? 'money out' : 'money in'}, ${chipLabel(account)}. Open`}
    >
      {account ? (
        <BankIcon code={getBankCode(account.bankName)} name={account.bankName} size={38} />
      ) : (
        <View style={[s.iconBox, { backgroundColor: p.isDark ? 'rgba(255,255,255,0.06)' : '#F3F6F4' }]}>
          <Feather name="repeat" size={16} color={p.muted} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.rowLabel, { color: p.muted }]}>Other side</Text>
        <Text style={[s.rowValue, { color: p.ink }]} numberOfLines={1}>
          {direction === 'out' ? 'Money out' : 'Money in'}
          {account ? ` · ${chipLabel(account)}` : ''}
        </Text>
        <Text style={[s.rowSub, { color: p.muted }]} numberOfLines={1}>
          {amountText} · {when}
        </Text>
      </View>
      <Feather name="chevron-right" size={16} color={p.muted} />
    </Pressable>
  );
}

/** List row icon for a transfer: the OTHER bank's logo with a small transfer badge. */
export function TransferRowIcon({ account, size = 40, ringColor }: { account: ChipAccount; size?: number; ringColor: string }) {
  return (
    <View style={{ width: size, height: size }}>
      <BankIcon code={getBankCode(account.bankName)} name={account.bankName} size={size} />
      <View style={[s.badge, { borderColor: ringColor }]}>
        <Feather name="repeat" size={10} color={LIME} />
      </View>
    </View>
  );
}

/** Amber "Link account" chip on a Self transfer row whose other account isn't known. */
export function LinkAccountChip({ onPress, isDark }: { onPress: () => void; isDark: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        s.smallChip,
        {
          backgroundColor: isDark ? 'rgba(234, 179, 8, 0.15)' : '#FEF3C7',
          borderColor: isDark ? 'rgba(234, 179, 8, 0.4)' : '#FDE68A',
        },
        pressed && { opacity: 0.75 },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Link account"
    >
      <Text style={[s.smallChipText, { color: isDark ? '#FEF08A' : '#B45309' }]}>Link account</Text>
    </Pressable>
  );
}

/** One tap: the account the money went to (or came from). */
export function AccountPickerSheet({
  visible,
  title,
  accounts,
  onPick,
  onClose,
  p,
  cardBg,
}: {
  visible: boolean;
  title: string;
  accounts: ChipAccount[];
  onPick: (accountId: string) => void;
  onClose: () => void;
  p: Palette;
  cardBg: string;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={[s.sheet, { backgroundColor: cardBg, alignItems: 'stretch' }]} onPress={(e) => e.stopPropagation()}>
          <View style={[s.handle, { alignSelf: 'center', backgroundColor: p.isDark ? 'rgba(255,255,255,0.2)' : '#C9D4CE' }]} />
          <Text style={[s.pickTitle, { color: p.ink }]}>{title}</Text>
          {accounts.map((a) => (
            <Pressable
              key={a.id}
              onPress={() => onPick(a.id)}
              style={({ pressed }) => [s.pickRow, { borderColor: p.line, backgroundColor: p.chip }, pressed && { opacity: 0.75 }]}
              accessibilityRole="button"
            >
              <BankIcon code={getBankCode(a.bankName)} name={a.bankName} size={36} />
              <Text style={[s.pickText, { color: p.ink }]} numberOfLines={1}>
                {a.bankName}
                {a.accountNumberSuffix ? ` ••${a.accountNumberSuffix}` : ''}
              </Text>
              <Feather name="chevron-right" size={16} color={p.muted} />
            </Pressable>
          ))}
          <Pressable onPress={onClose} style={[s.cancel, { alignSelf: 'center' }]} accessibilityRole="button">
            <Text style={[s.cancelText, { color: p.muted }]}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** "Delete this transfer?": both sides, only this one, or cancel. */
export function DeleteTransferSheet({
  visible,
  from,
  to,
  detail,
  onBoth,
  onThis,
  onClose,
  p,
  cardBg,
  titleFont,
}: {
  /** Bricolage Grotesque when loaded (the screen's display font). */
  titleFont?: string;
  visible: boolean;
  from: ChipAccount | null;
  to: ChipAccount | null;
  detail: string;
  onBoth: () => void;
  onThis: () => void;
  onClose: () => void;
  p: Palette;
  cardBg: string;
}) {
  const red = p.isDark ? '#FF8A80' : '#B42318';
  const plain = (a: ChipAccount | null) =>
    a ? (
      <View style={[s.chip, { backgroundColor: p.chip, borderWidth: 1, borderColor: p.line }]}>
        <BankIcon code={getBankCode(a.bankName)} name={a.bankName} size={26} />
        <Text style={[s.chipText, { color: p.ink }]} numberOfLines={1}>{chipLabel(a)}</Text>
      </View>
    ) : null;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={[s.sheet, { backgroundColor: cardBg }]} onPress={(e) => e.stopPropagation()}>
          <View style={[s.handle, { backgroundColor: p.isDark ? 'rgba(255,255,255,0.2)' : '#C9D4CE' }]} />
          <View style={[s.trash, { backgroundColor: p.isDark ? 'rgba(255,138,128,0.14)' : '#FFEFEA' }]}>
            <Feather name="trash-2" size={24} color={red} />
          </View>
          <Text style={[s.title, { color: p.ink }, titleFont ? { fontFamily: titleFont, fontWeight: undefined } : null]}>
            Delete this transfer?
          </Text>
          <View style={s.route}>
            {plain(from)}
            <Feather name="arrow-right" size={18} color={p.muted} />
            {plain(to)}
          </View>
          <Text style={[s.detail, { color: p.muted }]}>{detail}</Text>
          <Pressable
            onPress={onBoth}
            style={({ pressed }) => [s.btn, { backgroundColor: red, marginTop: 26 }, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <Text style={[s.btnText, { color: '#FFFFFF' }]}>Delete both sides</Text>
          </Pressable>
          <Pressable
            onPress={onThis}
            style={({ pressed }) => [s.btn, { backgroundColor: p.chip, borderWidth: 1, borderColor: p.line, marginTop: 10 }, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <Text style={[s.btnText, { color: p.ink }]}>Only this side</Text>
          </Pressable>
          <Pressable onPress={onClose} style={s.cancel} accessibilityRole="button">
            <Text style={[s.cancelText, { color: p.muted }]}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  route: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingLeft: 4, paddingRight: 12, borderRadius: 17, maxWidth: 170 },
  linkChip: { paddingLeft: 12 },
  chipText: { fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
  iconBox: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { fontSize: 12 },
  rowValue: { fontSize: 15, fontWeight: '700', marginTop: 1 },
  rowSub: { fontSize: 12, marginTop: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 28, alignItems: 'center' },
  handle: { width: 40, height: 5, borderRadius: 3 },
  trash: { marginTop: 24, width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: 16, fontSize: 24, fontWeight: '800', letterSpacing: -0.4, textAlign: 'center' },
  detail: { fontSize: 14, marginTop: 10 },
  btn: { width: '100%', height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 16, fontWeight: '700' },
  cancel: { marginTop: 6, height: 44, paddingHorizontal: 20, justifyContent: 'center' },
  cancelText: { fontSize: 15, fontWeight: '600' },
  badge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    backgroundColor: FOREST,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallChip: { marginTop: 4, height: 26, paddingHorizontal: 10, borderRadius: 13, borderWidth: 1, justifyContent: 'center' },
  smallChipText: { fontSize: 12, fontWeight: '700' },
  pickTitle: { fontSize: 21, fontWeight: '700', letterSpacing: -0.3, marginTop: 14, marginBottom: 12 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, borderWidth: 1, marginBottom: 8 },
  pickText: { flex: 1, fontSize: 15, fontWeight: '600' },
});

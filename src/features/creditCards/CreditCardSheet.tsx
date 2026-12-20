// Add a credit card, or change one (removing is in the card's options) (design "1 · Live card preview", canvas
// "Regent Money – Credit cards on Money tab"). A card at the top shows what is being added and
// fills in as the user types, in the issuer's colours; below it are the top issuers and Other, which
// asks who issued it. Every card has its own name, so two cards from one bank can be told apart.
// Built on KeyboardSheetModal because it has text fields (scripts/check-keyboard-safety.mjs).

import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { KeyboardSheetModal } from '../../components/KeyboardSheetModal';
import { BankIcon, hasBankLogo } from '../../components/BankIcon';
import { ALL_BANKS_SORTED, bankBrandColor, getBankCode } from '../../constants/bankBrand';
import { BankProfileType, useTheme } from '../../store';
import { creditCardService } from './creditCardService';
import { cleanDueDay, owedOn } from './creditCardLogic';
import { CreditCardPreview, cardPalette } from './CreditCardPreview';
import { ISSUERS, issuerFor, sameName, shortFor } from './issuers';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

/** Shown as tiles, two rows of five with Other last. Any other bank is under Other or All banks. */
const TOP_ISSUERS = ['HDFC', 'SBI Card', 'ICICI', 'Axis', 'Kotak', 'Amex', 'IDFC First', 'IndusInd', 'RBL'].flatMap((short) =>
  ISSUERS.filter((i) => i.short === short),
);
const isTopIssuer = (name: string) => TOP_ISSUERS.some((i) => sameName(i.name, name));
/** The card's colour: the issuer's, else the bank's brand colour. */
export const colorFor = (name: string) => issuerFor(name)?.color ?? bankBrandColor(name);

/** "Add HDFC card", "Add SBI Card", "Add OneCard" (never "card card"). */
const addLabel = (short: string) => (/card$/i.test(short) ? `Add ${short}` : `Add ${short} card`);
const initials = (name: string) =>
  name
    .replace(/\b(bank|ltd|limited|of|the)\b/gi, '')
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
    .toUpperCase() || '₹';

/** The bank's logo, or its initials on its colour when the app has no logo for it (Amex, HSBC…). */
export function IssuerLogo({ name, size }: { name: string; size: number }) {
  const code = getBankCode(name);
  if (hasBankLogo(code, name)) return <BankIcon code={code} name={name} size={size} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: colorFor(name), alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#FFFFFF', fontSize: Math.round(size * 0.34), fontWeight: '800' }}>{initials(name)}</Text>
    </View>
  );
}

const num = (s: string) => {
  const n = parseFloat(s.replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) ? n : NaN;
};
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const ordinal = (d: number) => {
  const s = d % 100 >= 11 && d % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[d % 10] || 'th';
  return `${d}${s}`;
};

export function CreditCardSheet({
  visible,
  card,
  onClose,
}: {
  visible: boolean;
  /** The card to change; none to add a new one. */
  card?: BankProfileType | null;
  onClose: () => void;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [bankName, setBankName] = useState('');
  /** Other is chosen: the issuer's name is typed. */
  const [other, setOther] = useState(false);
  /** The card's own name ("Regalia Gold"). Required. */
  const [cardName, setCardName] = useState('');
  const [last4, setLast4] = useState('');
  const [owed, setOwed] = useState('');
  const [limit, setLimit] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Showing the full, searchable list of banks instead of the form. */
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!visible) return;
    const name = card?.bankName ?? ISSUERS[0].name;
    setBankName(name);
    setOther(!isTopIssuer(name));
    setCardName(card?.cardName ?? '');
    setLast4(card?.accountNumberSuffix ?? '');
    setOwed(card ? String(owedOn(card) || '') : '');
    setLimit(card?.creditLimit ? String(card.creditLimit) : '');
    setDueDay(card?.billDueDay ? String(card.billDueDay) : '');
    setError('');
    setBusy(false);
    setPicking(false);
    setQuery('');
  }, [visible, card]);

  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const heading = { fontFamily: display, fontWeight: display ? undefined : ('800' as const) };
  const ink = colors.text;
  const muted = colors.textSecondary;
  const line = isDark ? colors.border : '#E1E9E4';
  const tileBg = isDark ? colors.background : '#FFFFFF';
  const sheetBg = isDark ? colors.card : '#F3F6F4';

  const pick = (name: string) => {
    setBankName(name);
    setOther(!isTopIssuer(name));
    setError('');
    setPicking(false);
  };

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const names = [...ISSUERS.map((i) => i.name), ...ALL_BANKS_SORTED.map((b) => b.name)];
    const unique = names.filter((n, i) => names.findIndex((m) => sameName(m, n)) === i);
    return (q ? unique.filter((n) => n.toLowerCase().includes(q)) : unique).slice(0, 60);
  }, [query]);

  const owedN = owed.trim() === '' ? 0 : num(owed);
  const limitN = limit.trim() === '' ? null : num(limit);
  const day = cleanDueDay(dueDay);
  const short = shortFor(bankName);
  const palette = useMemo(
    () => cardPalette(other ? '' : short, bankName.trim() ? colorFor(bankName) : null),
    [other, short, bankName],
  );
  const ready = !!bankName.trim() && !!cardName.trim();

  const save = async () => {
    if (!bankName.trim()) return setError('Enter who issued the card.');
    if (!cardName.trim()) return setError('Enter the card name.');
    if (last4 && !/^\d{4}$/.test(last4)) return setError('Last 4 digits should be 4 numbers.');
    if (!Number.isFinite(owedN) || owedN < 0) return setError('Enter what you owe on the card, or 0.');
    if (limitN !== null && (!Number.isFinite(limitN) || limitN <= 0)) return setError('Enter the card limit, or leave it empty.');
    if (dueDay.trim() && !day) return setError('Bill due day should be a date from 1 to 31.');
    setBusy(true);
    setError('');
    try {
      await creditCardService.save({ bankName, cardName, last4, owed: owedN, creditLimit: limitN, billDueDay: day }, card?.id);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Could not save the card. Try again.');
      setBusy(false);
    }
  };

  const tile = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    opts: { placeholder: string; prefix?: string; suffix?: string; maxLength?: number; spaced?: boolean },
  ) => (
    <View style={[s.tile, { backgroundColor: tileBg, borderColor: line }]}>
      <Text style={[s.tileLabel, { color: muted }]}>{label}</Text>
      <View style={s.tileRow}>
        {opts.prefix && value ? <Text style={[s.tileValue, { color: ink }]}>{opts.prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={opts.placeholder}
          placeholderTextColor={isDark ? '#5E7468' : '#9DB5A8'}
          keyboardType="number-pad"
          maxLength={opts.maxLength}
          editable={!busy}
          accessibilityLabel={label}
          style={[s.tileValue, s.tileInput, { color: ink }, opts.spaced && { letterSpacing: 2 }]}
        />
        {opts.suffix && value ? <Text style={[s.tileSuffix, { color: muted }]}>{opts.suffix}</Text> : null}
      </View>
    </View>
  );

  const issuerTile = (label: string, on: boolean, onPress: () => void, logo: React.ReactNode) => (
    <Pressable
      key={label}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      style={s.issuer}
    >
      <View style={[s.issuerLogo, { backgroundColor: tileBg, borderColor: on ? (isDark ? LIME : FOREST) : line, borderWidth: on ? 3 : 1 }]}>{logo}</View>
      <Text style={[s.issuerName, { color: on ? ink : muted, fontWeight: on ? '800' : '600' }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );

  const preview = (
    <CreditCardPreview
      palette={palette}
      logo={<IssuerLogo name={bankName} size={26} />}
      bankLabel={short || 'Your card'}
      cardName={cardName}
      last4={last4}
      facts={[
        { label: 'YOU OWE', value: Number.isFinite(owedN) ? inr(owedN) : '—' },
        { label: 'LIMIT', value: limitN && Number.isFinite(limitN) ? inr(limitN) : '—' },
        { label: 'BILL DUE', value: day ? ordinal(day) : '—' },
      ]}
    />
  );

  const picker = (
    <View>
      <View style={s.pickHead}>
        <Pressable onPress={() => setPicking(false)} accessibilityRole="button" accessibilityLabel="Back to card" style={[s.iconBtn, { borderColor: line, backgroundColor: tileBg }]}>
          <Feather name="chevron-left" size={20} color={ink} />
        </Pressable>
        <Text style={[s.title, heading, { color: ink, flex: 1 }]}>Who issued it?</Text>
      </View>
      <View style={[s.search, { backgroundColor: tileBg, borderColor: line }]}>
        <Feather name="search" size={18} color={muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search banks and card issuers"
          placeholderTextColor={muted}
          autoFocus
          accessibilityLabel="Search banks and card issuers"
          style={[s.searchInput, { color: ink }]}
        />
      </View>
      {matches.map((name, i) => (
        <Pressable
          key={name}
          onPress={() => pick(name)}
          accessibilityRole="button"
          style={({ pressed }) => [s.pickRow, i > 0 && { borderTopWidth: 1, borderTopColor: line }, pressed && { opacity: 0.6 }]}
        >
          <IssuerLogo name={name} size={32} />
          <Text style={[s.pickName, { color: ink }]} numberOfLines={1}>{name}</Text>
          {sameName(name, bankName) ? <Feather name="check" size={18} color={isDark ? LIME : FOREST} /> : null}
        </Pressable>
      ))}
      {query.trim() && matches.length === 0 ? (
        <Pressable
          onPress={() => pick(query.trim())}
          accessibilityRole="button"
          style={s.pickRow}
        >
          <Feather name="plus-circle" size={22} color={isDark ? LIME : FOREST} />
          <Text style={[s.pickName, { color: ink }]} numberOfLines={1}>Use “{query.trim()}”</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const form = (
    <View>
      <View style={s.pickHead}>
        <Text style={[s.title, heading, { color: ink, flex: 1 }]}>{card ? 'Edit card' : 'Add credit card'}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={[s.iconBtn, { borderColor: line, backgroundColor: tileBg }]}>
          <Feather name="x" size={18} color={ink} />
        </Pressable>
      </View>

      {preview}

      <View style={s.rowHead}>
        <Text style={[s.rowTitle, { color: ink }]}>Who issued it?</Text>
        <Pressable onPress={() => setPicking(true)} accessibilityRole="button" hitSlop={10}>
          <Text style={[s.link, { color: isDark ? LIME : FOREST }]}>All banks</Text>
        </Pressable>
      </View>
      <View style={s.issuers}>
        {TOP_ISSUERS.map((i) => issuerTile(i.short, !other && sameName(i.name, bankName), () => pick(i.name), <IssuerLogo name={i.name} size={30} />))}
        {issuerTile(
          'Other',
          other,
          () => {
            if (!other) pick('');
          },
          <Feather name="more-horizontal" size={24} color={other ? ink : muted} />,
        )}
      </View>

      {other ? (
        <View style={[s.tile, s.nameTile, { backgroundColor: tileBg, borderColor: line }]}>
          <Text style={[s.tileLabel, { color: muted }]}>Issued by</Text>
          <View style={s.tileRow}>
            <TextInput
              value={bankName}
              onChangeText={setBankName}
              placeholder="e.g. OneCard"
              placeholderTextColor={isDark ? '#5E7468' : '#9DB5A8'}
              autoFocus={!bankName}
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={40}
              editable={!busy}
              accessibilityLabel="Issued by"
              style={[s.tileValue, s.tileInput, { color: ink }]}
            />
          </View>
        </View>
      ) : null}

      <View style={[s.tile, s.nameTile, { backgroundColor: tileBg, borderColor: line }]}>
        <Text style={[s.tileLabel, { color: muted }]}>Card name</Text>
        <View style={s.tileRow}>
          <TextInput
            value={cardName}
            onChangeText={setCardName}
            placeholder="e.g. Regalia Gold"
            placeholderTextColor={isDark ? '#5E7468' : '#9DB5A8'}
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={40}
            editable={!busy}
            accessibilityLabel="Card name"
            style={[s.tileValue, s.tileInput, { color: ink }]}
          />
        </View>
      </View>

      <View style={s.grid}>
        {tile('Last 4 digits', last4, (v) => setLast4(v.replace(/\D/g, '')), { placeholder: '1234', maxLength: 4, spaced: true })}
        {tile('Bill due on', dueDay, (v) => setDueDay(v.replace(/\D/g, '')), { placeholder: 'Day, e.g. 18', maxLength: 2, suffix: day ? `${ordinal(day).replace(/^\d+/, '')} monthly` : undefined })}
        {tile('You owe now', owed, setOwed, { placeholder: '₹0', prefix: '₹' })}
        {tile('Card limit', limit, setLimit, { placeholder: 'Optional', prefix: '₹' })}
      </View>

      {day ? (
        <View style={s.remind}>
          <Feather name="bell" size={14} color={isDark ? LIME : FOREST} />
          <Text style={[s.remindText, { color: muted }]}>We'll remind you 3 days before the {ordinal(day)}</Text>
        </View>
      ) : null}

      {error ? <Text style={[s.error, { color: isDark ? '#FF9F87' : '#B23A17' }]}>{error}</Text> : null}

      <Pressable
        onPress={save}
        disabled={busy || !ready}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || !ready }}
        style={({ pressed }) => [s.save, { backgroundColor: FOREST, opacity: !ready ? 0.4 : pressed || busy ? 0.85 : 1 }]}
      >
        {busy ? (
          <ActivityIndicator color={LIME} />
        ) : (
          <Text style={[s.saveText, { color: LIME }]} numberOfLines={1}>{card ? 'Save' : addLabel(short || 'credit')}</Text>
        )}
      </Pressable>
    </View>
  );

  return (
    <KeyboardSheetModal visible={visible} onClose={() => (picking ? setPicking(false) : onClose())} dismissable={!busy}>
      <View style={[s.sheet, { backgroundColor: sheetBg, paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
        <View style={[s.grabber, { backgroundColor: line }]} />
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {picking ? picker : form}
        </ScrollView>
      </View>
    </KeyboardSheetModal>
  );
}

const s = StyleSheet.create({
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16, paddingTop: 10, maxHeight: '94%' },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 12 },
  pickHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  title: { fontSize: 22, letterSpacing: -0.3 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },

  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18 },
  rowTitle: { fontSize: 13.5, fontWeight: '800' },
  link: { fontSize: 13, fontWeight: '700' },
  issuers: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, paddingTop: 10 },
  issuer: { width: '20%', alignItems: 'center', gap: 5 },
  issuerLogo: { width: 54, height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  issuerName: { fontSize: 11, maxWidth: 60 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  tile: { width: '48.5%', flexGrow: 1, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  nameTile: { width: '100%', marginTop: 16 },
  tileLabel: { fontSize: 11.5, fontWeight: '700' },
  tileRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  tileValue: { fontSize: 18, fontWeight: '800' },
  tileInput: { flex: 1, paddingVertical: 0, minHeight: 28 },
  tileSuffix: { fontSize: 12, fontWeight: '600', marginLeft: 4 },

  remind: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  remindText: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  error: { fontSize: 13, fontWeight: '600', marginTop: 12 },
  save: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginTop: 18, paddingHorizontal: 20 },
  saveText: { fontSize: 16, fontWeight: '800' },

  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: 24, borderWidth: 1, paddingHorizontal: 14, marginBottom: 6 },
  searchInput: { flex: 1, fontSize: 15, fontWeight: '600', paddingVertical: 0 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  pickName: { flex: 1, fontSize: 15, fontWeight: '600' },
});

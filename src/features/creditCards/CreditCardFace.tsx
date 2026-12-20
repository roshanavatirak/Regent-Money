// One card on the Credit cards screen, drawn like the real card (canvas "Credit card list, 3 premium
// designs", B · Real card faces): the issuer's gradient, chip, last 4 digits, the card's name, what
// is owed and how much of the limit is used. Tapping it opens the card's transactions.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { BankProfileType } from '../../store';
import { CardGradient, cardPalette } from './CreditCardPreview';
import { IssuerLogo, colorFor } from './CreditCardSheet';
import { cardLabel, cardNameCore, cleanDueDay, nextDueDate, owedOn } from './creditCardLogic';
import { shortFor } from './issuers';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const dayMonth = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export function CreditCardFace({ card, display, onPress }: { card: BankProfileType; display?: string; onPress: () => void }) {
  const short = shortFor(card.bankName) || card.bankName;
  const palette = cardPalette(short, colorFor(card.bankName));
  const owed = owedOn(card);
  const limit = Number(card.creditLimit) > 0 ? Number(card.creditLimit) : 0;
  const used = limit ? Math.min(100, Math.round((owed / limit) * 100)) : null;
  const day = cleanDueDay(card.billDueDay);
  const name = cardNameCore(card);
  const last4 = (card.accountNumberSuffix || '').padEnd(4, '•');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${cardLabel(card)}${card.accountNumberSuffix ? ` ending ${card.accountNumberSuffix}` : ''}, you owe ${inr(owed)}${day ? `, due ${dayMonth(nextDueDate(day))}` : ''}. Open`}
      style={({ pressed }) => [s.shadow, { shadowColor: palette.stops[1] }, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      <View style={s.card}>
        <CardGradient palette={palette} />

        <View style={s.top}>
          <View style={s.logo}>
            <IssuerLogo name={card.bankName} size={26} />
          </View>
          <Text style={s.bank} numberOfLines={1}>{short}</Text>
          {day ? (
            <View style={[s.pill, { backgroundColor: LIME }]}>
              <Text style={[s.pillText, { color: FOREST }]}>Due {dayMonth(nextDueDate(day))}</Text>
            </View>
          ) : (
            <View style={s.pill}>
              <Text style={s.pillText}>No due date</Text>
            </View>
          )}
        </View>

        <View style={s.chipRow}>
          <LinearGradient colors={['#F4E3A1', '#C9A44C', '#EBD385'] as const} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.chip} />
          <MaterialCommunityIcons name="contactless-payment" size={22} color="rgba(255,255,255,0.85)" />
        </View>

        <Text style={s.number}>•••• •••• •••• {last4}</Text>
        {name ? <Text style={s.name} numberOfLines={1}>{name}</Text> : null}

        <View style={s.bottom}>
          <View style={{ flexShrink: 1 }}>
            <Text style={s.label}>YOU OWE</Text>
            <Text style={[s.owed, { fontFamily: display, fontWeight: display ? undefined : '800' }]} numberOfLines={1}>
              {inr(owed)}
            </Text>
          </View>
          {used !== null ? (
            <View style={s.limit}>
              <Text style={[s.label, { textAlign: 'right' }]} numberOfLines={1}>
                {used}% OF {inr(limit)}
              </Text>
              <View style={s.meter}>
                <View style={[s.meterFill, { width: `${Math.max(used, owed > 0 ? 3 : 0)}%` }]} />
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const TEXT_SHADOW = { textShadowColor: 'rgba(0,0,0,0.3)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 };

const s = StyleSheet.create({
  shadow: { borderRadius: 22, shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  card: {
    aspectRatio: 1.586,
    borderRadius: 22,
    paddingHorizontal: 20,
    paddingVertical: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { width: 30, height: 30, borderRadius: 8, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  bank: { flex: 1, color: '#FFFFFF', fontSize: 15, fontWeight: '800', ...TEXT_SHADOW },
  pill: { backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  pillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  chip: { width: 42, height: 31, borderRadius: 7 },
  number: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', letterSpacing: 2.6, marginTop: 10, fontVariant: ['tabular-nums'], ...TEXT_SHADOW },
  name: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700', letterSpacing: 1.4, marginTop: 4, textTransform: 'uppercase', ...TEXT_SHADOW },
  bottom: { position: 'absolute', left: 20, right: 20, bottom: 16, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  label: { color: 'rgba(255,255,255,0.72)', fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  owed: { color: '#FFFFFF', fontSize: 22, marginTop: 1, fontVariant: ['tabular-nums'], ...TEXT_SHADOW },
  limit: { width: 124 },
  meter: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', marginTop: 6, overflow: 'hidden' },
  meterFill: { height: 5, borderRadius: 3, backgroundColor: '#FFFFFF' },
});

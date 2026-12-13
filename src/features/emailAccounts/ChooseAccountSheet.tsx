// "Which account?" for payments a bank email didn't say the account of
// (docs/plans/email-reading.md). Opened from the review card the server sends after an email
// check; each row offers the user's accounts at that bank. Choosing one saves it at once.

import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBankStore, useIncomeStore, useTheme, useTransactionStore } from '../../store';
import { mailApi } from '../../services/mail/mailApi';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

/**
 * One row of the "Which account?" notification. The server sends only ids (no amount or name
 * goes through the push service); details come from the row synced to this phone. The optional
 * fields are only in notifications sent before that change.
 */
export interface AccountAskRow {
  ledger: 'transactions' | 'income';
  id: string;
  bankProfileIds: string[];
  type?: 'debit' | 'credit';
  amount?: number;
  merchant?: string;
  timestamp?: number;
  bankName?: string;
}

interface Props {
  visible: boolean;
  rows: AccountAskRow[];
  notificationId: string;
  onClose: () => void;
  /** Every row has an account now (chosen here, or an SMS filled it in). */
  onAllDone: () => void;
  /** Saves made: the screens should sync. */
  onSaved: () => void;
}

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const day = (t: number) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export const ChooseAccountSheet: React.FC<Props> = ({ visible, rows, notificationId, onClose, onAllDone, onSaved }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const banks = useBankStore((s) => s.bankProfiles);
  const transactions = useTransactionStore((s) => s.transactions);
  const income = useIncomeStore((s) => s.incomeRecords);
  /** rowId → bank id chosen in this sheet. */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ink = isDark ? '#FFFFFF' : '#0B1F17';
  const muted = isDark ? 'rgba(250, 251, 252, 0.66)' : '#5B6B63';
  const line = isDark ? 'rgba(250, 251, 252, 0.10)' : '#E1E9E4';
  const sheet = isDark ? colors.card : '#FFFFFF';

  /** The account each row has now: chosen here, or already on the synced row. */
  const accountOf = useMemo(() => {
    const local = new Map<string, string | null>();
    for (const t of transactions as any[]) local.set(t.id, t.bankProfileId ?? null);
    for (const r of income as any[]) local.set(r.id, r.bankProfileId ?? null);
    return (row: AccountAskRow) => chosen[row.id] || local.get(row.id) || null;
  }, [transactions, income, chosen]);

  // Rows deleted since the prompt was sent aren't asked about
  const live = rows.filter((r) => {
    const list = r.ledger === 'transactions' ? (transactions as any[]) : (income as any[]);
    const found = list.find((x) => x.id === r.id);
    return !found || !found.isDeleted;
  });

  /** What the row shows, from this phone's own copy of it. */
  const detailOf = (row: AccountAskRow) => {
    const list = row.ledger === 'transactions' ? (transactions as any[]) : (income as any[]);
    const local = list.find((x) => x.id === row.id);
    const bank = banks.find((b) => row.bankProfileIds.includes(b.id));
    const type: 'debit' | 'credit' = row.ledger === 'income' || local?.type === 'credit' ? 'credit' : (row.type ?? 'debit');
    return {
      type,
      amount: typeof local?.amount === 'number' ? local.amount : row.amount,
      merchant: (local?.merchant || local?.source || row.merchant || '') as string,
      timestamp: (local?.timestamp ?? row.timestamp) as number | undefined,
      bankName: bank?.bankName || row.bankName || '',
    };
  };

  const label = (id: string) => {
    const b = banks.find((x) => x.id === id);
    if (!b) return null;
    const last = String(b.accountNumberSuffix || '').slice(-4);
    return last ? `${b.bankName} ••${last}` : b.bankName;
  };

  const choose = async (row: AccountAskRow, bankId: string) => {
    setBusy(row.id);
    setError(null);
    const next = { ...chosen, [row.id]: bankId };
    const allDone = live.every((r) => r.id === row.id || next[r.id] || accountOf(r));
    try {
      await mailApi.assignAccount({ ledger: row.ledger, id: row.id, bankProfileId: bankId, notificationId, resolve: allDone });
      setChosen(next);
      onSaved();
      if (allDone) {
        onAllDone();
        onClose();
      }
    } catch (e: any) {
      setError(e?.message || 'Couldn’t save. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { backgroundColor: sheet, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={[s.handle, { backgroundColor: line }]} />
          <Text style={[s.title, { color: ink }]} accessibilityRole="header">
            Which account?
          </Text>
          {!!error && <Text style={[s.error, { color: isDark ? '#FF8A6B' : '#B42E17' }]}>{error}</Text>}
          <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator={false}>
            {live.map((row, i) => {
              const current = accountOf(row);
              const d = detailOf(row);
              const options = row.bankProfileIds.filter((id) => banks.some((b) => b.id === id));
              return (
                <View key={row.id} style={[s.row, i > 0 && { borderTopWidth: 1, borderTopColor: line }]}>
                  <View style={s.rowHead}>
                    <Text style={[s.merchant, { color: ink }]} numberOfLines={1}>
                      {d.merchant || (d.type === 'credit' ? 'Money received' : 'Payment')}
                    </Text>
                    {typeof d.amount === 'number' && (
                      <Text style={[s.amount, { color: d.type === 'credit' ? (isDark ? LIME : '#0B6B44') : ink }]}>
                        {d.type === 'credit' ? '+' : '−'}
                        {money(d.amount)}
                      </Text>
                    )}
                  </View>
                  <Text style={[s.meta, { color: muted }]}>
                    {[d.timestamp ? day(d.timestamp) : null, d.bankName ? `${d.bankName} email` : 'Bank email'].filter(Boolean).join(' · ')}
                  </Text>
                  {busy === row.id ? (
                    <ActivityIndicator color={isDark ? LIME : FOREST} style={{ marginTop: 10, alignSelf: 'flex-start' }} />
                  ) : (
                    <View style={s.chips}>
                      {options.map((id) => {
                        const on = current === id;
                        return (
                          <Pressable
                            key={id}
                            disabled={!!current || !!busy}
                            onPress={() => choose(row, id)}
                            style={[
                              s.chip,
                              { borderColor: on ? (isDark ? LIME : FOREST) : line },
                              on && { backgroundColor: isDark ? LIME : FOREST },
                              !!current && !on && { opacity: 0.4 },
                            ]}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: on, disabled: !!current }}
                          >
                            <Text style={[s.chipText, { color: on ? (isDark ? FOREST : LIME) : ink }]} numberOfLines={1}>
                              {label(id)}
                            </Text>
                          </Pressable>
                        );
                      })}
                      {!!current && !options.includes(current) && (
                        <Text style={[s.meta, { color: muted, marginTop: 0 }]}>{label(current) || 'Account chosen'}</Text>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, marginBottom: 6 },
  error: { fontSize: 13, marginBottom: 6 },
  row: { paddingVertical: 14 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  merchant: { flex: 1, fontSize: 15, fontWeight: '700' },
  amount: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 12.5, marginTop: 3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: { borderWidth: 1, borderRadius: 999, height: 36, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 13.5, fontWeight: '600' },
});

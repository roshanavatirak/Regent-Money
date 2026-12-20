// Credit cards on the phone. See creditCardLogic.ts for how they are stored.
//
// The server keeps each card as a bank-profile row; sync hands the rows to this store and the
// bank store leaves them out. Saving goes through the same /sync/bank-profile endpoint as cash.

import { create } from 'zustand';
import { mmkvStorage } from '../../db/mmkv';
import { apiFetch } from '../../services/apiClient';
import type { BankProfileType } from '../../store';
import {
  CREDIT_CARD_ACCOUNT_TYPE,
  CREDIT_CARD_ID_PREFIX,
  balanceForOwed,
  cleanCardName,
  cleanDueDay,
  isCreditCardProfile,
} from './creditCardLogic';

const CARDS_KEY = 'cache_credit_cards';

const load = (): BankProfileType[] => {
  try {
    return mmkvStorage.getObject<BankProfileType[]>(CARDS_KEY) ?? [];
  } catch {
    return [];
  }
};

interface CreditCardState {
  cards: BankProfileType[];
  setCards: (cards: BankProfileType[]) => void;
  upsertCard: (card: BankProfileType) => void;
  removeCard: (id: string) => void;
  clear: () => void;
}

const save = (cards: BankProfileType[]) => mmkvStorage.setObject(CARDS_KEY, cards);

export const useCreditCardStore = create<CreditCardState>((set) => ({
  cards: load(),
  setCards: (all) => {
    const cards = all.filter(isCreditCardProfile);
    save(cards);
    set({ cards });
  },
  upsertCard: (card) =>
    set((s) => {
      const cards = s.cards.some((c) => c.id === card.id)
        ? s.cards.map((c) => (c.id === card.id ? { ...c, ...card } : c))
        : [...s.cards, card];
      save(cards);
      return { cards };
    }),
  removeCard: (id) =>
    set((s) => {
      const cards = s.cards.filter((c) => c.id !== id);
      save(cards);
      return { cards };
    }),
  clear: () => {
    mmkvStorage.delete(CARDS_KEY);
    set({ cards: [] });
  },
}));

export interface CreditCardInput {
  /** The bank that issued it ("HDFC Bank"), used for the logo. */
  bankName: string;
  /** The card's own name ("Regalia Gold"). Required, so two cards from one bank differ. */
  cardName: string;
  /** Last 4 digits, or ''. */
  last4: string;
  /** What is owed right now, in rupees. */
  owed: number;
  creditLimit: number | null;
  billDueDay: number | null;
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const newId = () => `${CREDIT_CARD_ID_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

async function readError(res: Response, fallback: string): Promise<string> {
  const err = await res.json().catch(() => ({}));
  return (err && (err as any).message) || fallback;
}

export const creditCardService = {
  /** Adds a card, or saves changes to one (pass its id). */
  async save(input: CreditCardInput, id?: string): Promise<BankProfileType> {
    const bankName = input.bankName.trim();
    if (!bankName) throw new Error('Pick the bank that issued the card.');
    const cardName = cleanCardName(input.cardName);
    if (!cardName) throw new Error('Enter the card name.');
    const last4 = input.last4.replace(/\D/g, '').slice(-4);
    const limit = input.creditLimit != null && input.creditLimit > 0 ? round2(input.creditLimit) : null;
    const card: BankProfileType = {
      id: id ?? newId(),
      bankName,
      accountType: CREDIT_CARD_ACCOUNT_TYPE,
      accountNumberSuffix: last4,
      currentBalance: balanceForOwed(input.owed),
      lastSyncTimestamp: Date.now(),
      smsConsent: false,
      creditLimit: limit,
      billDueDay: cleanDueDay(input.billDueDay),
      cardName,
    };
    const res = await apiFetch('/sync/bank-profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: card.id,
        bankName: card.bankName,
        accountType: CREDIT_CARD_ACCOUNT_TYPE,
        accountNumberSuffix: card.accountNumberSuffix,
        currentBalance: card.currentBalance,
        smsConsent: false,
        creditLimit: card.creditLimit,
        billDueDay: card.billDueDay,
        cardName: card.cardName,
      }),
    });
    if (!res.ok) throw new Error(await readError(res, 'Could not save the card. Try again.'));
    // The server may have matched an existing card (same bank and last 4): keep its id
    const saved = await res.json().catch(() => null);
    const stored = saved && typeof saved.id === 'string' ? { ...card, id: saved.id } : card;
    useCreditCardStore.getState().upsertCard(stored);
    return stored;
  },

  async remove(id: string): Promise<void> {
    const res = await apiFetch(`/sync/bank-profile/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await readError(res, 'Could not remove the card. Try again.'));
    useCreditCardStore.getState().removeCard(id);
  },
};

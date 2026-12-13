import { detectBankFromSender } from '../sms-parser.util';

export interface RoutableBank {
  id: string;
  bankName: string | null;
  accountNumberSuffix: string | null;
  debitCardSuffixes: string | null;
}

/**
 * routed: the account the email is for. unclear: one of the mailbox's accounts at that bank, but
 * which one can't be told (saved with no account). not_linked: an account the user didn't link to
 * this mailbox, or a bank with no linked account (ignored).
 */
export type EmailRoute = { kind: 'routed'; bankId: string } | { kind: 'unclear' } | { kind: 'not_linked' };

const last4 = (s: string | null | undefined) => (s || '').replace(/\D/g, '').slice(-4);
const cardsOf = (b: RoutableBank) =>
  (b.debitCardSuffixes || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4}$/.test(s));

/** True when a bank account belongs to the bank named by the sender list ("Kotak Mahindra Bank" ~ "Kotak"). */
export function isSameBank(profileBankName: string | null | undefined, senderBankName: string): boolean {
  const name = (profileBankName || '').trim();
  if (!name) return false;
  return detectBankFromSender(name) === senderBankName || name.toLowerCase().includes(senderBankName.toLowerCase());
}

/**
 * Which of the mailbox's linked accounts a bank email is for (docs/plans/email-reading.md, Routing):
 * account last 4, then a linked debit card's last 4, then the only linked account at that bank.
 * `allBanks` (every account of the user) tells an unlinked account apart from an unclear one.
 */
export function routeEmail(
  linked: RoutableBank[],
  allBanks: RoutableBank[],
  senderBankName: string,
  accountSuffix: string | null | undefined,
): EmailRoute {
  const ofBank = linked.filter((b) => isSameBank(b.bankName, senderBankName));
  if (ofBank.length === 0) return { kind: 'not_linked' };

  const suffix = last4(accountSuffix);
  if (/^\d{4}$/.test(suffix)) {
    const byAccount = ofBank.find((b) => last4(b.accountNumberSuffix) === suffix);
    if (byAccount) return { kind: 'routed', bankId: byAccount.id };
    const byCard = ofBank.find((b) => cardsOf(b).includes(suffix));
    if (byCard) return { kind: 'routed', bankId: byCard.id };
    // The user's other account (or card) at this bank, not linked to this mailbox
    const unlinked = allBanks.some(
      (b) => !ofBank.some((l) => l.id === b.id) && (last4(b.accountNumberSuffix) === suffix || cardsOf(b).includes(suffix)),
    );
    if (unlinked) return { kind: 'not_linked' };
    // The one linked account at this bank has no number saved yet: it must be this one
    const onlyBlank = ofBank.length === 1 && !last4(ofBank[0].accountNumberSuffix);
    return onlyBlank ? { kind: 'routed', bankId: ofBank[0].id } : { kind: 'unclear' };
  }
  return ofBank.length === 1 ? { kind: 'routed', bankId: ofBank[0].id } : { kind: 'unclear' };
}

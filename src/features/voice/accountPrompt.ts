// What the voice review says above the account choices when no account could be picked.
// Pure: takes the sentence and the person's accounts (id + the label the reader matches on).
//
//  - A bank was named that none of their accounts is at ("from HDFC", no HDFC account):
//    say so, instead of silently offering other accounts as if nothing was said.
//  - A bank was named with several accounts at it (two SBI accounts, no digits said):
//    offer just those.
//  - Nothing was named: the caller offers the most used accounts, as before.

import { bankOfLabel, bankText, findBankMentions, resolveAccount } from '../../services/bankMatch';

/** Banks that are also shops or apps ("paid on Paytm"): never "you don't have it" (same list as bankMatch). */
const ALSO_MERCHANTS = new Set(['jio', 'paytm', 'airtel', 'slice', 'ippb']);

/** Short bank codes people say as letters. */
const UPPER = new Set(['sbi', 'bob', 'boi', 'hdfc', 'icici', 'pnb', 'idfc', 'idbi', 'ippb', 'iob', 'uco', 'rbl', 'dbs', 'au']);

/** "hdfc" -> "HDFC", "kotak" -> "Kotak". */
export const bankDisplayName = (key: string): string =>
  UPPER.has(key) ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);

export interface AccountPrompt {
  /** The bank that was said but isn't one of theirs ("HDFC"), or null. */
  notHere: string | null;
  /** Accounts that fit what was said, when more than one does; empty otherwise. */
  choiceIds: string[];
}

export function accountPrompt(sentence: string, accounts: ReadonlyArray<{ id: string; label: string }>): AccountPrompt {
  const labels = accounts.map((a) => a.label);
  const match = resolveAccount(sentence || '', labels);
  if (match.account) return { notHere: null, choiceIds: [] };
  if (match.candidates.length > 1) {
    const ids = accounts.filter((a) => match.candidates.includes(a.label)).map((a) => a.id);
    return { notHere: null, choiceIds: [...new Set(ids)] };
  }
  if (!match.mentioned) return { notHere: null, choiceIds: [] };

  const own = new Set(labels.map(bankOfLabel).filter(Boolean) as string[]);
  const said = findBankMentions(bankText(sentence).split(' ').filter(Boolean)).map((m) => m.bank);
  const missing = said.find((b) => !own.has(b) && !ALSO_MERCHANTS.has(b));
  return { notHere: missing ? bankDisplayName(missing) : null, choiceIds: [] };
}

// Which of the user's accounts a spoken sentence names. Shared word for word with
// backend/src/ai/bank-match.ts (a test fails if the two differ): no imports, plain functions.
//
// People say a bank many ways: "SBI", "State Bank", "S B I", "एसबीआई"; "Baroda", "BoB";
// "Kotak", "811"; or just the last 4 digits ("6341 wala"). An account's label is matched by
// the bank it belongs to, never by its first word (that made "Bank of Baroda" match any
// sentence with "bank" in it, and "State Bank of India" never match "SBI").

/** Each bank and the ways people say it (Latin and Devanagari). Longer phrases are tried first. */
export const BANK_ALIASES: Record<string, string[]> = {
  sbi: ['sbi', 'state bank', 'state bank of india', 'yono', 'एसबीआई', 'स्टेट बैंक'],
  bob: ['bob', 'baroda', 'bank of baroda', 'बड़ौदा', 'बैंक ऑफ बड़ौदा'],
  boi: ['boi', 'bank of india'],
  kotak: ['kotak', 'kotak mahindra', 'kotak 811', '811', 'कोटक'],
  hdfc: ['hdfc', 'एचडीएफसी'],
  icici: ['icici', 'आईसीआईसीआई'],
  axis: ['axis', 'एक्सिस'],
  pnb: ['pnb', 'punjab national', 'पीएनबी'],
  canara: ['canara', 'केनरा'],
  union: ['union bank', 'यूनियन बैंक'],
  indusind: ['indusind', 'इंडसइंड'],
  yes: ['yes bank', 'यस बैंक'],
  idfc: ['idfc', 'idfc first', 'आईडीएफसी'],
  idbi: ['idbi'],
  ippb: ['ippb', 'india post', 'post office', 'post bank'],
  jio: ['jio', 'jio payments', 'जियो'],
  paytm: ['paytm', 'पेटीएम'],
  airtel: ['airtel', 'airtel payments'],
  slice: ['slice'],
  federal: ['federal'],
  au: ['au bank', 'au small finance'],
  bandhan: ['bandhan'],
  central: ['central bank'],
  indian: ['indian bank'],
  iob: ['iob', 'indian overseas'],
  uco: ['uco'],
  rbl: ['rbl'],
  dbs: ['dbs', 'digibank'],
  equitas: ['equitas'],
  ujjivan: ['ujjivan'],
};

/** Acronyms speech-to-text sometimes spells out letter by letter ("s b i"). */
const SPELLED = ['sbi', 'hdfc', 'icici', 'pnb', 'bob', 'boi', 'idfc', 'idbi', 'ippb', 'iob', 'uco', 'rbl', 'dbs'];

/** Words in an account label that don't identify the bank on their own. */
const GENERIC = new Set(['bank', 'of', 'the', 'ltd', 'limited', 'india', 'account', 'savings', 'current', 'salary', 'card', 'credit', 'payments', 'small', 'finance', 'first', 'co', 'operative']);

/** Words that say "cash" (an account of its own). */
export const CASH_ALIASES = ['cash', 'nakad', 'naqad', 'कैश', 'नकद', 'नगद'];

const clean = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/[.,!?;:()"'•·*#_/\\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Joins letters said one by one into the acronym ("s b i" -> "sbi"), only for known banks. */
export const joinSpelledLetters = (text: string): string =>
  text.replace(/(?:^|\s)((?:[a-z]\s){1,4}[a-z])(?=\s|$)/g, (all, letters: string) => {
    const word = letters.replace(/\s/g, '');
    return SPELLED.includes(word) ? all.replace(letters, word) : all;
  });

/** The sentence ready for bank matching: lower case, no punctuation, spelled letters joined. */
export const bankText = (text: string): string => joinSpelledLetters(clean(text));

interface Phrase {
  bank: string;
  words: string[];
}

const PHRASES: Phrase[] = Object.entries(BANK_ALIASES)
  .flatMap(([bank, list]) => list.map((a) => ({ bank, words: a.split(' ') })))
  .sort((a, b) => b.words.length - a.words.length || b.words.join(' ').length - a.words.join(' ').length);

/**
 * Banks named in these words, longest phrase first so "state bank of india" is SBI and not
 * Bank of India. Returns each bank found and which token positions it used.
 */
export const findBankMentions = (tokens: string[]): { bank: string; start: number; end: number }[] => {
  const taken = new Array(tokens.length).fill(false);
  const found: { bank: string; start: number; end: number }[] = [];
  for (const p of PHRASES) {
    const n = p.words.length;
    for (let i = 0; i + n <= tokens.length; i++) {
      let ok = true;
      for (let k = 0; k < n; k++) {
        if (taken[i + k] || tokens[i + k] !== p.words[k]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (let k = 0; k < n; k++) taken[i + k] = true;
      found.push({ bank: p.bank, start: i, end: i + n - 1 });
    }
  }
  return found.sort((a, b) => a.start - b.start);
};

/** The bank an account label belongs to ("State Bank of India ••0918" -> "sbi"), or null. */
export const bankOfLabel = (label: string): string | null => {
  const hit = findBankMentions(bankText(label).split(' '))[0];
  return hit ? hit.bank : null;
};

/** The last 4 digits written in a label ("SBI ••0918", "HDFC 4421"), or null. */
export const labelLast4 = (label: string): string | null => {
  const m = String(label || '').match(/(\d{4})\D*$/);
  return m ? m[1] : null;
};

/** For a label with no known bank: its first word that names something ("Fi Money" -> "fi"). */
const fallbackKey = (label: string): string | null =>
  bankText(label)
    .split(' ')
    .find((w) => w.length >= 2 && !GENERIC.has(w) && !/^\d+$/.test(w)) || null;

const isCashLabel = (label: string) => clean(label).split(' ')[0] === 'cash';

/** Banks that are also shops or apps ("recharged Jio", "paid on Paytm"): a bank only when one of the accounts is. */
const ALSO_MERCHANTS = new Set(['jio', 'paytm', 'airtel', 'slice', 'ippb']);

export interface AccountMatch {
  /** The one account named, or null. */
  account: string | null;
  /** Accounts that fit what was said when it fits more than one (two SBI accounts, no digits said). */
  candidates: string[];
  /** True when the sentence named a bank, digits or cash at all, even one with no account here. */
  mentioned: boolean;
}

/**
 * Which account the sentence names. A bank name picks that bank's account; the last 4 digits
 * pick one exactly. Two accounts at the same bank and no digits: no guess, both are candidates.
 */
export const resolveAccount = (text: string, accounts: string[]): AccountMatch => {
  const tokens = bankText(text).split(' ').filter(Boolean);
  const mentions = findBankMentions(tokens);
  const banks = new Set(mentions.map((m) => m.bank));
  const said4 = new Set(tokens.filter((t) => /^\d{4}$/.test(t)));
  const saidCash = tokens.some((t) => CASH_ALIASES.includes(t));
  const named = accounts.filter((a) => !isCashLabel(a));

  // The last 4 digits are the surest
  const byDigits = named.filter((a) => {
    const d = labelLast4(a);
    return !!d && said4.has(d);
  });
  if (byDigits.length === 1) return { account: byDigits[0], candidates: [], mentioned: true };

  const byBank = named.filter((a) => {
    const b = bankOfLabel(a);
    if (b) return banks.has(b);
    const key = fallbackKey(a);
    return !!key && tokens.includes(key);
  });
  if (byBank.length === 1) return { account: byBank[0], candidates: [], mentioned: true };
  if (byBank.length > 1) {
    const narrowed = byDigits.filter((a) => byBank.includes(a));
    if (narrowed.length === 1) return { account: narrowed[0], candidates: [], mentioned: true };
    return { account: null, candidates: byBank, mentioned: true };
  }

  if (saidCash) return { account: accounts.find(isCashLabel) || 'cash', candidates: [], mentioned: true };
  // "Recharged Jio" names a shop, not a bank, unless one of the accounts is Jio
  const own = new Set(named.map(bankOfLabel).filter(Boolean) as string[]);
  const realBanks = [...banks].filter((b) => !ALSO_MERCHANTS.has(b) || own.has(b));
  return { account: null, candidates: [], mentioned: realBanks.length > 0 };
};

/** Token positions that name a bank, a known account's digits, or cash: never part of a payee name. */
export const accountTokenPositions = (tokens: string[], accounts: string[]): Set<number> => {
  const out = new Set<number>();
  const lowered = tokens.map((t) => t.toLowerCase());
  const own = new Set(accounts.map(bankOfLabel).filter(Boolean) as string[]);
  for (const m of findBankMentions(lowered)) {
    if (ALSO_MERCHANTS.has(m.bank) && !own.has(m.bank)) continue;
    for (let k = m.start; k <= m.end; k++) out.add(k);
  }
  const digits = new Set(accounts.map(labelLast4).filter(Boolean) as string[]);
  const keys = new Set(accounts.filter((a) => !bankOfLabel(a)).map(fallbackKey).filter(Boolean) as string[]);
  lowered.forEach((t, i) => {
    if (digits.has(t) || keys.has(t) || CASH_ALIASES.includes(t)) out.add(i);
  });
  return out;
};

// PF account data on the phone (docs/plans/pf-account.md, Phase 1: kept up by hand).
//
// The PF account is a bank-profile row on the server (account type 'PF'), but the phone keeps
// it OUT of the bank store, so no account picker, budget, spendable balance or SMS matcher ever
// sees it. Net worth adds it back from here. Every server reply is the whole account.

import { NativeModules, Platform } from 'react-native';
import { create } from 'zustand';
import { mmkvStorage } from '../../db/mmkv';
import { apiFetch } from '../../services/apiClient';
import { authService } from '../../services/authService';
import { getBackendUrl } from '../../config/api';
import { uploadFile, UploadError } from '../../services/uploadFile';
import type { BankProfileType } from '../../store';
import { PF_ACCOUNT_TYPE, type PfAccount, type PfKind } from './pfLogic';
import { cleanPfRules, pfRules, setPfRules } from './pfRules';

const PROFILE_KEY = 'cache_pf_profile';
const ACCOUNT_KEY = 'cache_pf_account';

const load = <T,>(key: string): T | null => {
  try {
    return mmkvStorage.getObject<T>(key) ?? null;
  } catch {
    return null;
  }
};

interface PfState {
  /** The account row from sync (its balance is the savings total), or null. */
  profile: BankProfileType | null;
  /** Entries and totals, read from /pf/account when the PF screen opens. */
  account: PfAccount | null;
  setProfile: (p: BankProfileType | null) => void;
  setAccount: (a: PfAccount | null) => void;
  clear: () => void;
}

export const usePfStore = create<PfState>((set) => ({
  profile: load<BankProfileType>(PROFILE_KEY),
  account: load<PfAccount>(ACCOUNT_KEY),
  setProfile: (profile) => {
    if (profile) mmkvStorage.setObject(PROFILE_KEY, profile);
    else mmkvStorage.delete(PROFILE_KEY);
    set((s) => ({ profile, account: profile ? s.account : null }));
    if (!profile) mmkvStorage.delete(ACCOUNT_KEY);
  },
  setAccount: (account) => {
    if (account) mmkvStorage.setObject(ACCOUNT_KEY, account);
    else mmkvStorage.delete(ACCOUNT_KEY);
    set({ account });
  },
  clear: () => {
    mmkvStorage.delete(PROFILE_KEY);
    mmkvStorage.delete(ACCOUNT_KEY);
    set({ profile: null, account: null });
  },
}));

/** Keeps the account row in step with the detail the server just sent. */
/**
 * Tells Android's SMS receiver about the EPFO account, so EPFO messages are read the moment
 * they arrive: the UAN's last 4 (to skip someone else's PF on the same phone) and EPFO's
 * headers. Null turns it off. Builds without the native method skip quietly.
 */
function syncNative(account: PfAccount | null) {
  try {
    if (Platform.OS !== 'android') return;
    const set = NativeModules.NativeStorage?.setPfConfig;
    if (typeof set !== 'function') return;
    const config = account ? JSON.stringify({ uanLast4: account.uanLast4 ?? null, senders: pfRules().epfoSenders }) : null;
    Promise.resolve(set(config)).catch(() => {});
  } catch {
    // never blocks the EPFO screen
  }
}

function apply(account: PfAccount | null) {
  const s = usePfStore.getState();
  s.setAccount(account);
  syncNative(account);
  if (!account) {
    s.setProfile(null);
    return;
  }
  s.setProfile({
    ...(s.profile ?? {}),
    id: account.id,
    bankName: 'EPF',
    accountType: PF_ACCOUNT_TYPE,
    accountNumberSuffix: '',
    currentBalance: account.totals.savings,
    lastSyncTimestamp: Date.now(),
    smsConsent: false,
  });
}

// Rates, ceilings and EPFO's SMS details: the last copy from the server, until the next arrives
const RULES_KEY = 'cache_pf_rules';
try {
  const cachedRules = mmkvStorage.getObject<unknown>(RULES_KEY);
  if (cachedRules) setPfRules(cleanPfRules(cachedRules));
} catch {
  // the defaults stay
}

async function refreshRules() {
  const res = await apiFetch('/pf/rules');
  if (!res.ok) return;
  const raw = await res.json().catch(() => null);
  if (!raw) return;
  const rules = cleanPfRules(raw);
  setPfRules(rules);
  mmkvStorage.setObject(RULES_KEY, rules);
  // EPFO's headers may have changed
  const account = usePfStore.getState().account;
  if (account) syncNative(account);
}

async function call(path: string, init?: RequestInit): Promise<PfAccount | null> {
  const res = await apiFetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = Array.isArray(body?.message) ? body.message[0] : body?.message;
    throw new Error(typeof msg === 'string' && msg ? msg : 'Something went wrong. Try again.');
  }
  return (body?.account ?? null) as PfAccount | null;
}

export interface SavePfAccountInput {
  uanLast4?: string;
  employer?: string;
  age?: number;
  openingYou?: number;
  openingCompany?: number;
  openingPension?: number;
}

export interface SavePfEntryInput {
  id?: string;
  kind: PfKind;
  dueMonth?: string;
  postedAt?: number;
  you?: number;
  company?: number;
  pension?: number;
  amount?: number;
  salary?: number;
}

export const pfService = {
  async refresh(): Promise<PfAccount | null> {
    refreshRules().catch(() => {});
    const account = await call('/pf/account');
    apply(account);
    return account;
  },

  async saveAccount(input: SavePfAccountInput): Promise<PfAccount | null> {
    const account = await call('/pf/account', { method: 'POST', body: JSON.stringify(input) });
    apply(account);
    return account;
  },

  async saveEntry(input: SavePfEntryInput): Promise<PfAccount | null> {
    const account = await call('/pf/entries', { method: 'POST', body: JSON.stringify(input) });
    apply(account);
    return account;
  },

  /** Months read from EPFO SMS; returns how many were added or updated. */
  async ingest(
    items: { smsId: string; postedAt: number; dueMonth: string; contribution: number }[],
    balance?: { amount: number; postedAt: number } | null,
    unmatched = 0,
  ): Promise<number> {
    const res = await apiFetch('/pf/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, ...(balance ? { balance } : {}), ...(unmatched > 0 ? { unmatched } : {}) }),
    });
    if (!res.ok) throw new Error(`ingest ${res.status}`);
    const body = await res.json().catch(() => ({}));
    apply((body?.account ?? null) as PfAccount | null);
    return Number(body?.added) || 0;
  },

  /**
   * Sends the passbook PDF to be read (in memory; nothing of the file is kept). `preview` only
   * says what it holds; `import` writes it. The password, if any, is used once and not saved.
   */
  async passbook(
    file: { uri: string; name?: string | null; file?: Blob },
    mode: 'preview' | 'import',
    password?: string,
  ): Promise<{ preview: PassbookPreview; account?: PfAccount | null }> {
    const token = authService.getAccessToken();
    if (!token) throw new UploadError('Sign in again to import your passbook.', 401);
    const json = await uploadFile({
      url: `${getBackendUrl()}/pf/passbook`,
      fileUri: file.uri,
      fileName: file.name || 'passbook.pdf',
      webFile: file.file,
      fields: { mode, password: password || undefined },
      headers: { Authorization: `Bearer ${token}` },
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 60_000,
    });
    if (mode === 'import') apply((json?.account ?? null) as PfAccount | null);
    return json;
  },

  /** Reads a salary slip PDF or photo (in memory, nothing saved) for one month's PF figures. */
  async salarySlip(file: { uri: string; name?: string | null; file?: Blob; mimeType?: string | null }, password?: string): Promise<SalarySlipRead> {
    const token = authService.getAccessToken();
    if (!token) throw new UploadError('Sign in again to read your salary slip.', 401);
    return uploadFile({
      url: `${getBackendUrl()}/pf/salary-slip`,
      fileUri: file.uri,
      fileName: file.name || (file.mimeType?.startsWith('image/') ? 'salary-slip.jpg' : 'salary-slip.pdf'),
      webFile: file.file,
      fields: { password: password || undefined },
      headers: { Authorization: `Bearer ${token}` },
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 60_000,
    });
  },

  /** Sets the savings to the balance EPFO last reported. */
  async matchEpfo(): Promise<PfAccount | null> {
    const res = await apiFetch('/pf/match-epfo', { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof body?.message === 'string' ? body.message : 'Could not update. Try again.');
    const account = (body?.account ?? null) as PfAccount | null;
    apply(account);
    return account;
  },

  async deleteEntry(id: string): Promise<PfAccount | null> {
    const account = await call(`/pf/entries/${encodeURIComponent(id)}`, { method: 'DELETE' });
    apply(account);
    return account;
  },

  async removeAccount(): Promise<void> {
    const res = await apiFetch('/pf/account', { method: 'DELETE' });
    if (!res.ok) throw new Error('Could not remove your EPFO account. Try again.');
    usePfStore.getState().clear();
    syncNative(null);
    require('./epfoCatchup').epfoCatchup.reset();
  },
};

export interface PassbookPreview {
  company: string | null;
  years: { label: string; months: string[]; savings: number | null; pension: number | null }[];
  /** Months the user typed that the passbook would replace. */
  replaces: number;
  /** 'ai' when the fixed rules couldn't read it and the AI fallback did (checked against the totals). */
  readBy?: 'rules' | 'ai';
}

export interface SalarySlipRead {
  month: string | null;
  basic: number | null;
  da: number | null;
  pfSalary: number | null;
  you: number | null;
  companyTotal: number | null;
  /** 'ai' when the labels couldn't read it (or it was a photo) and the AI did; checked: PF = 12% of Basic + DA. */
  readBy?: 'rules' | 'ai';
}

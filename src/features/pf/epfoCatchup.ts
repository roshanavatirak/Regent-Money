// Fills the EPFO account from EPFO's SMS on this phone (docs/plans/pf-account.md, Phase 2).
//
// Reads only EPFO's header, through Sms.listEpfo (native; builds without it skip quietly), and
// only while an EPFO account exists and SMS reading is allowed. Sends the month, the amount and
// when it arrived; the SMS text and the masked number stay on the phone.

import { Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { mmkvStorage } from '../../db/mmkv';
import { balanceSms, isForThisAccount, looksLikeEpfoMoney, parseEpfoBalance, parseEpfoSms } from './epfoSms';
import { pfRules } from './pfRules';
import { pfService, usePfStore } from './pfService';

const LAST_SCAN_KEY = 'pf_epfo_sms_last_scan';
/** Ids of EPFO messages already counted as unreadable, so each is counted once. */
const COUNTED_KEY = 'pf_epfo_unreadable_ids';
/** First scan reaches back over a whole financial year, so recent months fill themselves. */
const FIRST_LOOKBACK_MS = 400 * 24 * 60 * 60 * 1000;
/** Overlap with the last scan, for messages that arrive a little out of order. */
const OVERLAP_MS = 2 * 24 * 60 * 60 * 1000;
const MIN_GAP_MS = 60 * 1000;

let running = false;
let lastRun = 0;
/** Set after "Check balance": the next look skips the one-minute wait, so the reply shows soon. */
let expectingReply = false;

export const epfoCatchup = {
  /** True when this build can read EPFO SMS at all. */
  available(): boolean {
    return Platform.OS === 'android' && typeof NativeModules.Sms?.listEpfo === 'function';
  },

  /** Number of months added; 0 when there was nothing new or nothing could be read. */
  async run(force = false): Promise<number> {
    if (!this.available() || running) return 0;
    if (!force && !expectingReply && Date.now() - lastRun < MIN_GAP_MS) return 0;
    const { profile, account } = usePfStore.getState();
    if (!profile) return 0;
    try {
      if (!(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS))) return 0;
    } catch {
      return 0;
    }

    running = true;
    lastRun = Date.now();
    try {
      const last = mmkvStorage.getNumber(LAST_SCAN_KEY);
      const since = last ? Math.max(0, last - OVERLAP_MS) : Date.now() - FIRST_LOOKBACK_MS;
      const raw: string = await NativeModules.Sms.listEpfo(since, 500, JSON.stringify(pfRules().epfoSenders));
      const messages: { id: string; body: string; date: number }[] = JSON.parse(raw || '[]');

      const items = [];
      // The newest balance EPFO states, from a credit alert or a balance reply
      let balance: { amount: number; postedAt: number } | null = null;
      const counted = new Set<string>(mmkvStorage.getObject<string[]>(COUNTED_KEY) ?? []);
      let unmatched = 0;
      for (const m of messages) {
        const postedAt = Number(m.date) || Date.now();
        const facts = parseEpfoSms(m.body);
        const reply = facts ? null : parseEpfoBalance(m.body);
        if (!facts && !reply) {
          // About money but not read: EPFO's wording may have changed. Counted once, never sent
          const id = String(m.id);
          if (looksLikeEpfoMoney(m.body) && !counted.has(id)) {
            counted.add(id);
            unmatched++;
          }
          continue;
        }
        const tail = facts?.tail ?? reply?.tail ?? null;
        if (!isForThisAccount({ tail }, account?.uanLast4)) continue;
        if (facts) {
          items.push({ smsId: String(m.id), postedAt, dueMonth: facts.dueMonth as string, contribution: facts.contribution as number });
        }
        const amount = facts?.balance ?? reply?.balance ?? null;
        if (amount != null && (!balance || postedAt > balance.postedAt)) balance = { amount, postedAt };
      }
      let added = 0;
      if (items.length > 0 || balance || unmatched > 0) {
        added = (await pfService.ingest(items.slice(0, 60), balance, Math.min(unmatched, 100))) ?? 0;
        if (unmatched > 0) mmkvStorage.setObject(COUNTED_KEY, [...counted].slice(-300));
      }
      if (balance) expectingReply = false;
      mmkvStorage.setNumber(LAST_SCAN_KEY, Date.now());
      return added;
    } catch (e) {
      console.warn('[EPFO SMS] catch-up skipped:', (e as Error)?.message);
      return 0;
    } finally {
      running = false;
    }
  },

  /** Opens the SMS app with EPFO's balance request filled in; the user sends it themselves. */
  async requestBalance(): Promise<boolean> {
    const sms = balanceSms();
    const url = `sms:${sms.to}?body=${encodeURIComponent(sms.body)}`;
    try {
      await Linking.openURL(url);
      expectingReply = true;
      return true;
    } catch {
      return false;
    }
  },

  /** Forget the last scan (the account was removed), so a new account reads the year again. */
  reset() {
    mmkvStorage.delete(LAST_SCAN_KEY);
  },
};

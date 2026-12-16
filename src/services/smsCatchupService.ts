import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { parseSMS, detectBankFromSender, smsTemplateKey } from './smsParser';
import { authService } from './authService';
import { getBackendUrl } from '../config/api';
import { useBankStore, useAuthStore, useTransactionStore, useIncomeStore, parseDebitCardSuffixes } from '../store';
import { syncService } from './syncService';
import { matchesSmsSender, isBankSmsSender } from '../constants/bankSmsSenders';
import { tagLearningService } from './tagLearningService';
import { checkAndDispatchBudgetAlert } from './budgetService';

import { mmkvStorage } from '../db/mmkv';
import { isPfProfile } from '../features/pf/pfLogic';
import { isCreditCardProfile } from '../features/creditCards/creditCardLogic';

const BACKEND_URL = getBackendUrl();
const SMS_LAST_APP_OPEN_KEY = 'sms_last_app_open_timestamp';
let isReconciling = false;
let lastReconcileTime = 0;

/** One SMS turned into a row, before anything is saved. */
export interface SmsCandidate {
  amount: number;
  type: 'debit' | 'credit';
  merchant: string;
  category: string;
  date: string;
  time: string;
  timestamp: number;
  availableBalance?: number;
  referenceId?: string;
  smsId: string;
  contentId: string;
  counterpartyKey?: string;
  /** What the SMS is about and how sure the parser is: the server holds unsure credits for review. */
  kind?: string;
  confidence?: number;
  /** Hash of the SMS wording (no numbers): the user's saved answer for it applies. */
  templateKey?: string;
  /** Looks like a transaction already saved (same amount, payee and time). */
  looksRecorded: boolean;
}

/** Inbox messages since `minDate` ({ address, body, date, ... }); empty when they can't be read. */
export async function readInbox(Sms: any, minDate: number, maxCount: number): Promise<any[]> {
  const filter = JSON.stringify({ box: 'inbox', minDate, maxCount });
  return new Promise((resolve) => {
    Sms.list(
      filter,
      (err: any) => {
        console.warn('[SMS Catch-up] Error reading SMS inbox:', err);
        resolve([]);
      },
      (_count: number, smsList: string) => {
        try {
          resolve(JSON.parse(smsList || '[]'));
        } catch (e) {
          console.warn('[SMS Catch-up] Error parsing SMS list JSON:', e);
          resolve([]);
        }
      },
    );
  });
}

/**
 * Reads the inbox and turns bank SMS into rows grouped by account ('unassigned' when the
 * account isn't certain). Rows already saved with the same SMS identity are left out.
 * Saves nothing; budget nudges fire only when `alerts` is on (the automatic path).
 * Null when the inbox has nothing to read or there are no accounts.
 */
async function scanInbox(
  now: number,
  lookbackHours: number,
  token: string,
  targetBankId: string | undefined,
  strictProfilesOnly: boolean,
  opts: { alerts: boolean },
): Promise<{ bankTxsMap: Map<string, SmsCandidate[]>; bankProfiles: any[] } | null> {
  const Sms = NativeModules.Sms;
  const minDate = now - lookbackHours * 60 * 60 * 1000;
  // Dynamically scale maxCount based on lookback timeframe
  // 10 minutes (~0.17h) -> 100 max
  // 24 hours -> 500 max
  // 30 days (720h) -> up to 2500 max
  const maxCount = Math.min(2500, Math.max(100, Math.ceil(lookbackHours * 40)));

  const rawMessages = await readInbox(Sms, minDate, maxCount);

  if (!rawMessages || rawMessages.length === 0) {
    if (targetBankId) {
      const bank = useBankStore.getState().bankProfiles.find((b: any) => b.id === targetBankId);
      if (bank) {
        useBankStore.getState().updateBankProfileState({
          ...bank,
          lastSyncTimestamp: Date.now(),
        });
      }
    }
    return null;
  }

  // Fetch active bank profiles
  let bankProfiles = useBankStore.getState().bankProfiles;
  if (!bankProfiles || bankProfiles.length === 0) {
    try {
      const syncRes = await fetch(`${BACKEND_URL}/sync`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      if (syncRes.ok) {
        const syncData = await syncRes.json();
        // Only real bank accounts: never PF or a credit card
        bankProfiles = (syncData.bankProfiles || []).filter((b: any) => !isPfProfile(b) && !isCreditCardProfile(b));
      }
    } catch {
      // ignore
    }
  }

  if (!bankProfiles || bankProfiles.length === 0) {
    return null;
  }

  // Group candidate transactions by matched bankProfileId
  const bankTxsMap = new Map<string, any[]>();
  const configuredSenderIds = bankProfiles.map((b: any) => b.smsSenderId || b.sms_sender_id);

  for (const msg of rawMessages) {
    const sender = msg.address || '';
    const body = msg.body || '';
    if (!body) continue;
    // Second layer behind the native filter: only bank senders are ever parsed
    if (!isBankSmsSender(sender, configuredSenderIds)) continue;

    const parsed = parseSMS(sender, body);
    if (!parsed) continue;

    const parsedSuffix = (parsed.accountSuffix || '').replace(/\D/g, '').slice(-4);

    // Strict Bank Confidence Matching:
    // Priority 1: Match from Sender ID DLT code or parsed bankName
    const senderBank = detectBankFromSender(sender) || (parsed.bankName !== 'Bank' ? parsed.bankName : null);

    // Filter profiles that belong to this sender's bank
    const candidateBanks = bankProfiles.filter((b: any) => {
      const profileBankName = (b.bankName || '').toLowerCase();
      const senderMatches = matchesSmsSender(sender, b.smsSenderId || b.sms_sender_id);
      const bankNameMatches = senderBank && profileBankName.includes(senderBank.toLowerCase());
      return senderMatches || bankNameMatches;
    });

    let matchedBank: any = null;

    // Condition A: Suffix matches an account at the same bank
    if (parsedSuffix && parsedSuffix !== 'XXXX') {
      matchedBank = candidateBanks.find((b: any) => {
        const dbSuffix = (b.accountNumberSuffix || b.account_number_suffix || '')
          .replace(/\D/g, '')
          .slice(-4);
        return dbSuffix === parsedSuffix;
      });
      // A linked debit card routes its spends to the card's account
      if (!matchedBank) {
        matchedBank = candidateBanks.find((b: any) =>
          parseDebitCardSuffixes(b.debitCardSuffixes ?? b.debit_card_suffixes).includes(parsedSuffix)
        );
      }
      // If a suffix was present in the SMS but did not match any account at this bank,
      // do NOT assign to any other bank. Leave matchedBank as null (Review Queue).
    } else if (candidateBanks.length === 1) {
      // Condition B: No suffix mentioned in SMS (e.g. UPI), but user has EXACTLY ONE account at this bank
      matchedBank = candidateBanks[0];
    }

    // If not 100% confident, group under 'unassigned' (Review Queue)
    if (strictProfilesOnly && !matchedBank) {
      continue;
    }

    const targetGroupKey = matchedBank ? matchedBank.id : 'unassigned';

    if (targetBankId && targetGroupKey !== targetBankId) {
      continue;
    }

    if (matchedBank) {
      // Verify SMS consent
      const hasConsent = matchedBank.smsConsent !== false && (matchedBank as any).sms_consent !== false;
      if (!hasConsent) continue;
    }

    const msgTimestamp = Number(msg.date) || now;
    const d = new Date(msgTimestamp);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const dateStr = `${year}-${month}-${day}`;
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const seconds = String(d.getSeconds()).padStart(2, '0');
    const timeStr = `${hours}:${minutes}:${seconds}`;

    if (!bankTxsMap.has(targetGroupKey)) {
      bankTxsMap.set(targetGroupKey, []);
    }

    const predictedCategory = tagLearningService.predict(
      parsed.merchant,
      body,
      parsed.type,
      parsed.isSalary,
      parsed.kind
    );

    const cleanBody = (body || '').replace(/\s+/g, ' ').trim();
    let bodyHash = 0;
    for (let i = 0; i < cleanBody.length; i++) {
      bodyHash = ((bodyHash << 5) - bodyHash) + cleanBody.charCodeAt(i);
      bodyHash |= 0;
    }
    // contentId depends only on the text, so a re-scan is recognised even after parser changes
    const contentId = `sms_${Math.abs(bodyHash)}`;
    const candidateSmsId = parsed.referenceId ? `ref_${parsed.referenceId}` : contentId;

    // The backend is the authority on what is already recorded. Locally we only skip an SMS
    // whose exact identity is already in the store; anything that merely looks similar is sent,
    // so a genuine second payment still reaches the server's duplicate review.
    const existingTransactions = useTransactionStore.getState().transactions || [];
    const localLedger: any[] =
      parsed.type === 'credit' ? useIncomeStore.getState().incomeRecords || [] : existingTransactions;
    const sameRow = localLedger.find((row: any) => {
      const rowSmsId = row.smsId ?? row.sms_id;
      const rowContentId = row.contentId ?? row.content_id;
      if (parsed.referenceId && (rowSmsId === `ref_${parsed.referenceId}` || row.referenceId === parsed.referenceId)) {
        return true;
      }
      const textMatches =
        (!!rowSmsId && (rowSmsId === candidateSmsId || rowSmsId === contentId)) ||
        (!!rowContentId && rowContentId === contentId);
      // Same text at a different sent second is a second payment: leave that call to the server
      return textMatches && Math.abs(Number(row.timestamp || 0) - msgTimestamp) < 1000;
    });
    // Already recorded: skip, unless the stored row predates counterparty keys and this SMS
    // has one. Sent once more, the server recognises it as the same SMS and only adds the key.
    if (sameRow && !(parsed.counterpartyKey && !sameRow.counterpartyKey)) continue;

    // Looks-alike check, used only to avoid repeating a budget nudge for a spend already shown
    const normIncoming = (parsed.merchant || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    // Credits live in the income store, debits in transactions
    const lookAlikeLedger: any[] =
      parsed.type === 'credit' ? useIncomeStore.getState().incomeRecords || [] : existingTransactions;
    const isTxExisting = lookAlikeLedger.some((tx: any) => {
      if (parsed.referenceId && tx.smsId && tx.smsId.startsWith('ref_') && tx.smsId !== `ref_${parsed.referenceId}`) {
        return false;
      }

      const txTime = Number(tx.timestamp || 0);
      const sameAmount = Math.abs(Number(tx.amount || 0) - parsed.amount) < 0.01;
      const sameType = tx.type === parsed.type;
      const isDateClose = Math.abs(txTime - msgTimestamp) < 86400000 || tx.date === dateStr;
      if (!sameAmount || !sameType || !isDateClose) return false;

      const normTx = (tx.merchant || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normTx && normIncoming && normTx !== normIncoming) return false;

      // Deduplicate if within 10 minutes of matching transaction
      return Math.abs(txTime - msgTimestamp) < 600000;
    });

    bankTxsMap.get(targetGroupKey)!.push({
      amount: parsed.amount,
      type: parsed.type,
      merchant: parsed.merchant,
      category: predictedCategory,
      date: dateStr,
      time: timeStr,
      timestamp: msgTimestamp,
      availableBalance: parsed.availableBalance,
      referenceId: parsed.referenceId,
      smsId: candidateSmsId,
      contentId,
      ...(parsed.counterpartyKey ? { counterpartyKey: parsed.counterpartyKey } : {}),
      kind: parsed.kind,
      confidence: parsed.confidence,
      templateKey: smsTemplateKey(sender, body),
      // Same amount, payee and time as a saved row: the review page starts it unticked
      looksRecorded: isTxExisting,
    });

    if (!isTxExisting && opts.alerts) {
      try {
        checkAndDispatchBudgetAlert(
          {
            amount: parsed.amount,
            type: parsed.type,
            merchant: parsed.merchant,
            category: predictedCategory,
            isSalary: parsed.isSalary,
            timestamp: msgTimestamp,
            date: dateStr,
          },
          existingTransactions
        );
      } catch (alertErr) {
        console.warn('[Budget Nudge] Error checking budget alert:', alertErr);
      }
    }
  }

  return { bankTxsMap: bankTxsMap as Map<string, SmsCandidate[]>, bankProfiles };
}

export const smsCatchupService = {
  /**
   * Records the current timestamp as the last time the app was opened or active.
   */
  recordLastOpenTime(): void {
    try {
      mmkvStorage.setNumber(SMS_LAST_APP_OPEN_KEY, Date.now());
    } catch (e) {
      console.warn('[SMS Catch-up] Failed to record last open time:', e);
    }
  },

  /**
   * Retrieves the last recorded open timestamp or undefined.
   */
  getLastOpenTime(): number | undefined {
    try {
      return mmkvStorage.getNumber(SMS_LAST_APP_OPEN_KEY);
    } catch {
      return undefined;
    }
  },

  /**
   * Computes the dynamic lookback hours needed on app startup or resume.
   * - If user opened the app at 11 AM and opens again at 2 PM, elapsed time is 3 hours -> scans 3 hours (+15m buffer).
   * - If user last opened 30 days ago, scans 30 days.
   * - If first install / no record, defaults to 720 hours (30 days).
   * Clamped between 0.25h (15 minutes) and 720h (30 days).
   */
  getDynamicStartupLookback(): number {
    const lastOpen = this.getLastOpenTime();
    const now = Date.now();

    if (!lastOpen || isNaN(lastOpen)) {
      return 720; // 30 days on first run
    }

    const elapsedMs = Math.max(0, now - lastOpen);
    const elapsedHours = elapsedMs / (1000 * 60 * 60);
    // Add 15-minute safety buffer (+0.25 hr) so no transaction right around app close/kill is missed
    const bufferedHours = elapsedHours + 0.25;

    return Math.min(720, Math.max(0.25, bufferedHours));
  },

  /**
   * Bank SMS from the last `lookbackHours` for one account that aren't saved yet, for the
   * review page. Saves nothing: the user ticks what to add. Null when SMS can't be read.
   * Newest first; rows that look like saved ones carry looksRecorded (they start unticked).
   */
  async findMissed(bankProfileId: string, lookbackHours = 48): Promise<SmsCandidate[] | null> {
    if (Platform.OS !== 'android') return null;
    const token = authService.getAccessToken();
    if (!token) return null;
    try {
      const ok = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS);
      if (!ok) return null;
    } catch {
      return null;
    }
    if (typeof NativeModules.Sms?.list !== 'function') return null;
    const scan = await scanInbox(Date.now(), lookbackHours, token, bankProfileId, false, { alerts: false });
    const rows = scan?.bankTxsMap.get(bankProfileId) ?? [];
    return [...rows].sort((x, y) => y.timestamp - x.timestamp);
  },

  /**
   * Scans Android SMS Inbox for recent financial SMS messages
   * and syncs any missing transactions that arrived while the app was asleep or killed.
   * Can be invoked manually for a specific bank profile or across all banks.
   */
  async reconcile(
    force = false,
    lookbackHours = 168,
    targetBankId?: string,
    strictProfilesOnly = false
  ): Promise<{ syncedCount: number; matchedCandidateCount: number } | null> {
    if (Platform.OS !== 'android') {
      return null;
    }

    const currentUser = useAuthStore.getState().user;
    if (currentUser?.role === 'admin' || currentUser?.role === 'superadmin') {
      return null;
    }

    const now = Date.now();
    // Throttle automatic scans to at most once per 60 seconds unless forced (manual is always forced)
    if (!force && now - lastReconcileTime < 60000) {
      return null;
    }

    if (isReconciling) {
      return null;
    }

    const token = authService.getAccessToken();
    if (!token) {
      return null;
    }

    // Check READ_SMS permission
    try {
      const hasPermission = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.READ_SMS
      );
      if (!hasPermission) {
        return null;
      }
    } catch {
      return null;
    }

    const Sms = NativeModules.Sms;
    if (!Sms || typeof Sms.list !== 'function') {
      console.warn('[SMS Catch-up] Native Sms module not available.');
      return null;
    }

    isReconciling = true;
    lastReconcileTime = now;

    try {
      const scan = await scanInbox(now, lookbackHours, token, targetBankId, strictProfilesOnly, { alerts: true });
      if (!scan) return { syncedCount: 0, matchedCandidateCount: 0 };
      const { bankTxsMap, bankProfiles } = scan;

      let totalIngested = 0;
      let totalCandidates = 0;
      for (const list of bankTxsMap.values()) {
        totalCandidates += list.length;
      }

      // Submit extracted transactions to backend (backend deduplicates against active AND soft-deleted transactions)
      for (const [bankProfileId, txList] of bankTxsMap.entries()) {
        if (txList.length === 0) continue;

        // If any transaction in this bank batch has an authoritative available balance from SMS,
        // take the newest one by timestamp to anchor the bank's live balance.
        const txsWithBal = txList
          .filter((t: any) => t.availableBalance !== undefined && !isNaN(t.availableBalance) && t.availableBalance >= 0)
          .sort((a: any, b: any) => (b.timestamp || 0) - (a.timestamp || 0));
        const latestAvailableBalance = txsWithBal.length > 0 ? txsWithBal[0].availableBalance : undefined;

        const isUnassigned = bankProfileId === 'unassigned';
        if (strictProfilesOnly && isUnassigned) {
          continue;
        }
        const bodyPayload: any = {
          bankProfileId: isUnassigned ? null : bankProfileId,
          transactions: txList.map(({ looksRecorded, ...t }) => t),
        };
        // Unassigned review queue transactions MUST NEVER update any bank balance
        if (!isUnassigned && latestAvailableBalance !== undefined) {
          bodyPayload.updatedBalance = latestAvailableBalance;
        }

        try {
          const post = (path: string) =>
            fetch(`${BACKEND_URL}${path}`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(bodyPayload),
            });
          // SMS re-scans use SMS identity rules; older servers only know /sync/ocr-sync
          let res = await post('/sync/sms-catchup');
          if (res.status === 404) {
            res = await post('/sync/ocr-sync');
          }
          // A server older than these fields rejects them: send again without them
          if (res.status === 400) {
            bodyPayload.transactions = txList.map(
              ({ counterpartyKey, looksRecorded, kind, confidence, templateKey, ...t }: any) => t,
            );
            res = await post('/sync/sms-catchup');
            if (res.status === 404) res = await post('/sync/ocr-sync');
          }

          if (res.ok) {
            const resJson = await res.json();
            const addedCount =
              (resJson.addedTransactionsCount || 0) + (resJson.addedIncomeCount || 0);
            totalIngested += addedCount;
          }
        } catch (e: any) {
          console.warn(`[SMS Catch-up] Error syncing for bank ${bankProfileId}:`, e?.message);
        }
      }

      if (targetBankId) {
        const bank = bankProfiles.find((b: any) => b.id === targetBankId);
        if (bank) {
          useBankStore.getState().updateBankProfileState({
            ...bank,
            lastSyncTimestamp: Date.now(),
          });
        }
      }

      const localTxs = useTransactionStore.getState().transactions || [];
      const needsInitialHydration = localTxs.length === 0;

      if (totalIngested > 0 || needsInitialHydration) {
        if (totalIngested > 0) {
          console.log(`[SMS Catch-up] Reconciled and synced ${totalIngested} missing transactions.`);
        } else {
          console.log('[SMS Catch-up] Local transaction store is empty on startup/reinstall; pulling cloud database.');
        }
        await syncService.sync(true);
      } else if (targetBankId) {
        // Trigger a background sync to keep states consistent
        await syncService.sync().catch(() => {});
      }

      this.recordLastOpenTime();
      return { syncedCount: totalIngested, matchedCandidateCount: totalCandidates };
    } catch (err: any) {
      console.warn('[SMS Catch-up] Error during reconciliation:', err?.message || err);
      return null;
    } finally {
      isReconciling = false;
    }
  },
};

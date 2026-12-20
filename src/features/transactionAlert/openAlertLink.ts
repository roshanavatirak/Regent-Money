// Opens what a tapped transaction alert points at (see alertLink.ts). The alert is posted by
// native code, not expo-notifications, so its tap arrives as a deep link: the initial URL on a
// cold start, a Linking "url" event when the app was in the background or open.
import { Linking, Platform } from 'react-native';
import { navigationRef } from '../../navigation/navigationRef';
import { useIncomeStore, useTransactionStore } from '../../store';
import { syncService } from '../../services/syncService';
import { parseAlertLink, findAlertTransaction, type AlertTarget } from './alertLink';

const READY_WAIT_MS = 60_000;

/** Signed in, past consent, and the app's screens are mounted. */
const appReady = () => {
  if (!navigationRef.isReady()) return false;
  const names: string[] = (navigationRef.getRootState() as any)?.routeNames || [];
  return names.includes('TransactionDetail');
};

const waitForApp = async (): Promise<boolean> => {
  const start = Date.now();
  while (!appReady()) {
    if (Date.now() - start > READY_WAIT_MS) return false;
    await new Promise((r) => setTimeout(r, 250));
  }
  return true;
};

const find = (target: Extract<AlertTarget, { kind: 'transaction' }>) =>
  findAlertTransaction(
    target,
    useTransactionStore.getState().transactions as any[],
    useIncomeStore.getState().incomeRecords as any[],
  );

let handling: string | null = null;

async function open(url: string): Promise<void> {
  const target = parseAlertLink(url);
  if (!target || handling === url) return;
  handling = url;
  try {
    if (!(await waitForApp())) return;
    const nav = navigationRef.navigate as any;
    if (target.kind === 'list') {
      nav('AllTransactions');
      return;
    }
    // The alert is posted the moment the server saves the row: the phone may not have it yet
    let tx = find(target);
    if (!tx) {
      await syncService.sync(true).catch(() => {});
      tx = find(target);
    }
    if (tx) nav('TransactionDetail', { transaction: tx });
    else nav('AllTransactions');
  } catch (e: any) {
    console.warn('[TransactionAlert] Could not open the tapped alert:', e?.message);
  } finally {
    handling = null;
  }
}

/** Starts listening; returns the cleanup. Call once, from the root navigator. */
export function initTransactionAlertLinks(): () => void {
  if (Platform.OS !== 'android') return () => {};
  Linking.getInitialURL()
    .then((url) => {
      if (url) open(url);
    })
    .catch(() => {});
  const sub = Linking.addEventListener('url', ({ url }) => {
    open(url);
  });
  return () => sub.remove();
}

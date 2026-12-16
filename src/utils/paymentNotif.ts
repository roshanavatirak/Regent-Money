// Pure helpers for payment-notification detection (no native imports, so they're unit-testable).

export interface SourceLike {
  appName: string;
  installed: boolean;
}

/** Installed apps first, then alphabetical. */
export function sortSources<T extends SourceLike>(sources: T[]): T[] {
  return [...sources].sort(
    (a, b) => Number(b.installed) - Number(a.installed) || a.appName.localeCompare(b.appName)
  );
}

/**
 * Payments read vs. notifications that looked like a payment but couldn't be read.
 * Promos, requests, reminders, OTPs and duplicates count as neither.
 */
export function parseRate(stats: Record<string, Record<string, number>>): { parsed: number; missed: number } {
  let parsed = 0;
  let missed = 0;
  for (const outcomes of Object.values(stats)) {
    parsed += outcomes.parsed ?? 0;
    missed += (outcomes.no_direction ?? 0) + (outcomes.no_amount ?? 0) + (outcomes.no_transaction ?? 0);
  }
  return { parsed, missed };
}

export interface DetectedLike {
  app: string;
  pkg: string;
  postTime: number;
  amount: number;
  type: string;
  merchant: string;
  accountSuffix?: string;
  referenceId?: string | null;
}

const TWO_APPS_WINDOW_MS = 2 * 60_000;
const NO_NAME = new Set(['', 'spends', 'credits', 'merchant', 'directcredit', 'payment', 'moneyreceived', 'upi']);
const compact = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const isRealName = (s: string) => !NO_NAME.has(compact(s)) && !/\d{4,}/.test(s || '');

function namesAgree(a: string, b: string): boolean {
  if (!isRealName(a) || !isRealName(b)) return true;
  const [na, nb] = [compact(a), compact(b)];
  if (na.includes(nb) || nb.includes(na)) return true;
  const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  return words(a).some((w) => nb.includes(w)) || words(b).some((w) => na.includes(w));
}

const differ = (a?: string | null, b?: string | null) => !!a && !!b && a !== b;
const suffix = (s?: string) => (/^\d{4}$/.test(s || '') ? s : undefined);

/**
 * The bank's app and the UPI app both announce one payment: shown as one, with both names
 * ("Paytm, Kotak 811"). Same rules as the server (classifyNotification in sms-dedupe.util.ts);
 * the same app twice is two payments. Newest first, in and out.
 */
export function joinTwoApps<T extends DetectedLike>(newestFirst: readonly T[]): T[] {
  const out: { tx: T; pkgs: Set<string>; at: number }[] = [];
  for (const tx of [...newestFirst].reverse()) {
    const match = out
      .filter(
        (o) =>
          !o.pkgs.has(tx.pkg) &&
          o.tx.type === tx.type &&
          Math.abs(o.tx.amount - tx.amount) < 0.01 &&
          Math.abs(o.at - tx.postTime) <= TWO_APPS_WINDOW_MS &&
          !differ(o.tx.referenceId, tx.referenceId) &&
          !differ(suffix(o.tx.accountSuffix), suffix(tx.accountSuffix)) &&
          namesAgree(o.tx.merchant, tx.merchant),
      )
      .sort((a, b) => Math.abs(a.at - tx.postTime) - Math.abs(b.at - tx.postTime))[0];
    if (!match) {
      out.push({ tx, pkgs: new Set([tx.pkg]), at: tx.postTime });
      continue;
    }
    match.pkgs.add(tx.pkg);
    match.tx = {
      ...match.tx,
      app: `${match.tx.app}, ${tx.app}`,
      merchant: isRealName(match.tx.merchant) ? match.tx.merchant : tx.merchant,
      referenceId: match.tx.referenceId || tx.referenceId,
      accountSuffix: suffix(match.tx.accountSuffix) ?? tx.accountSuffix,
    };
  }
  return out.map((o) => o.tx).reverse();
}

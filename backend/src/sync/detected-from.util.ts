/**
 * How a transaction first reached the app, kept in `detected_from`. Set when the row is created
 * and never changed after: the SMS that later completes a notification's row leaves the app there.
 * NULL: told from the row's id (tx_sms_, tx_manual_...), see src/utils/transactionSource.ts.
 */

/** Scans, as the phone names them (`?from=` on the import endpoints). */
export const SCAN_SOURCES = ['image', 'statement'] as const;
/** Entries the person adds, as the phone names them. */
export const ENTRY_SOURCES = ['manual', 'voice'] as const;

/** One of `allowed`, or null for anything else (an odd value never loses the transaction). */
export const pickSource = (value: unknown, allowed: readonly string[]): string | null =>
  typeof value === 'string' && allowed.includes(value) ? value : null;

/** The app whose notification announced the payment, by Android package. */
export const fromApp = (pkg: string) => `app:${pkg}`;

/** The mailbox the bank's email was read from ("gmail" / "outlook"). */
export const fromMailbox = (provider: string) => `email:${provider}`;

/** A value stored earlier (in a duplicate review), checked before it is written to a row. */
export const storedSource = (value: unknown): string | null =>
  typeof value === 'string' && (/^(app|email):[A-Za-z0-9_.]{1,120}$/.test(value) || pickSource(value, SCAN_SOURCES)) ? value : null;

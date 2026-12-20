// Links carried by the "₹X credited to Kotak" alert that the phone posts itself
// (android/.../TransactionAlert.kt). A tap opens the app with one of:
//   regentmoney://alert/transaction?id=<row id>&ledger=transactions|income
//   regentmoney://alert/transactions   (server too old to send the row's id)
// Pure helpers: no stores or React Native here.

export type AlertTarget =
  | { kind: 'transaction'; id: string; ledger: 'transactions' | 'income' }
  | { kind: 'list' };

const PREFIX = /^regentmoney:\/\/\/?alert\//i;

/** True for any alert link; these are handled here, never by React Navigation's linking. */
export const isAlertLink = (url: string | null | undefined): boolean => !!url && PREFIX.test(url.trim());

export function parseAlertLink(url: string | null | undefined): AlertTarget | null {
  if (!isAlertLink(url)) return null;
  const rest = String(url).trim().replace(PREFIX, '');
  const [path, query = ''] = rest.split('?');
  const route = path.replace(/\/+$/, '').toLowerCase();
  if (route === 'transaction') {
    const params: Record<string, string> = {};
    for (const pair of query.split('&')) {
      if (!pair) continue;
      const [k, v = ''] = pair.split('=');
      try {
        params[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
      } catch {
        // A malformed escape: skip that pair
      }
    }
    const id = (params.id || '').trim();
    if (!id) return { kind: 'list' };
    return { kind: 'transaction', id, ledger: params.ledger === 'income' ? 'income' : 'transactions' };
  }
  return { kind: 'list' };
}

type Row = { id?: string; isDeleted?: boolean; [key: string]: any };

/**
 * The row the alert names, shaped as TransactionDetail expects (like useActivityFeed's items).
 * Looks in the named ledger first, then the other: an SMS may have merged into a row the
 * payment-app notification made in the other store's shape.
 */
export function findAlertTransaction(
  target: { id: string; ledger: 'transactions' | 'income' },
  transactions: readonly Row[] | null | undefined,
  incomeRecords: readonly Row[] | null | undefined,
): Row | null {
  const asDebit = (tx: Row): Row => ({
    ...tx,
    type: tx.type === 'credit' ? 'credit' : 'debit',
    bankProfileId: tx.bankProfileId ?? tx.bank_profile_id ?? null,
  });
  const asCredit = (inc: Row): Row => ({
    ...inc,
    merchant: inc.merchant || inc.source || 'Income',
    source: inc.source || inc.merchant || 'Income',
    type: 'credit',
    bankProfileId: inc.bankProfileId ?? inc.bank_profile_id ?? null,
  });
  const find = (rows: readonly Row[] | null | undefined) =>
    (rows || []).find((r) => r && r.id === target.id && !r.isDeleted) || null;

  const order =
    target.ledger === 'income'
      ? [() => find(incomeRecords), () => find(transactions)]
      : [() => find(transactions), () => find(incomeRecords)];
  const shapes = target.ledger === 'income' ? [asCredit, asDebit] : [asDebit, asCredit];
  for (let i = 0; i < order.length; i++) {
    const row = order[i]();
    if (row) return shapes[i](row);
  }
  return null;
}

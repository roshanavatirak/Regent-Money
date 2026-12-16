// src/utils/savedEntries.ts
//
// The transactions and income on this phone, in the shape duplicateMatch.ts compares with.

import { indexSaved, type SavedEntry, type SavedIndex } from './duplicateMatch';

const refOf = (row: any): string | null => {
  const id = String(row.smsId ?? row.sms_id ?? '');
  return id.startsWith('ref_') ? id.slice(4) : row.referenceId || null;
};

const entry = (row: any, kind: SavedEntry['kind']): SavedEntry => ({
  id: String(row.id),
  kind,
  bankProfileId: row.bankProfileId ?? null,
  amount: Number(row.amount),
  timestamp: Number(row.timestamp),
  referenceId: refOf(row),
  name: row.merchant || row.source || null,
  transfer: !!row.transferGroupId,
});

export function savedEntries(transactions: any[], income: any[]): SavedIndex {
  const live = (r: any) => r?.id && !r.isDeleted && Number(r.amount) > 0;
  return indexSaved([
    ...transactions.filter(live).map((t) => entry(t, t.type === 'credit' ? 'credit' : 'debit')),
    ...income.filter(live).map((i) => entry(i, 'credit')),
  ]);
}

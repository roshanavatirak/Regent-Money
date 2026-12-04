// Rows the re-check removed on its own (see autoFixModel.ts), kept on the phone so each can be
// put back. Undo re-saves the row: the server brings a deleted row back and counts it again.

import { create } from 'zustand';
import { mmkvStorage } from '../../db/mmkv';
import { outbox } from '../../db/outbox';
import { useAuthStore, useIncomeStore, useTransactionStore } from '../../store';
import { syncService } from '../../services/syncService';
import { liveFixes, type AutoFix } from './autoFixModel';

const KEY = 'sms_autofixed';

function load(): AutoFix[] {
  try {
    return liveFixes(mmkvStorage.getObject<AutoFix[]>(KEY) || [], Date.now());
  } catch {
    return [];
  }
}

interface AutoFixState {
  fixes: AutoFix[];
  record: (fixes: AutoFix[]) => void;
  markAllSeen: () => void;
  undo: (rowId: string) => void;
}

export const useAutoFixStore = create<AutoFixState>((set, get) => {
  const save = (fixes: AutoFix[]) => {
    mmkvStorage.setObject(KEY, fixes);
    set({ fixes });
  };
  return {
    fixes: load(),
    record: (fixes) => save(liveFixes([...fixes, ...get().fixes.filter((f) => !fixes.some((n) => n.rowId === f.rowId))], Date.now())),
    markAllSeen: () => {
      if (get().fixes.some((f) => !f.seen)) save(get().fixes.map((f) => (f.seen ? f : { ...f, seen: true })));
    },
    undo: (rowId) => {
      const fix = get().fixes.find((f) => f.rowId === rowId);
      const user = useAuthStore.getState().user;
      if (!fix || !user) return;
      const now = Date.now();
      outbox.enqueue({
        idemKey: `op_autofix_undo_${now}_${Math.random().toString(36).slice(2, 9)}`,
        userId: user.id,
        entity: fix.ledger,
        op: 'upsert',
        entityId: fix.rowId,
        // A deleted row saved again is brought back; 'cleared' so it isn't asked about either
        payload: { status: 'cleared', updatedAt: now },
      });
      const row = { ...fix.row, status: 'cleared', isDeleted: false, updatedAt: now };
      if (fix.ledger === 'income') useIncomeStore.getState().addIncomeRecordState(row as any);
      else useTransactionStore.getState().addTransactionState(row);
      save(get().fixes.filter((f) => f.rowId !== rowId));
      syncService.flushOutbox().catch(() => {});
    },
  };
});

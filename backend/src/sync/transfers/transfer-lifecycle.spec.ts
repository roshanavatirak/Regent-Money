import { LegState, planOtherLeg } from './transfer-lifecycle';
import { TransferLinker } from './transfer-linker';

const leg = (over: Partial<LegState> = {}): LegState => ({
  amount: 15000,
  timestamp: 1_700_000_000_000,
  bankProfileId: 'bank_sbi',
  category: 'self_transfer',
  isDeleted: false,
  ...over,
});
const plan = (after: Partial<LegState>, otherOrigin: 'observed' | 'mirrored', deleteScope?: 'both' | 'this') =>
  planOtherLeg({ before: leg(), after: leg(after), otherOrigin, otherBankProfileId: 'bank_bob', deleteScope });

describe('planOtherLeg', () => {
  it('amount or date: a side the app added follows, a seen side leaves the transfer', () => {
    expect(plan({ amount: 14000 }, 'mirrored')).toEqual({ other: 'keep', follow: { amount: 14000 } });
    expect(plan({ timestamp: 1_700_000_600_000 }, 'mirrored')).toEqual({ other: 'keep', follow: { timestamp: 1_700_000_600_000 } });
    expect(plan({ amount: 14000 }, 'observed')).toEqual({ other: 'unlink' });
  });

  it('nothing that matters changed: nothing happens', () => {
    expect(plan({}, 'observed')).toEqual({ other: 'keep' });
    expect(plan({ amount: 15000.001 }, 'mirrored')).toEqual({ other: 'keep' });
  });

  it('this side moved to another account: the other side points at it', () => {
    expect(plan({ bankProfileId: 'bank_kotak' }, 'observed')).toEqual({ other: 'keep', counterAccountId: 'bank_kotak' });
  });

  it('this side moved to the other side\'s account, or to none: no longer a transfer', () => {
    expect(plan({ bankProfileId: 'bank_bob' }, 'observed')).toEqual({ other: 'unlink' });
    expect(plan({ bankProfileId: null }, 'mirrored')).toEqual({ other: 'delete' });
  });

  it('tagged away from Self transfer: a mirrored side goes, a seen side is re-tagged', () => {
    expect(plan({ category: 'food' }, 'mirrored')).toEqual({ other: 'delete' });
    expect(plan({ category: 'food' }, 'observed')).toEqual({ other: 'unlink', retag: true });
  });

  it('delete: both sides, or only this one (a mirrored side always goes)', () => {
    expect(plan({ isDeleted: true }, 'observed', 'both')).toEqual({ other: 'delete' });
    expect(plan({ isDeleted: true }, 'observed', 'this')).toEqual({ other: 'unlink' });
    expect(plan({ isDeleted: true }, 'mirrored', 'this')).toEqual({ other: 'delete' });
  });
});

/** keepOtherSideTrue against a fake database: the other row, the writes and the balance moves. */
describe('TransferLinker.keepOtherSideTrue', () => {
  const setup = (other: Record<string, any>) => {
    const updates: Array<{ ledger: string; id: string; changes: any }> = [];
    const balances: Array<{ bank: string; delta: number }> = [];
    const m: any = {
      query: jest.fn(async (sql: string) => (/FROM finance\.(income_records|transactions)/.test(sql) ? [other] : [])),
    };
    const linker = new TransferLinker({
      dataSource: { query: jest.fn(async () => []) } as any,
      fieldCipher: {} as any,
      updateLedgerRowWith: async (_m, _u, ledger, id, changes) => {
        updates.push({ ledger, id, changes });
        return true;
      },
      adjustBankBalance: async (_m, _u, bank, delta) => {
        balances.push({ bank, delta });
      },
      logger: { log: () => undefined, warn: () => undefined },
    });
    return { m, linker, updates, balances };
  };
  const income = (over: Record<string, any> = {}) => ({
    id: 'income_xfer_1', bank_profile_id: 'bank_bob', transfer_origin: 'mirrored', status: 'cleared', amount: 15000, enc_amount: null, ...over,
  });
  const before = { ...leg(), transferGroupId: 'xfer_abcdef', transferOrigin: 'observed' as const };

  it('deleting the out side takes the added in side and its money off the other account', async () => {
    const { m, linker, updates, balances } = setup(income());
    await linker.keepOtherSideTrue(m, 'u1', 'transactions', 'tx_1', before, leg({ isDeleted: true }), 'this');
    expect(updates).toEqual([{ ledger: 'income', id: 'income_xfer_1', changes: { isDeleted: true } }]);
    expect(balances).toEqual([{ bank: 'bank_bob', delta: -15000 }]);
  });

  it('"Only this side" on a seen in side: it stays, unlinked, and keeps its money', async () => {
    const { m, linker, updates, balances } = setup(income({ id: 'inc_sms', transfer_origin: 'observed' }));
    await linker.keepOtherSideTrue(m, 'u1', 'transactions', 'tx_1', before, leg({ isDeleted: true }), 'this');
    expect(updates).toEqual([{ ledger: 'income', id: 'inc_sms', changes: { transferGroupId: null, counterAccountId: null } }]);
    expect(balances).toEqual([]);
  });

  it('a new amount moves the added side and the other account by the difference', async () => {
    const { m, linker, updates, balances } = setup(income());
    await linker.keepOtherSideTrue(m, 'u1', 'transactions', 'tx_1', before, leg({ amount: 12000 }));
    expect(updates).toEqual([{ ledger: 'income', id: 'income_xfer_1', changes: { amount: 12000 } }]);
    expect(balances).toEqual([{ bank: 'bank_bob', delta: -3000 }]);
  });

  it('a new amount on a seen pair unlinks both sides, the balance untouched', async () => {
    const { m, linker, updates, balances } = setup(income({ id: 'inc_sms', transfer_origin: 'observed' }));
    await linker.keepOtherSideTrue(m, 'u1', 'transactions', 'tx_1', before, leg({ amount: 12000 }));
    expect(updates.map((u) => u.id)).toEqual(['inc_sms', 'tx_1']);
    expect(updates[1].changes).toEqual({ transferGroupId: null, counterAccountId: null });
    expect(balances).toEqual([]);
  });

  it('a money in still under review never had its amount added, so none is taken off', async () => {
    const { m, linker, balances } = setup(income({ status: 'needs_review' }));
    await linker.keepOtherSideTrue(m, 'u1', 'transactions', 'tx_1', before, leg({ isDeleted: true }), 'both');
    expect(balances).toEqual([]);
  });

  it('a row that was never in a transfer is left alone', async () => {
    const { m, linker } = setup(income());
    const r = await linker.keepOtherSideTrue(m, 'u1', 'transactions', 'tx_1', { ...before, transferGroupId: null }, leg({ isDeleted: true }));
    expect(r).toBeNull();
    expect(m.query).not.toHaveBeenCalled();
  });
});

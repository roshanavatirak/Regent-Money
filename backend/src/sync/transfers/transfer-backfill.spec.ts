import { GroupRow, originsAfter, planGroupFixes, planMerges } from './transfer-backfill';
import { LegRow } from './transfer-rules';

const T0 = Date.UTC(2026, 10, 20, 9, 0);
const MIN = 60 * 1000;

const row = (over: Partial<GroupRow>): GroupRow => ({
  id: 'tx_sms_1',
  ledger: 'transactions',
  groupId: 'xfer_aaaaaa',
  bankProfileId: 'bank_sbi',
  amount: 15000,
  timestamp: T0,
  text: 'UPI/BOB',
  counterAccountId: null,
  transferOrigin: null,
  ...over,
});

describe('planGroupFixes', () => {
  it('a pair the phone made: the added "From …" entry is mirrored, the SMS side observed, both point at each other', () => {
    const out = row({});
    const added = row({ id: 'inc_manual_1', ledger: 'income', bankProfileId: 'bank_bob', text: 'From State Bank of India ••4020' });
    expect(planGroupFixes([out, added])).toEqual([
      { id: 'tx_sms_1', ledger: 'transactions', changes: { counterAccountId: 'bank_bob', transferOrigin: 'observed' }, reason: 'fill_in' },
      { id: 'inc_manual_1', ledger: 'income', changes: { counterAccountId: 'bank_sbi', transferOrigin: 'mirrored' }, reason: 'fill_in' },
    ]);
  });

  it('both sides from a statement import with app labels: neither is called added', () => {
    const a = row({ id: 'tx_ocr_1', text: 'To Bank of Baroda' });
    const b = row({ id: 'income_ocr_1', ledger: 'income', bankProfileId: 'bank_bob', text: 'From State Bank of India' });
    const fixes = planGroupFixes([a, b]);
    expect(fixes.map((f) => f.changes.transferOrigin)).toEqual(['observed', 'observed']);
  });

  it('a user-typed entry is never called added, whatever its text', () => {
    const a = row({});
    const b = row({ id: 'inc_sms_4', ledger: 'income', bankProfileId: 'bank_bob', text: 'From SBI' });
    expect(planGroupFixes([a, b]).every((f) => f.changes.transferOrigin === 'observed')).toBe(true);
  });

  it('an extra row in the same table leaves the group; the closest same-amount pair stays', () => {
    const out = row({});
    const near = row({ id: 'inc_near', ledger: 'income', bankProfileId: 'bank_bob', timestamp: T0 + 2 * MIN });
    const far = row({ id: 'inc_far', ledger: 'income', bankProfileId: 'bank_kotak', timestamp: T0 + 60 * MIN });
    const fixes = planGroupFixes([out, near, far]);
    expect(fixes.find((f) => f.id === 'inc_far')).toEqual({
      id: 'inc_far', ledger: 'income', changes: { transferGroupId: null, counterAccountId: null }, reason: 'extra_in_group',
    });
    expect(fixes.find((f) => f.id === 'tx_sms_1')?.changes.counterAccountId).toBe('bank_bob');
  });

  it('a side whose other side is gone leaves the group', () => {
    expect(planGroupFixes([row({})])).toEqual([
      { id: 'tx_sms_1', ledger: 'transactions', changes: { transferGroupId: null, counterAccountId: null }, reason: 'other_side_gone' },
    ]);
  });

  it('running again changes nothing', () => {
    const out = row({ counterAccountId: 'bank_bob', transferOrigin: 'observed' });
    const inc = row({ id: 'inc_manual_1', ledger: 'income', bankProfileId: 'bank_bob', counterAccountId: 'bank_sbi', transferOrigin: 'mirrored', text: 'From SBI' });
    expect(planGroupFixes([out, inc])).toEqual([]);
  });
});

describe('originsAfter', () => {
  it('reports the new origins and drops rows leaving a group', () => {
    const rows = [row({}), row({ id: 'inc_manual_1', ledger: 'income', bankProfileId: 'bank_bob', text: 'From SBI' }), row({ id: 'tx_lone', groupId: 'xfer_bbbbbb' })];
    const origins = originsAfter(rows, planGroupFixes(rows));
    expect(origins.get('inc_manual_1')).toBe('mirrored');
    expect(origins.has('tx_lone')).toBe(false);
  });
});

describe('planMerges', () => {
  const mirror: LegRow = {
    id: 'inc_manual_1', kind: 'credit', amount: 15000, timestamp: T0, bankProfileId: 'bank_bob', transferGroupId: 'xfer_aaaaaa', transferOrigin: 'mirrored',
  };
  const sms = (over: Partial<LegRow> = {}): LegRow => ({
    id: 'inc_sms_9', kind: 'credit', amount: 15000, timestamp: T0 + 5 * MIN, bankProfileId: 'bank_bob', category: 'money_received', ...over,
  });

  it('the other bank\'s SMS saved on its own replaces the added side', () => {
    expect(planMerges([mirror], [sms()])).toEqual([{ mirror, real: sms() }]);
  });

  it('never salary or a different account, and one real entry per added side', () => {
    expect(planMerges([mirror], [sms({ category: 'salary' })])).toEqual([]);
    expect(planMerges([mirror], [sms({ bankProfileId: 'bank_kotak' })])).toEqual([]);
    expect(planMerges([mirror], [sms(), sms({ id: 'inc_sms_10', timestamp: T0 + 9 * MIN })])).toHaveLength(1);
  });
});

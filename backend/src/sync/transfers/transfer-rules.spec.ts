import {
  accountForCounterparty,
  findMirrorToAdopt,
  LegRow,
  OwnAccount,
  OTHER_SIDE_WINDOW_MS,
  pickOtherLeg,
  transferSignal,
} from './transfer-rules';

const SBI: OwnAccount = { id: 'bank_sbi', accountNumberSuffix: '4020', upiId: 'me@oksbi' };
const BOB: OwnAccount = { id: 'bank_bob', accountNumberSuffix: '6002', upiId: null };
const KOTAK: OwnAccount = { id: 'bank_kotak', accountNumberSuffix: '1188', upiId: 'me@kotak' };
const CASH: OwnAccount = { id: 'cash_1', isCash: true };
const accounts = [SBI, BOB, KOTAK, CASH];

const T0 = Date.UTC(2026, 11, 6, 17, 9);
const MIN = 60 * 1000;

const out = (over: Partial<LegRow> = {}): LegRow => ({
  id: 'tx_1', kind: 'debit', amount: 15000, timestamp: T0, bankProfileId: SBI.id, category: 'self_transfer', ...over,
});
const inc = (over: Partial<LegRow> = {}): LegRow => ({
  id: 'inc_1', kind: 'credit', amount: 15000, timestamp: T0 + 2 * MIN, bankProfileId: BOB.id, category: 'money_received', ...over,
});

describe('accountForCounterparty', () => {
  it('finds the own account by last 4 digits or UPI ID, never the row\'s own account', () => {
    expect(accountForCounterparty('acct:6002', accounts, SBI.id)?.id).toBe(BOB.id);
    expect(accountForCounterparty('vpa:me@kotak', accounts, SBI.id)?.id).toBe(KOTAK.id);
    expect(accountForCounterparty('acct:4020', accounts, SBI.id)).toBeNull();
    expect(accountForCounterparty('vpa:friend@okaxis', accounts, SBI.id)).toBeNull();
    expect(accountForCounterparty(null, accounts, SBI.id)).toBeNull();
  });

  it('gives up when two accounts share the digits', () => {
    const twin = { id: 'bank_twin', accountNumberSuffix: '96002' };
    expect(accountForCounterparty('acct:6002', [...accounts, twin], SBI.id)).toBeNull();
  });
});

describe('transferSignal', () => {
  it('a self_transfer tag is a transfer with the other account unknown', () => {
    expect(transferSignal(out(), accounts)).toEqual({ isTransfer: true, otherAccountId: null });
  });
  it('a payment to one of the user\'s own accounts is a transfer to that account', () => {
    expect(transferSignal(out({ category: 'miscellaneous', counterpartyKey: 'acct:6002' }), accounts)).toEqual({
      isTransfer: true,
      otherAccountId: BOB.id,
    });
  });
  it('an ordinary payment is not', () => {
    expect(transferSignal(out({ category: 'food', counterpartyKey: 'vpa:swiggy@icici' }), accounts).isTransfer).toBe(false);
  });
});

describe('pickOtherLeg', () => {
  it('links the money in that arrived minutes later in another account', () => {
    const r = pickOtherLeg(out(), [inc()], accounts);
    expect(r.kind).toBe('match');
    if (r.kind === 'match') expect(r.row.id).toBe('inc_1');
  });

  it('only looks in the named other account when it is known', () => {
    expect(pickOtherLeg(out(), [inc()], accounts, KOTAK.id).kind).toBe('none');
  });

  it('skips rows in the same account, of the same kind, deleted, or already in a transfer', () => {
    const rows = [
      inc({ id: 'same_acct', bankProfileId: SBI.id }),
      { ...inc({ id: 'same_kind' }), kind: 'debit' as const },
      inc({ id: 'deleted', isDeleted: true }),
      inc({ id: 'linked', transferGroupId: 'xfer_abcdef' }),
      inc({ id: 'other_amount', amount: 15000.5 }),
    ];
    expect(pickOtherLeg(out(), rows, accounts).kind).toBe('none');
  });

  it('respects the 2-day window, and a week when the reference matches', () => {
    const late = inc({ timestamp: T0 + OTHER_SIDE_WINDOW_MS + MIN });
    expect(pickOtherLeg(out(), [late], accounts).kind).toBe('none');
    const lateSameRef = inc({ timestamp: T0 + 4 * 24 * 60 * MIN, referenceId: 'UTR123456' });
    expect(pickOtherLeg(out({ referenceId: 'UTR123456' }), [lateSameRef], accounts).kind).toBe('match');
  });

  it('a different reference on both sides means two different payments', () => {
    expect(pickOtherLeg(out({ referenceId: 'AAA111' }), [inc({ referenceId: 'BBB222' })], accounts).kind).toBe('none');
  });

  it('the same reference wins over a closer row', () => {
    const close = inc({ id: 'close', timestamp: T0 + MIN });
    const ref = inc({ id: 'ref', timestamp: T0 + 6 * 60 * MIN, referenceId: 'UTR9' });
    const r = pickOtherLeg(out({ referenceId: 'UTR9' }), [close, ref], accounts);
    expect(r.kind === 'match' && r.row.id).toBe('ref');
  });

  it('never takes salary, interest, cashback or friends\' money as the other side', () => {
    expect(pickOtherLeg(out(), [inc({ category: 'salary' })], accounts).kind).toBe('none');
    expect(pickOtherLeg(out(), [inc({ category: 'peer_lent_repaid' })], accounts).kind).toBe('none');
  });

  it('two equally likely rows at the same moment link neither', () => {
    const a = inc({ id: 'a', bankProfileId: BOB.id });
    const b = inc({ id: 'b', bankProfileId: KOTAK.id });
    expect(pickOtherLeg(out(), [a, b], accounts).kind).toBe('ambiguous');
  });

  it('of two equally likely rows, a clearly closer one wins', () => {
    const near = inc({ id: 'near', timestamp: T0 + MIN });
    const far = inc({ id: 'far', bankProfileId: KOTAK.id, timestamp: T0 + 5 * 60 * MIN });
    const r = pickOtherLeg(out(), [far, near], accounts);
    expect(r.kind === 'match' && r.row.id).toBe('near');
  });

  it('prefers the account the counterparty points at', () => {
    const bob = inc({ id: 'bob', bankProfileId: BOB.id });
    const kotak = inc({ id: 'kotak', bankProfileId: KOTAK.id });
    const r = pickOtherLeg(out({ counterpartyKey: 'acct:1188' }), [bob, kotak], accounts);
    expect(r.kind === 'match' && r.row.id).toBe('kotak');
  });
});

describe('findMirrorToAdopt', () => {
  const mirror = inc({ id: 'mirror', transferGroupId: 'xfer_abcdef', transferOrigin: 'mirrored', category: 'self_transfer' });

  it('a later SMS for the same money in fills in the side the app added', () => {
    expect(findMirrorToAdopt(inc({ id: 'sms', timestamp: T0 + 30 * MIN }), [mirror])?.id).toBe('mirror');
  });

  it('never adopts an observed side, another account, or another amount', () => {
    const observed = { ...mirror, transferOrigin: 'observed' as const };
    expect(findMirrorToAdopt(inc({ id: 'sms' }), [observed])).toBeNull();
    expect(findMirrorToAdopt(inc({ id: 'sms', bankProfileId: KOTAK.id }), [mirror])).toBeNull();
    expect(findMirrorToAdopt(inc({ id: 'sms', amount: 14000 }), [mirror])).toBeNull();
    // The mirror is at T0 + 2 min: this one is just over 2 days after it
    expect(findMirrorToAdopt(inc({ id: 'sms', timestamp: T0 + 3 * MIN + OTHER_SIDE_WINDOW_MS }), [mirror])).toBeNull();
  });
});

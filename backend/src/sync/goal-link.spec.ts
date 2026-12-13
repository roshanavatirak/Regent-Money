import {
  freeBalance,
  hasPayment,
  parseGoalLink,
  savedFromEntries,
  statusFor,
  withoutPayment,
} from './goal-link';

describe('goal-link helpers', () => {
  const entries = [
    {
      id: 'e1',
      amount: 30000,
      at: '2026-12-10',
      type: 'save',
      sourceTxnId: 'inc_1',
      sourceKind: 'income' as const,
    },
    { id: 'e2', amount: '5000', at: '2026-12-06', type: 'save' },
    {
      id: 'e3',
      amount: 8000,
      at: '2026-12-12',
      type: 'withdraw',
      sourceTxnId: 'txn_9',
      sourceKind: 'transaction' as const,
    },
  ];

  it('adds savings and takes out withdrawals', () => {
    expect(savedFromEntries(entries)).toBe(27000);
    expect(savedFromEntries([])).toBe(0);
    expect(
      savedFromEntries([
        { id: 'w', amount: 10, at: '2026-01-01', type: 'withdraw' },
      ]),
    ).toBe(0);
  });

  it('drops only the entry from that payment', () => {
    const left = withoutPayment(entries, 'inc_1');
    expect(left.map((e) => e.id)).toEqual(['e2', 'e3']);
    expect(savedFromEntries(left)).toBe(0);
    expect(hasPayment(entries, 'txn_9')).toBe(true);
    expect(hasPayment(left, 'inc_1')).toBe(false);
  });

  it('moves the status across the target', () => {
    expect(statusFor('active', 100, 100)).toBe('achieved');
    expect(statusFor('achieved', 50, 100)).toBe('active');
    expect(statusFor('paused', 200, 100)).toBe('paused');
  });

  it('reads an unlink', () => {
    expect(
      parseGoalLink({ txnId: 'inc_1', kind: 'income', goalId: null }),
    ).toEqual({ txnId: 'inc_1', kind: 'income', goalId: null });
  });

  it('reads a link and cleans it', () => {
    expect(
      parseGoalLink({
        txnId: 'txn_9',
        kind: 'transaction',
        goalId: 'goal_1',
        amount: '8000.456',
        type: 'withdraw',
        at: '2026-12-12T10:00:00Z',
        note: '  Croma  ',
      }),
    ).toEqual({
      txnId: 'txn_9',
      kind: 'transaction',
      goalId: 'goal_1',
      amount: 8000.46,
      type: 'withdraw',
      entryId: undefined,
      note: 'Croma',
      at: '2026-12-12',
    });
  });

  it('refuses a bad body', () => {
    expect(parseGoalLink({ kind: 'income', goalId: 'g' })).toBe(
      'Send the payment id.',
    );
    expect(parseGoalLink({ txnId: 'x', kind: 'card', goalId: 'g' })).toBe(
      'Send the payment kind.',
    );
    expect(
      parseGoalLink({ txnId: 'x', kind: 'income', goalId: 'g', amount: 0 }),
    ).toBe('Amount must be greater than 0.');
    expect(
      parseGoalLink({
        txnId: 'x',
        kind: 'income',
        goalId: 'bad id!',
        amount: 5,
      }),
    ).toBe('Choose a goal.');
  });

  it('works out what is free for goals', () => {
    expect(freeBalance(30000, 20000)).toBe(10000);
    expect(freeBalance(30000, 35000)).toBe(0);
    expect(freeBalance(100.1, 0.05)).toBe(100.05);
  });
});

import { dueMonthOf, isEmptyEntry, isPfAccount, normaliseAmounts, pfAccountId, pfTotals, splitTotal, uanLast4 } from './pf.util';

describe('PF account rules', () => {
  it('recognises the PF account by type or id', () => {
    expect(isPfAccount({ accountType: 'PF' })).toBe(true);
    expect(isPfAccount({ account_type: 'pf' })).toBe(true);
    expect(isPfAccount({ id: pfAccountId('u1') })).toBe(true);
    expect(isPfAccount({ id: 'bank_1', accountType: 'Savings' })).toBe(false);
    expect(isPfAccount({ id: 'cash_u1', accountType: 'Cash' })).toBe(false);
    expect(isPfAccount(null)).toBe(false);
  });

  it('keeps only the fields each kind uses, never negative', () => {
    expect(normaliseAmounts('contribution', { you: 2568, company: '785', pension: 1783, amount: 99, salary: 21403 })).toEqual({
      you: 2568,
      company: 785,
      pension: 1783,
      amount: 0,
      salary: 21403,
    });
    expect(normaliseAmounts('interest', { you: 5, amount: '1,250.50' })).toEqual({ you: 0, company: 0, pension: 0, amount: 1250.5, salary: null });
    expect(normaliseAmounts('withdrawal', { amount: -400 })).toEqual({ you: 0, company: 0, pension: 0, amount: 0, salary: null });
    expect(isEmptyEntry(normaliseAmounts('withdrawal', { amount: -400 }))).toBe(true);
  });

  it('works out savings and pension like the passbook (Nov + Dec 2026 sample)', () => {
    const t = pfTotals([
      { kind: 'contribution', ...normaliseAmounts('contribution', { you: 1600, company: 489, pension: 1111 }) },
      { kind: 'contribution', ...normaliseAmounts('contribution', { you: 2568, company: 785, pension: 1783 }) },
    ]);
    expect(t).toEqual({ you: 4168, company: 1274, interest: 0, withdrawn: 0, savings: 5442, pension: 2894 });
  });

  it('adds interest and takes off withdrawals, but never touches pension', () => {
    const t = pfTotals([
      { kind: 'opening', ...normaliseAmounts('opening', { you: 10000, company: 3000, pension: 6000 }) },
      { kind: 'interest', ...normaliseAmounts('interest', { amount: 1072.5 }) },
      { kind: 'withdrawal', ...normaliseAmounts('withdrawal', { amount: 5000 }) },
    ]);
    expect(t.savings).toBe(9072.5);
    expect(t.pension).toBe(6000);
  });

  it('reads months as YYYY-MM, including the passbook form', () => {
    expect(dueMonthOf('202612')).toBe('2026-12');
    expect(dueMonthOf('2026-11')).toBe('2026-11');
    expect(dueMonthOf('2026-13')).toBeNull();
    expect(dueMonthOf('12-2026')).toBeNull();
    expect(dueMonthOf(undefined)).toBeNull();
  });

  it('keeps only the last 4 digits of a PF number', () => {
    expect(uanLast4('1024 0904 5458')).toBe('5458');
    expect(uanLast4('545')).toBeNull();
  });

  it('splits an SMS total like the passbook (Dec 2026: ₹5,136 → 2,568 / 785 / 1,783)', () => {
    expect(splitTotal(5136, '2026-12')).toEqual({ you: 2568, company: 785, pension: 1783 });
    // Before the ceiling rose, pension stops at ₹1,250
    expect(splitTotal(12000, '2026-06')).toEqual({ you: 6000, company: 4750, pension: 1250 });
    // An earlier month's proportions win (e.g. higher-pension option)
    expect(splitTotal(1000, '2026-12', { you: 500, company: 100, pension: 400 })).toEqual({ you: 500, company: 100, pension: 400 });
  });
});

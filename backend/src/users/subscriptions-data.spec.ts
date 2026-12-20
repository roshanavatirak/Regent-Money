import {
  cleanSubscriptionsData,
  parseSubscriptionsData,
} from './subscriptions-data';

const sub = (extra: Record<string, unknown> = {}) => ({
  id: 'sub_1',
  name: 'Netflix',
  amount: 649,
  cycle: 'monthly',
  nextRenewal: '2026-12-22',
  bankProfileId: 'bank_1',
  reminder: { on: true, daysBefore: 3, time: '09:00' },
  source: 'auto',
  matchKey: 'netflix com',
  createdAt: 1,
  updatedAt: 2,
  ...extra,
});

describe('subscriptions data', () => {
  it('keeps a valid list as sent', () => {
    const out = cleanSubscriptionsData({
      subscriptions: [sub()],
      dismissed: ['swiggy one'],
      updatedAt: 10,
    });
    expect(out).toEqual({
      subscriptions: [sub()],
      dismissed: ['swiggy one'],
      updatedAt: 10,
    });
  });

  it('drops broken entries and duplicate ids, fixes bad reminder values', () => {
    const out = cleanSubscriptionsData({
      subscriptions: [
        sub(),
        sub(), // same id
        sub({ id: 'x', amount: -5 }),
        sub({ id: 'y', nextRenewal: 'soon' }),
        sub({ id: 'z', name: '' }),
        sub({
          id: 'w',
          cycle: 'daily',
          reminder: { on: false, daysBefore: 99, time: '25:00' },
        }),
      ],
      updatedAt: 10,
    });
    expect(out?.subscriptions.map((s) => s.id)).toEqual(['sub_1', 'w']);
    expect(out?.subscriptions[1]).toMatchObject({
      cycle: 'monthly',
      reminder: { on: false, daysBefore: 1, time: '09:00' },
    });
    expect(out?.dismissed).toEqual([]);
  });

  it('is not a copy without updatedAt or a list', () => {
    expect(cleanSubscriptionsData({ subscriptions: [sub()] })).toBeNull();
    expect(cleanSubscriptionsData({ updatedAt: 5 })).toBeNull();
    expect(cleanSubscriptionsData('nope')).toBeNull();
  });

  it('bounds the list', () => {
    const many = Array.from({ length: 150 }, (_, i) => sub({ id: `s${i}` }));
    expect(
      cleanSubscriptionsData({ subscriptions: many, updatedAt: 1 })
        ?.subscriptions,
    ).toHaveLength(100);
  });

  it('parses what was stored, and survives bad text', () => {
    const stored = JSON.stringify({
      subscriptions: [sub()],
      dismissed: [],
      updatedAt: 3,
    });
    expect(parseSubscriptionsData(stored)?.subscriptions).toHaveLength(1);
    expect(parseSubscriptionsData('{oops')).toBeNull();
    expect(parseSubscriptionsData(null)).toBeNull();
  });
});

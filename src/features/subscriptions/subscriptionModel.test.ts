import assert from 'node:assert';
import { test } from 'node:test';
import {
  addCycles,
  upcomingRenewal,
  subscriptionTotals,
  nextReminderAt,
  reminderText,
  reminderLabel,
  timeLabel,
  findSubscriptions,
  paymentsOf,
  niceServiceName,
  DEFAULT_REMINDER,
  type Subscription,
} from './subscriptionModel.ts';

const sub = (extra: Partial<Subscription> = {}): Subscription => ({
  id: 's1',
  name: 'Netflix',
  amount: 649,
  cycle: 'monthly',
  nextRenewal: '2026-12-22',
  reminder: { on: true, daysBefore: 3, time: '09:00' },
  source: 'manual',
  createdAt: 0,
  updatedAt: 0,
  ...extra,
});

test('addCycles: months keep the day, short months use their last day', () => {
  assert.strictEqual(addCycles('2026-12-22', 'monthly'), '2027-01-22');
  assert.strictEqual(addCycles('2027-01-31', 'monthly'), '2027-02-28');
  assert.strictEqual(addCycles('2027-01-31', 'monthly', 2), '2027-03-31');
  assert.strictEqual(addCycles('2026-12-22', 'weekly'), '2026-12-29');
  assert.strictEqual(addCycles('2026-12-22', 'quarterly'), '2027-03-22');
  assert.strictEqual(addCycles('2026-03-14', 'yearly'), '2027-03-14');
});

test('upcomingRenewal: a passed date moves on by whole cycles', () => {
  assert.strictEqual(upcomingRenewal(sub(), '2026-12-19'), '2026-12-22');
  assert.strictEqual(upcomingRenewal(sub(), '2026-12-22'), '2026-12-22');
  assert.strictEqual(upcomingRenewal(sub({ nextRenewal: '2026-10-22' }), '2026-12-23'), '2027-01-22');
});

test('subscriptionTotals: monthly equivalent of every cycle, stopped ones left out', () => {
  const t = subscriptionTotals([
    sub({ amount: 649 }),
    sub({ id: 'p', amount: 1499, cycle: 'yearly' }),
    sub({ id: 'z', amount: 99, stoppedAt: 1 }),
  ]);
  assert.strictEqual(t.count, 2);
  assert.strictEqual(t.monthly, Math.round(649 + 1499 / 12));
});

test('nextReminderAt: days before at the chosen time, skipping one already past', () => {
  const at = nextReminderAt(sub(), new Date(2026, 11, 18, 10, 0));
  assert.deepStrictEqual(at, new Date(2026, 11, 19, 9, 0));
  // 3 days before 22 Dec at 9:00 has passed: the next one is before 22 Jan
  const later = nextReminderAt(sub(), new Date(2026, 11, 19, 9, 30));
  assert.deepStrictEqual(later, new Date(2027, 0, 19, 9, 0));
  assert.strictEqual(nextReminderAt(sub({ reminder: { ...DEFAULT_REMINDER, on: false } }), new Date(2026, 11, 1)), null);
  assert.strictEqual(nextReminderAt(sub({ stoppedAt: 5 }), new Date(2026, 11, 1)), null);
});

test('reminder words', () => {
  const t = reminderText(sub(), new Date(2026, 11, 19, 9, 0), 'HDFC ••4821');
  assert.strictEqual(t.title, 'Netflix renews in 3 days');
  assert.match(t.body, /^₹649 from HDFC ••4821 on /);
  assert.strictEqual(reminderLabel({ on: true, daysBefore: 0, time: '09:00' }), 'On the day');
  assert.strictEqual(reminderLabel({ on: true, daysBefore: 1, time: '09:00' }), '1 day before');
  assert.strictEqual(reminderLabel({ on: false, daysBefore: 3, time: '09:00' }), 'Off');
  assert.strictEqual(timeLabel('09:00'), '9:00 AM');
  assert.strictEqual(timeLabel('19:30'), '7:30 PM');
  assert.strictEqual(timeLabel('00:15'), '12:15 AM');
});

const pay = (merchant: string, amount: number, y: number, m: number, d: number, category = '') => ({
  merchant,
  amount,
  category,
  type: 'debit',
  timestamp: new Date(y, m, d, 10).getTime(),
});

test('findSubscriptions: monthly services and Subscriptions tags, minus added and turned-down ones', () => {
  const now = new Date(2026, 11, 19).getTime();
  const txs = [
    pay('NETFLIX COM', 649, 2026, 9, 22), pay('NETFLIX COM', 649, 2026, 10, 22), pay('NETFLIX COM', 649, 2026, 11, 22 - 5),
    pay('Swiggy One', 99, 2026, 9, 14, 'subscriptions'), pay('Swiggy One', 99, 2026, 10, 14, 'subscriptions'),
    pay('Landlord', 15000, 2026, 9, 1), pay('Landlord', 15000, 2026, 10, 1),
    pay('Zomato', 400, 2026, 10, 3, 'food'),
  ];
  const found = findSubscriptions(txs, [], [], now);
  assert.deepStrictEqual(found.map((f) => f.key).sort(), ['netflix com', 'swiggy one']);
  const nf = found.find((f) => f.key === 'netflix com')!;
  assert.strictEqual(nf.amount, 649);
  assert.strictEqual(nf.paidOn.length, 3);
  assert.ok(nf.nextRenewal > '2026-12-19');
  // Added, or turned down: not offered again
  assert.deepStrictEqual(findSubscriptions(txs, [sub({ matchKey: 'netflix com' })], ['swiggy one'], now), []);
});

test('paymentsOf: by merchant when found in payments, by name when typed', () => {
  const txs = [pay('NETFLIX COM', 649, 2026, 10, 22), pay('Netflix', 649, 2026, 9, 22), pay('Netflixer Shop', 50, 2026, 9, 1)];
  assert.strictEqual(paymentsOf(sub({ matchKey: 'netflix com' }), txs).length, 1);
  assert.strictEqual(paymentsOf(sub(), txs).length, 2);
});

test('niceServiceName', () => {
  assert.strictEqual(niceServiceName('NETFLIX.COM'), 'Netflix');
  assert.strictEqual(niceServiceName('Swiggy One'), 'Swiggy One');
  assert.strictEqual(niceServiceName('NETFLIX COM'), 'Netflix');
});

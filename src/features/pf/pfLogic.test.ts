import assert from 'node:assert';
import { test } from 'node:test';
import {
  epfoGap,
  financialYear,
  missedMonths,
  quietSince,
  monthFromSlip,
  withdrawalCredit,
  taxableContribution,
  interestEstimate,
  interestThisYear,
  isPfProfile,
  monthLabel,
  pensionCeiling,
  pensionProgress,
  shiftMonth,
  sortEntries,
  splitFromSalary,
  yearStrip,
  type PfEntry,
} from './pfLogic.ts';

const entry = (p: Partial<PfEntry>): PfEntry => ({
  id: p.id || 'e',
  kind: 'contribution',
  dueMonth: null,
  postedAt: 0,
  source: 'manual',
  you: 0,
  company: 0,
  pension: 0,
  amount: 0,
  salary: null,
  ...p,
});

test('the PF account is recognised by type or id, and nothing else is', () => {
  assert.equal(isPfProfile({ accountType: 'PF' }), true);
  assert.equal(isPfProfile({ id: 'pf_u1' }), true);
  assert.equal(isPfProfile({ id: 'cash_u1', accountType: 'Cash' }), false);
  assert.equal(isPfProfile({ id: 'bank_x', accountType: 'Savings' }), false);
  assert.equal(isPfProfile(null), false);
});

test('salary split matches the real passbook (Nov and Dec 2026)', () => {
  assert.deepEqual(splitFromSalary(13333, '2026-11'), { you: 1600, company: 489, pension: 1111 });
  assert.deepEqual(splitFromSalary(21403, '2026-12'), { you: 2568, company: 785, pension: 1783 });
});

test('pension stops at the wage ceiling, which rose in September 2026', () => {
  assert.equal(pensionCeiling('2026-08'), 15000);
  assert.equal(pensionCeiling('2026-10'), 25000);
  assert.deepEqual(splitFromSalary(50000, '2026-06'), { you: 6000, company: 4750, pension: 1250 });
  assert.equal(splitFromSalary(50000, '2026-12').pension, 2083);
});

test('months', () => {
  assert.equal(monthLabel('2026-12'), 'December 2026');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.deepEqual(financialYear(new Date(2027, 1, 10)).slice(0, 2), ['2026-04', '2026-05']);
  assert.equal(financialYear(new Date(2026, 11, 12))[11], '2027-03');
});

test('year strip: added, missing since the first month, future, and before', () => {
  const entries = [entry({ dueMonth: '2026-10' }), entry({ dueMonth: '2026-12' })];
  const strip = yearStrip(entries, new Date(2026, 11, 12));
  const state = Object.fromEntries(strip.map((s) => [s.key, s.state]));
  assert.equal(state['2026-09'], 'before');
  assert.equal(state['2026-10'], 'added');
  assert.equal(state['2026-11'], 'missing');
  assert.equal(state['2026-12'], 'added');
  assert.equal(state['2027-01'], 'future');
  assert.equal(strip[0].letter, 'A');
});

test('interest counts only this financial year', () => {
  const now = new Date(2026, 11, 12);
  const entries = [
    entry({ kind: 'interest', amount: 900, postedAt: new Date(2026, 6, 1).getTime() }),
    entry({ kind: 'interest', amount: 500, postedAt: new Date(2026, 1, 1).getTime() }),
  ];
  assert.equal(interestThisYear(entries, now), 900);
});

test('years to 58', () => {
  assert.deepEqual(pensionProgress(23), { share: 5 / 40, yearsLeft: 35 });
  assert.equal(pensionProgress(null), null);
  assert.deepEqual(pensionProgress(70), { share: 1, yearsLeft: 0 });
});

test('newest month first, other entries by their date', () => {
  const sorted = sortEntries([
    entry({ id: 'nov', dueMonth: '2026-11', postedAt: 5 }),
    entry({ id: 'int', kind: 'interest', postedAt: new Date(2026, 6, 1).getTime() }),
    entry({ id: 'dec', dueMonth: '2026-12', postedAt: 1 }),
  ]);
  assert.deepEqual(sorted.map((e) => e.id), ['dec', 'nov', 'int']);
});

test('interest by March from the real passbook months (Nov + Dec 2026) is about ₹127', () => {
  const entries = [
    entry({ id: 'nov', dueMonth: '2026-11', you: 1600, company: 489, pension: 1111 }),
    entry({ id: 'dec', dueMonth: '2026-12', you: 2568, company: 785, pension: 1783 }),
  ];
  // Dec earns on Nov's ₹2,089; Jan–Mar earn on ₹5,442. Pension never earns here.
  assert.equal(interestEstimate(entries, new Date(2026, 11, 12)), Math.round((2089 + 5442 * 3) * 0.0825 / 12));
  assert.equal(interestEstimate([], new Date(2026, 11, 12)), 0);
});

test('money taken out stops earning from its month', () => {
  const opening = entry({ kind: 'opening', you: 12000, postedAt: new Date(2026, 2, 10).getTime() });
  const out = entry({ kind: 'withdrawal', amount: 12000, postedAt: new Date(2026, 9, 5).getTime() });
  // Earns April–September (6 months) on ₹12,000, nothing after
  assert.equal(interestEstimate([opening, out], new Date(2026, 11, 12)), Math.round(12000 * 0.0825 / 12 * 6));
});

test('EPFO balance shows only when it differs and is not older than the newest month', () => {
  const dec = entry({ id: 'dec', dueMonth: '2026-12', you: 2568, company: 785, pension: 1783, postedAt: 1000 });
  const totals = { you: 2568, company: 785, interest: 0, withdrawn: 0, savings: 3353, pension: 1783 };
  assert.deepEqual(epfoGap({ epfo: { balance: 5442, at: 2000 }, totals, entries: [dec] }), { balance: 5442, gap: 2089, at: 2000 });
  assert.equal(epfoGap({ epfo: { balance: 5442, at: 500 }, totals, entries: [dec] }), null);
  assert.equal(epfoGap({ epfo: { balance: 3353.4, at: 2000 }, totals, entries: [dec] }), null);
  assert.equal(epfoGap({ epfo: null, totals, entries: [dec] }), null);
});

test('Rule 9D: only your own contributions above ₹2.5 lakh this year count', () => {
  const now = new Date(2026, 11, 12);
  const months = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
  const big = months.map((m, i) => entry({ id: `m${i}`, dueMonth: m, you: 30000, company: 10000, pension: 1250 }));
  assert.equal(taxableContribution(big, now), 9 * 30000 - 250000);
  // Last year's months and the company share never count
  assert.equal(taxableContribution([entry({ dueMonth: '2026-03', you: 300000 })], now), 0);
  assert.equal(taxableContribution([entry({ dueMonth: '2026-12', you: 2568, company: 785 })], now), 0);
});

test('a PF withdrawal finds the bank credit it became', () => {
  const day = 24 * 60 * 60 * 1000;
  const w = { id: 'w1', amount: 50000, postedAt: Date.UTC(2026, 11, 10) };
  const credit = (id: string, amount: number, days: number, source = 'NEFT CR', category = 'money_received') => ({
    id, amount, timestamp: w.postedAt + days * day, source, category, bankProfileId: 'sbi',
  });
  // Same amount a few days later
  assert.equal(withdrawalCredit(w, [credit('a', 50000, 4)])?.id, 'a');
  // Less (tax held back) only when it names EPFO / PF
  assert.equal(withdrawalCredit(w, [credit('b', 45000, 4)]), null);
  assert.equal(withdrawalCredit(w, [credit('c', 45000, 4, 'NEFT EPFO SETTLEMENT')])?.id, 'c');
  // Named one wins over a same-amount stranger; too late, already a transfer, or dismissed: no
  assert.equal(withdrawalCredit(w, [credit('d', 50000, 2), credit('e', 50000, 6, 'EPF CLAIM')])?.id, 'e');
  assert.equal(withdrawalCredit(w, [credit('f', 50000, 45)]), null);
  assert.equal(withdrawalCredit(w, [credit('g', 50000, 4, 'x', 'self_transfer')]), null);
  assert.equal(withdrawalCredit(w, [credit('h', 50000, 4)], new Set(['w1:h'])), null);
});

test('a salary slip fills one month like the passbook', () => {
  // Dec 2026 slip: Basic 21,403, PF 2,568 → company 785 + pension 1,783
  assert.deepEqual(monthFromSlip({ month: '2026-12', pfSalary: 21403, you: 2568, companyTotal: null }, '2026-11', '2026-12'), {
    dueMonth: '2026-12', salary: 21403, you: 2568, company: 785, pension: 1783,
  });
  // Company PF shown on the slip; a future month falls back to the sheet's month
  assert.deepEqual(monthFromSlip({ month: '2027-05', pfSalary: 15000, you: 1800, companyTotal: 1800 }, '2026-12', '2026-12'), {
    dueMonth: '2026-12', salary: 15000, you: 1800, company: 550, pension: 1250,
  });
  assert.equal(monthFromSlip({ month: null, pfSalary: null, you: null, companyTotal: null }, '2026-12', '2026-12'), null);
});

test('a month is missed only when a later one has come', () => {
  const es = ['2026-08', '2026-10', '2026-11'].map((m, i) => entry({ id: `e${i}`, dueMonth: m, you: 1 }));
  assert.deepEqual(missedMonths(es), ['2026-09']);
  assert.deepEqual(missedMonths([entry({ dueMonth: '2026-11', you: 1 })]), []);
  const strip = yearStrip(es, new Date(2026, 11, 12));
  const state = (k: string) => strip.find((m) => m.key === k)?.state;
  assert.equal(state('2026-09'), 'missing');
  // December (not due yet) is still to come, not missed
  assert.equal(state('2026-12'), 'future');
});

test('quiet: nothing newer for two months (after the 15th) means check the balance', () => {
  const es = [entry({ dueMonth: '2026-10', you: 1 })];
  assert.equal(quietSince(es, new Date(2026, 11, 10)), null); // Nov's PF may still come by 15 Dec
  assert.equal(quietSince(es, new Date(2026, 11, 20)), '2026-10');
  assert.equal(quietSince([entry({ dueMonth: '2026-11', you: 1 })], new Date(2026, 11, 20)), null);
  assert.equal(quietSince([], new Date(2026, 11, 20)), null);
});

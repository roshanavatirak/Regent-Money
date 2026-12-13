import assert from 'node:assert';
import { test } from 'node:test';
import { ceilingFor, cleanPfRules, DEFAULT_PF_RULES, fyLabelOf, rateFor } from './pfRules.ts';

test('ceilings by month, with the September 2026 part month', () => {
  assert.equal(ceilingFor('2014-08'), 6500);
  assert.equal(ceilingFor('2026-08'), 15000);
  assert.equal(ceilingFor('2026-09'), 19667);
  assert.equal(ceilingFor('2027-01'), 25000);
});

test("a year EPFO hasn't declared uses the latest declared rate", () => {
  assert.equal(fyLabelOf(new Date(2026, 11, 12)), '2026-27');
  assert.equal(fyLabelOf(new Date(2027, 1, 1)), '2026-27');
  assert.equal(rateFor('2026-27'), 0.0825);
  const r = cleanPfRules({ interestRates: { '2025-26': 0.0825, '2026-27': 0.085 } });
  assert.equal(rateFor('2026-27', r), 0.085);
  assert.equal(rateFor('2027-28', r), 0.085);
});

test('server rules: bad parts keep their defaults', () => {
  assert.deepEqual(cleanPfRules(null), DEFAULT_PF_RULES);
  const r = cleanPfRules({ epfoSenders: ['vm-epfoho', 'X'], taxFreeLimit: 500000, pensionCeilings: [{ from: 'bad', amount: 1 }] });
  assert.deepEqual(r.epfoSenders, ['VMEPFOHO']);
  assert.equal(r.taxFreeLimit, 500000);
  assert.deepEqual(r.pensionCeilings, DEFAULT_PF_RULES.pensionCeilings);
});

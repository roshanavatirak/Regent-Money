import { ceilingFor, cleanPfRules, DEFAULT_PF_RULES, pfRules } from './pf-rules';

describe('PF rules', () => {
  afterEach(() => delete process.env.PF_RULES_JSON);

  it('ceilings by month, with the September 2026 part month', () => {
    expect(ceilingFor('2014-08')).toBe(6500);
    expect(ceilingFor('2026-08')).toBe(15000);
    expect(ceilingFor('2026-09')).toBe(19667);
    expect(ceilingFor('2026-12')).toBe(25000);
  });

  it('PF_RULES_JSON changes a part and keeps the rest', () => {
    process.env.PF_RULES_JSON = JSON.stringify({ interestRates: { '2026-27': 0.085 }, epfoSenders: ['epfoho', 'EPFOIN'] });
    const r = pfRules();
    expect(r.interestRates).toEqual({ '2026-27': 0.085 });
    expect(r.epfoSenders).toEqual(['EPFOHO', 'EPFOIN']);
    expect(r.pensionCeilings).toEqual(DEFAULT_PF_RULES.pensionCeilings);
  });

  it('bad values fall back to the defaults', () => {
    process.env.PF_RULES_JSON = '{not json';
    expect(pfRules()).toEqual(DEFAULT_PF_RULES);
    const r = cleanPfRules({ interestRates: { x: 5, '2026-27': 3 }, taxFreeLimit: -1, balanceSms: { to: 'abc', body: 'x' }, epfoSenders: ['A'] });
    expect(r).toEqual(DEFAULT_PF_RULES);
  });
});

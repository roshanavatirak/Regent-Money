import { cleanMoneyCycleData, cleanNotCountedTags, parseMoneyCycleData } from './money-cycle-data';

describe('cleanMoneyCycleData', () => {
  const now = Date.now();

  it('keeps valid costs and marks', () => {
    const out = cleanMoneyCycleData({
      updatedAt: now,
      yearlyCosts: [{ id: 'yc_1', name: 'School fees', amount: 40000, month: 5, category: 'education' }],
      salaryMarks: [now - 86_400_000],
    });
    expect(out).toEqual({
      updatedAt: now,
      yearlyCosts: [{ id: 'yc_1', name: 'School fees', amount: 40000, month: 5, category: 'education' }],
      salaryMarks: [now - 86_400_000],
      salaryPlan: null,
    });
  });

  it('keeps a valid salary plan and cleans what it can', () => {
    const out = cleanMoneyCycleData({
      updatedAt: now,
      yearlyCosts: [],
      salaryMarks: [],
      salaryPlan: {
        split: { needs: 55, wants: 20, savings: 25 },
        customSplit: { needs: 55, wants: 20, savings: 25 },
        customMode: 'amount',
        customAmounts: { needs: 33000, wants: 12000, savings: 15000 },
        salary: 60000,
        buckets: { Food: 'need', rent: 'want', bad: 'maybe', ['x'.repeat(60)]: 'need' },
        dismissedAt: null,
        active: true,
      },
    })!;
    expect(out.salaryPlan).toEqual({
      split: { needs: 55, wants: 20, savings: 25 },
      customSplit: { needs: 55, wants: 20, savings: 25 },
      customMode: 'amount',
      customAmounts: { needs: 33000, wants: 12000, savings: 15000 },
      salary: 60000,
      buckets: { food: 'need', rent: 'want', ['x'.repeat(40)]: 'need' },
      dismissedAt: null,
      active: true,
    });
  });

  it('drops a salary plan whose split does not add up to 100', () => {
    const out = cleanMoneyCycleData({
      updatedAt: now,
      salaryPlan: { split: { needs: 50, wants: 30, savings: 30 }, active: true },
    })!;
    expect(out.salaryPlan).toBeNull();
    const bad = cleanMoneyCycleData({ updatedAt: now, salaryPlan: { split: { needs: 50, wants: 30, savings: 20 }, customSplit: { needs: 1, wants: 1, savings: 1 }, salary: -5 } })!;
    expect(bad.salaryPlan).toMatchObject({ customSplit: null, customAmounts: null, salary: null, active: false });
  });

  it('drops bad entries and caps sizes', () => {
    const out = cleanMoneyCycleData({
      updatedAt: now,
      yearlyCosts: [
        { id: 'a', name: 'Ok', amount: 100, month: 0 },
        { id: 'b', name: 'Bad month', amount: 100, month: 12 },
        { id: 'c', name: '', amount: 100, month: 1 },
        { id: 'd', name: 'Negative', amount: -5, month: 1 },
        ...Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, name: 'n'.repeat(80), amount: 1, month: 1 })),
      ],
      salaryMarks: [...Array.from({ length: 50 }, (_, i) => now - i * 1000), 'soon', 12],
    })!;
    expect(out.yearlyCosts[0]).toEqual({ id: 'a', name: 'Ok', amount: 100, month: 0, category: null });
    expect(out.yearlyCosts.every((c) => c.name.length <= 40)).toBe(true);
    expect(out.yearlyCosts.length).toBeLessThanOrEqual(20);
    expect(out.salaryMarks.length).toBe(36);
  });

  it('rejects input with no valid timestamp', () => {
    expect(cleanMoneyCycleData({ yearlyCosts: [] })).toBeNull();
    expect(cleanMoneyCycleData({ updatedAt: now + 10 * 86_400_000 })).toBeNull();
    expect(cleanMoneyCycleData('x')).toBeNull();
    expect(parseMoneyCycleData('{bad')).toBeNull();
  });
});

describe('What counts tags', () => {
  const now = Date.now();

  it('keeps valid tag ids once each and drops anything else', () => {
    expect(cleanNotCountedTags(['investment', 'investment', 'office_reimbursement', 'Bad Tag', 42, '<x>', 'custom_haircut_mhx2k9a1'])).toEqual([
      'investment',
      'office_reimbursement',
      'custom_haircut_mhx2k9a1',
    ]);
    expect(cleanNotCountedTags(Array.from({ length: 300 }, (_, i) => `tag_${i}`))).toHaveLength(100);
  });

  it('an empty list is kept (everything counts); no list at all means an older app', () => {
    expect(cleanMoneyCycleData({ updatedAt: now, yearlyCosts: [], salaryMarks: [], notCountedTags: [] })?.notCountedTags).toEqual([]);
    expect(cleanMoneyCycleData({ updatedAt: now, yearlyCosts: [], salaryMarks: [] })).not.toHaveProperty('notCountedTags');
  });

  it('survives a save and load', () => {
    const out = cleanMoneyCycleData({ updatedAt: now, yearlyCosts: [], salaryMarks: [], notCountedTags: ['cashback'] });
    expect(parseMoneyCycleData(JSON.stringify(out))?.notCountedTags).toEqual(['cashback']);
  });
});

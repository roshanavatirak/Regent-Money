import { cleanBillDueDay, cleanCardName, cleanCreditLimit } from './credit-card.util';

describe('credit card fields from the phone', () => {
  it('keeps a card name trimmed, single-spaced and at most 40 characters', () => {
    expect(cleanCardName('  Regalia   Gold ')).toBe('Regalia Gold');
    expect(cleanCardName('x'.repeat(60))).toHaveLength(40);
  });

  it('treats an empty or missing card name as none', () => {
    expect(cleanCardName('   ')).toBeNull();
    expect(cleanCardName(undefined)).toBeNull();
    expect(cleanCardName(42)).toBeNull();
  });

  it('cleans limits and due days', () => {
    expect(cleanCreditLimit(-5)).toBeNull();
    expect(cleanCreditLimit('50000')).toBe(50000);
    expect(cleanBillDueDay(32)).toBeNull();
    expect(cleanBillDueDay(18)).toBe(18);
  });
});

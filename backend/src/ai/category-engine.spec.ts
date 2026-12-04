import { classifyCategory } from './category-engine';

// The engine itself is tested in src/services/categoryEngine.test.ts; this checks the server copy runs.
describe('category engine (server copy)', () => {
  it('reads a Hindi brand, a saved rule and a person', () => {
    const swiggy = classifyCategory({ sentence: 'स्विग्गी पर ₹400' });
    expect([swiggy.merchant.display, swiggy.category, swiggy.band]).toEqual(['Swiggy', 'food', 'sure']);

    const ruled = classifyCategory({ sentence: 'Amazon pe dawai 300', rules: [{ merchant: 'amazon', category: 'shopping' }] });
    expect([ruled.category, ruled.options[0]]).toEqual(['shopping', 'medical']);

    expect(classifyCategory({ sentence: 'मम्मी को 500' }).category).toBe('money_transfer');
  });

  it('gives no guess rather than a wrong one', () => {
    const r = classifyCategory({ sentence: 'xyz 200', merchant: 'xyz' });
    expect(r.category).toBeNull();
    expect(r.options).toHaveLength(3);
  });
});

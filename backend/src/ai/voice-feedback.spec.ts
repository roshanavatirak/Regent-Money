import { cleanCategoryFeedback, cleanCorrections } from './voice-feedback.logic';

describe('category source from the app', () => {
  it('keeps a known source and band only', () => {
    expect(cleanCategoryFeedback({ source: 'brand', band: 'sure', merchant: 'Swiggy' })).toEqual({ source: 'brand', band: 'sure' });
    expect(cleanCategoryFeedback({ source: 'none', band: 'choose' })).toEqual({ source: 'none', band: 'choose' });
    expect(cleanCategoryFeedback({ source: 'drop table', band: 'sure' })).toBeNull();
    expect(cleanCategoryFeedback({ source: 'brand', band: 'maybe' })).toBeNull();
    expect(cleanCategoryFeedback(undefined)).toBeNull();
  });
});

describe('voice corrections from the app', () => {
  it('keeps only the five fields, as yes/no', () => {
    expect(cleanCorrections({ amount: true, account: 'yes', note: false, merchant: 'Swiggy', category: true })).toEqual({
      amount: true,
      account: false,
      note: false,
      category: true,
      type: false,
    });
  });
  it('ignores a body that is not an object', () => {
    expect(cleanCorrections('amount')).toBeNull();
    expect(cleanCorrections(null)).toBeNull();
  });
});

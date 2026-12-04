import { cleanCorrections } from './voice-feedback.logic';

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

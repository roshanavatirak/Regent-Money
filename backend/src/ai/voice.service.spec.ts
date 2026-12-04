import { accountTerms, cleanDraft, describeAccounts } from './voice.service';

describe('account hints for the AI and speech-to-text', () => {
  const MINE = ['State Bank of India ••0918', 'Kotak Mahindra Bank ••6341', 'Fi Money'];

  it('lists each account with the names people use', () => {
    const text = describeAccounts(MINE);
    expect(text).toContain('"State Bank of India ••0918" (also said: sbi, state bank');
    expect(text).toContain('"Kotak Mahindra Bank ••6341" (also said: kotak');
    expect(text).toContain('"Fi Money"');
  });

  it('gives speech-to-text the short names', () => {
    expect(accountTerms(MINE)).toEqual(expect.arrayContaining(['SBI', 'State Bank', 'Kotak', 'Fi']));
  });

  it('cleans the bank and card out of an AI payee', () => {
    const d = cleanDraft(
      { type: 'debit', amount: 450, merchant: 'Swiggy SBI Card', category: 'food', account: 'State Bank of India ••0918' },
      'spent 450 on swiggy from sbi card',
      MINE,
    );
    expect(d).toMatchObject({ merchant: 'Swiggy', account: 'State Bank of India ••0918', amount: 450 });
  });

  it('never keeps an account the AI picked that was not said', () => {
    const d = cleanDraft({ type: 'debit', amount: 200, merchant: 'Chai', account: 'Kotak Mahindra Bank ••6341' }, 'chai 200 from sbi', MINE);
    expect(d?.account).toBe('State Bank of India ••0918');
  });
});

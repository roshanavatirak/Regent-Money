import {
  amountWasSpoken,
  findNumbers,
  matchAccount,
  cleanPayee,
  normalizeSpoken,
  parseSpokenTransaction,
} from './voice-parser';
import { cleanDraft, geminiTranscript } from './voice.service';

const ACCOUNTS = [
  'HDFC Bank',
  'Kotak Mahindra Bank',
  'State Bank of India',
  'Cash',
];
// 14 Nov 2026, 10:00 IST
const NOW = Date.UTC(2026, 10, 14, 4, 30);

const amountOf = (s: string) => parseSpokenTransaction(s, ACCOUNTS, NOW).amount;

describe('spoken numbers', () => {
  it.each([
    ['450 rupaye', 450],
    ['₹1,200 diye', 1200],
    ['rs 99.50 paid', 99.5],
    ['2k bheje', 2000],
    ['dedh sau ki chai', 150],
    ['dhai hazaar kiraya', 2500],
    ['sava sau rupaye', 125],
    ['saade teen sau rupaye', 350],
    ['paune do sau rupaye', 175],
    ['do sau pachas rupaye', 250],
    ['ek hazaar do sau rupaye', 1200],
    ['2 hazaar 500 rupaye', 2500],
    ['two hundred and fifty rupees', 250],
    ['twenty five thousand salary', 25000],
    ['ek lakh mila', 100000],
    ['४५० रुपये खर्च किए', 450],
    ['पांच सौ रुपये दिए', 500],
    ['डेढ़ सौ की चाय', 150],
  ])('%s -> %d', (said, expected) => {
    expect(amountOf(said)).toBe(expected);
  });

  it('prefers the number next to a rupee word', () => {
    expect(amountOf('2 chai 40 rupaye')).toBe(40);
  });

  it('keeps two separate numbers separate', () => {
    const hits = findNumbers(normalizeSpoken('chai 20 aur auto 50').split(' '));
    expect(hits.map((h) => h.value)).toEqual([20, 50]);
  });

  it('returns no amount when none was said', () => {
    expect(amountOf('Rahul ko paise diye cash mein')).toBeNull();
  });
});

describe('parseSpokenTransaction', () => {
  it('reads a Hinglish expense with a bank', () => {
    const d = parseSpokenTransaction(
      'Swiggy pe 450 rupaye kharch kiye HDFC se',
      ACCOUNTS,
      NOW,
    );
    expect(d).toMatchObject({
      type: 'debit',
      amount: 450,
      merchant: 'Swiggy',
      category: 'food',
      account: 'HDFC Bank',
    });
    expect(d.date).toBeNull();
  });

  it('reads a cash expense', () => {
    const d = parseSpokenTransaction('chai 20 rupaye cash', ACCOUNTS, NOW);
    expect(d).toMatchObject({
      type: 'debit',
      amount: 20,
      category: 'food',
      account: 'Cash',
    });
  });

  it('reads income', () => {
    const d = parseSpokenTransaction(
      'salary 45000 credited in SBI',
      ['SBI', 'Cash'],
      NOW,
    );
    expect(d).toMatchObject({
      type: 'credit',
      amount: 45000,
      category: 'salary',
      account: 'SBI',
    });
  });

  it('treats money from a person as money received', () => {
    const d = parseSpokenTransaction('Rahul se 500 rupaye mile', ACCOUNTS, NOW);
    expect(d).toMatchObject({
      type: 'credit',
      amount: 500,
      category: 'money_received',
    });
    expect(d.merchant).toBe('Rahul');
  });

  it('reads Devanagari with a Devanagari bank name', () => {
    const d = parseSpokenTransaction(
      'पेट्रोल 500 रुपये कोटक से',
      ACCOUNTS,
      NOW,
    );
    expect(d).toMatchObject({
      type: 'debit',
      amount: 500,
      category: 'fuel',
      account: 'Kotak Mahindra Bank',
    });
  });

  it('understands kal and parso as past days', () => {
    expect(
      parseSpokenTransaction('kal auto 80 rupaye', ACCOUNTS, NOW).date,
    ).toBe('2026-11-13');
    expect(
      parseSpokenTransaction('parso 200 ka recharge', ACCOUNTS, NOW).date,
    ).toBe('2026-11-12');
  });

  it('says cash even when the user has no cash wallet', () => {
    expect(matchAccount('100 rupaye nakad diye', ['HDFC Bank'])).toBe('cash');
  });

  it('finds a bank name followed by punctuation', () => {
    expect(
      matchAccount(
        normalizeSpoken('I spent ₹450 at Swiggy from HDFC.'),
        ACCOUNTS,
      ),
    ).toBe('HDFC Bank');
  });

  it('does not match an account that was not said', () => {
    expect(
      parseSpokenTransaction('Amazon 999 rupaye', ACCOUNTS, NOW).account,
    ).toBeNull();
  });
});

describe('cleanDraft (checks on the AI answer)', () => {
  const said = 'Swiggy pe 450 rupaye kharch kiye HDFC se';

  it('accepts a correct draft and marks the amount as verified', () => {
    const d = cleanDraft(
      {
        type: 'debit',
        amount: 450,
        merchant: 'Swiggy',
        category: 'food',
        account: 'HDFC Bank',
        date: null,
        time: null,
      },
      said,
      ACCOUNTS,
      NOW,
    );
    expect(d).toMatchObject({
      amount: 450,
      amountVerified: true,
      account: 'HDFC Bank',
      category: 'food',
    });
  });

  it('flags an amount that was never said', () => {
    const d = cleanDraft(
      { type: 'debit', amount: 4500, merchant: 'Swiggy', category: 'food' },
      said,
      ACCOUNTS,
      NOW,
    );
    expect(d?.amountVerified).toBe(false);
  });

  it('drops an account the AI made up', () => {
    const d = cleanDraft(
      { type: 'debit', amount: 999, merchant: 'Amazon', account: 'HDFC Bank' },
      'Amazon 999 rupaye',
      ACCOUNTS,
      NOW,
    );
    expect(d?.account).toBeNull();
  });

  it('replaces an unknown category and a future date', () => {
    const d = cleanDraft(
      {
        type: 'debit',
        amount: 450,
        merchant: 'Swiggy',
        category: 'yummy',
        date: '2027-01-01',
        time: '25:00',
      },
      said,
      ACCOUNTS,
      NOW,
    );
    // Not a category: the engine reads the sentence instead (Swiggy is Food)
    expect(d).toMatchObject({
      category: 'food',
      categoryBand: 'sure',
      date: null,
      time: null,
    });
  });

  it("drops the AI's category when the word it relied on wasn't said", () => {
    const d = cleanDraft(
      { type: 'debit', amount: 450, merchant: 'Rahul', category: 'medical', categoryWord: 'dawai' },
      'Rahul ko 450 diye',
      ACCOUNTS,
      NOW,
    );
    expect(d).toMatchObject({ category: 'money_transfer', categoryBand: 'check' });
    const said2 = cleanDraft(
      { type: 'debit', amount: 300, merchant: 'Xyz', category: 'medical', categoryWord: 'dawai' },
      'xyz se dawai 300',
      ACCOUNTS,
      NOW,
    );
    expect(said2?.category).toBe('medical');
  });

  it('gives no guess rather than an unsupported one', () => {
    const d = cleanDraft({ type: 'debit', amount: 200, merchant: 'Xyz', category: 'shopping', categoryWord: '' }, 'xyz 200', ACCOUNTS, NOW);
    expect(d).toMatchObject({ category: 'miscellaneous', categoryBand: 'choose' });
    expect(d?.categoryOptions).toHaveLength(3);
  });

  it('rejects junk', () => {
    expect(cleanDraft(null, said, ACCOUNTS, NOW)).toBeNull();
    expect(
      cleanDraft({ amount: -5, merchant: '' }, said, ACCOUNTS, NOW),
    ).toBeNull();
  });

  it('strips markup from the merchant', () => {
    const d = cleanDraft(
      { type: 'debit', amount: 450, merchant: '<b>Swiggy</b>\n{x}' },
      said,
      ACCOUNTS,
      NOW,
    );
    // The sentence named Swiggy, so the brand's proper name replaces whatever the AI wrote
    expect(d?.merchant).toBe('Swiggy');
  });
});

describe('amountWasSpoken', () => {
  it('matches digits and words', () => {
    expect(amountWasSpoken('dedh sau ki chai', 150)).toBe(true);
    expect(amountWasSpoken('450 rupaye', 450)).toBe(true);
    expect(amountWasSpoken('450 rupaye', 540)).toBe(false);
  });
});

describe('geminiTranscript', () => {
  it('reads every reply shape', () => {
    expect(geminiTranscript({ output_text: 'hello' })).toBe('hello');
    expect(
      geminiTranscript({
        steps: [
          { type: 'model_output', content: [{ type: 'text', text: 'a b' }] },
        ],
      }),
    ).toBe('a b');
    expect(geminiTranscript({ outputs: [{ type: 'text', text: 'c' }] })).toBe(
      'c',
    );
    expect(geminiTranscript({})).toBeUndefined();
  });
});

describe('banks by every name, clean notes', () => {
  const MINE = ['Kotak Mahindra Bank ••6341', 'State Bank of India ••0918', 'Bank of Baroda ••5604', 'HDFC Bank ••4421', 'HDFC Bank ••7788', 'Cash'];
  const read = (s: string) => parseSpokenTransaction(s, MINE);

  it.each([
    'spent 450 on swiggy from sbi',
    'maine kal sbi se 1500 rupaye ka grocery liya',
    'spent 120 on auto from s b i',
    'एसबीआई से 200 रुपये चाय पर खर्च किए',
  ])('finds SBI in "%s"', (s) => {
    expect(read(s).account).toBe('State Bank of India ••0918');
  });

  it('never matches an account on the word "bank" alone', () => {
    expect(read('paid 500 at the bank for locker').account).toBeNull();
  });

  it('picks one of two same-bank accounts only by the last 4 digits', () => {
    expect(read('paid 300 from hdfc 4421 for medicines')).toMatchObject({ account: 'HDFC Bank ••4421', amount: 300 });
    expect(read('bought shoes for 2499 from amazon with my hdfc card').account).toBeNull();
  });

  it('keeps bank, card and filler words out of the note', () => {
    expect(read('paid 200 for petrol using bank of baroda').merchant).toBe('Petrol');
    expect(read('I bought shoes for 2499 from Amazon with my HDFC card').merchant).toBe('Amazon');
    expect(cleanPayee('Swiggy SBI Card', MINE)).toBe('Swiggy');
  });
});

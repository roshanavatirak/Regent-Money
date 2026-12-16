import { bankKey, findDuplicates, matchAccount, MatchAccount, ScanRow, ExistingRecord, rowEpoch } from './account-matcher';
import { pairTransfers } from './transfer-pairing';
import { normalizeScanHints, normalizeScanSource } from '../../ai/ai.service';
import { redactFinancialPii } from '../../ai/pii-redaction';

const HDFC: MatchAccount = { id: 'hdfc', bankName: 'HDFC Bank', accountNumberSuffix: '4821', upiId: 'rohit@hdfc', debitCardSuffixes: ['9012'], isCash: false };
const SBI: MatchAccount = { id: 'sbi', bankName: 'State Bank of India', accountNumberSuffix: '1190', upiId: null, debitCardSuffixes: [], isCash: false };
const ICICI: MatchAccount = { id: 'icici', bankName: 'ICICI Bank', accountType: 'Credit Card', accountNumberSuffix: '7710', debitCardSuffixes: [], isCash: false };
const CASH: MatchAccount = { id: 'cash_u1', bankName: 'Cash', accountType: 'Cash', accountNumberSuffix: '', debitCardSuffixes: [], isCash: true };
const ALL = [HDFC, SBI, ICICI, CASH];

const noAcct = { bankName: null, last4: null, cardLast4: null, upiId: null };
const noCp = { name: null, last4: null, upiId: null, isSelf: false };
const row = (p: Partial<ScanRow>): ScanRow => ({
  key: 'r1',
  fileIndex: 0,
  type: 'debit',
  amount: 349,
  date: '2026-11-24',
  time: '13:42',
  merchant: 'Swiggy',
  category: 'food',
  account: noAcct,
  counterparty: noCp,
  paymentMode: 'upi',
  ...p,
});

describe('matchAccount', () => {
  const ctx = { accounts: ALL };

  it('uses the account digits printed on screen', () => {
    const m = matchAccount(row({ account: { ...noAcct, bankName: 'HDFC Bank', last4: '4821' } }), {}, ctx);
    expect(m).toMatchObject({ bankProfileId: 'hdfc', confidence: 'high', reasonCode: 'account_digits' });
  });

  it('uses card digits, the UPI ID, and the statement header', () => {
    expect(matchAccount(row({ account: { ...noAcct, cardLast4: '9012' } }), {}, ctx).bankProfileId).toBe('hdfc');
    expect(matchAccount(row({ account: { ...noAcct, upiId: 'rohit@hdfc' } }), {}, ctx).reasonCode).toBe('upi_id');
    const m = matchAccount(row({}), { sourceType: 'statement', statementAccount: { bankName: 'SBI', last4: '1190' } }, ctx);
    expect(m).toMatchObject({ bankProfileId: 'sbi', reasonCode: 'statement_header' });
  });

  it('puts cash and plain diary lines in the Cash wallet', () => {
    expect(matchAccount(row({ paymentMode: 'cash' }), {}, ctx)).toMatchObject({ bankProfileId: 'cash_u1', reasonCode: 'cash_written' });
    const diary = matchAccount(row({ paymentMode: 'unknown' }), { sourceType: 'handwritten' }, ctx);
    expect(diary).toMatchObject({ bankProfileId: 'cash_u1', reasonCode: 'diary_default' });
  });

  it('a diary line naming a bank goes to that bank, not cash', () => {
    const m = matchAccount(row({ paymentMode: 'unknown', account: { ...noAcct, bankName: 'SBI' } }), { sourceType: 'handwritten' }, ctx);
    expect(m).toMatchObject({ bankProfileId: 'sbi', confidence: 'medium', reasonCode: 'only_at_bank' });
  });

  it('follows the user’s "always use" rule', () => {
    const m = matchAccount(row({}), {}, { accounts: ALL, rules: [{ merchantNormalized: 'swiggy', bankProfileId: 'icici' }] });
    expect(m).toMatchObject({ bankProfileId: 'icici', confidence: 'high', reasonCode: 'rule' });
  });

  it('suggests the UPI-linked account for a UPI app screenshot with no bank shown', () => {
    const m = matchAccount(row({ account: { ...noAcct, bankName: 'GPay' } }), { sourceType: 'upi_app' }, ctx);
    expect(m).toMatchObject({ bankProfileId: 'hdfc', confidence: 'medium', reasonCode: 'upi_account' });
  });

  it('suggests where the merchant is usually paid from', () => {
    const history = [
      { bankProfileId: 'sbi', merchantNormalized: 'ramesh kirana', type: 'debit' as const },
      { bankProfileId: 'sbi', merchantNormalized: 'ramesh kirana', type: 'debit' as const },
      { bankProfileId: 'sbi', merchantNormalized: 'ramesh kirana', type: 'debit' as const },
    ];
    const m = matchAccount(row({ merchant: 'Ramesh Kirana', paymentMode: 'unknown' }), {}, { accounts: ALL, history });
    expect(m).toMatchObject({ bankProfileId: 'sbi', confidence: 'medium', reasonCode: 'history' });
    expect(m.reason).toContain('last 3 times');
  });

  it('never guesses when there is no clue', () => {
    const m = matchAccount(row({ paymentMode: 'unknown' }), {}, ctx);
    expect(m).toMatchObject({ bankProfileId: null, confidence: 'none' });
  });

  it('uses the only bank account, but not for diary pages', () => {
    const one = { accounts: [HDFC, CASH] };
    expect(matchAccount(row({ paymentMode: 'unknown' }), {}, one).reasonCode).toBe('only_account');
    expect(matchAccount(row({ paymentMode: 'unknown' }), { sourceType: 'handwritten' }, one).bankProfileId).toBe('cash_u1');
  });

  it('the account the user chose for the upload wins', () => {
    const m = matchAccount(row({ account: { ...noAcct, last4: '4821' } }), {}, { accounts: ALL, forcedAccountId: 'sbi' });
    expect(m).toMatchObject({ bankProfileId: 'sbi', reasonCode: 'chosen' });
  });
});

describe('bankKey', () => {
  it('treats different spellings of one bank as the same', () => {
    expect(bankKey('State Bank of India')).toBe('sbi');
    expect(bankKey('SBI')).toBe('sbi');
    expect(bankKey('HDFC BANK LTD')).toBe('hdfc');
    expect(bankKey('Google Pay')).toBe('upi_app');
    expect(bankKey('Paytm Payments Bank')).toBe('paytm_bank');
    expect(bankKey('')).toBeNull();
  });
});

describe('findDuplicates', () => {
  const findDuplicate = (r: ScanRow, acct: string | null, ex: ExistingRecord[]) =>
    findDuplicates([r], () => acct, () => false, ex).get(r.key)?.entry ?? null;
  const saved: ExistingRecord = {
    id: 'tx_sms_1',
    kind: 'debit',
    bankProfileId: 'hdfc',
    amount: 214,
    timestamp: rowEpoch({ date: '2026-11-24', time: '09:13' })!,
    referenceId: null,
    merchantNormalized: 'uber',
  };

  it('finds the same payment already saved from SMS in that account', () => {
    expect(findDuplicate(row({ amount: 214, merchant: 'Uber', time: '09:12' }), 'hdfc', [saved])?.id).toBe('tx_sms_1');
  });

  it('marks another account as possible only; ignores other amounts and different UPI references', () => {
    expect(findDuplicates([row({ amount: 214, merchant: 'Uber', time: '09:12' })], () => 'sbi', () => false, [saved]).get('r1')?.level).toBe('possible');
    expect(findDuplicate(row({ amount: 215, merchant: 'Uber', time: '09:12' }), 'hdfc', [saved])).toBeNull();
    const withRef = { ...saved, referenceId: '629349830111' };
    expect(findDuplicate(row({ amount: 214, merchant: 'Uber', referenceId: '629349830222' }), 'hdfc', [withRef])).toBeNull();
    expect(findDuplicate(row({ amount: 214, merchant: 'Uber', referenceId: '629349830111', time: '20:00' }), 'hdfc', [withRef])?.id).toBe('tx_sms_1');
  });
});

describe('pairTransfers', () => {
  const m = (pairs: Record<string, string | null>) =>
    new Map(Object.entries(pairs).map(([k, id]) => [k, { bankProfileId: id, confidence: 'high' as const, reasonCode: 'account_digits' as const, reason: '' }]));

  it('pairs both sides in one upload by reference', () => {
    const d = row({ key: 'd', amount: 5000, category: 'money_transfer', referenceId: '629349830131', time: '10:14' });
    const c = row({ key: 'c', type: 'credit', amount: 5000, category: 'money_received', referenceId: '629349830131', time: '10:15' });
    const t = pairTransfers([d, c], m({ d: 'hdfc', c: 'sbi' }), ALL, []);
    expect(t.get('d')).toMatchObject({ kind: 'self', direction: 'out', otherAccountId: 'sbi', otherRowKey: 'c' });
    expect(t.get('c')).toMatchObject({ kind: 'self', direction: 'in', otherAccountId: 'hdfc', otherRowKey: 'd' });
    expect(t.get('d')!.groupKey).toBe(t.get('c')!.groupKey);
  });

  it('does not pair a food payment with an unrelated refund of the same amount', () => {
    const d = row({ key: 'd', amount: 500, category: 'food', time: '10:00' });
    const c = row({ key: 'c', type: 'credit', amount: 500, category: 'cashback', time: '10:03' });
    expect(pairTransfers([d, c], m({ d: 'hdfc', c: 'sbi' }), ALL, []).size).toBe(0);
  });

  it('a Paytm "to self" row adds the other side when nothing is saved there', () => {
    const d = row({ key: 'd', amount: 5000, merchant: 'Self transfer', category: 'self_transfer', counterparty: { ...noCp, last4: '1190' } });
    const t = pairTransfers([d], m({ d: 'hdfc' }), ALL, []);
    expect(t.get('d')).toMatchObject({ kind: 'self', otherAccountId: 'sbi', existingOther: null, createOther: true });
  });

  it('links the other side when SMS already saved it', () => {
    const smsCredit: ExistingRecord = {
      id: 'inc_sms_9',
      kind: 'credit',
      bankProfileId: 'sbi',
      amount: 5000,
      timestamp: rowEpoch({ date: '2026-11-24', time: '13:43' })!,
      referenceId: null,
      merchantNormalized: 'rohit',
    };
    const d = row({ key: 'd', amount: 5000, counterparty: { ...noCp, isSelf: true, last4: '1190' } });
    const t = pairTransfers([d], m({ d: 'hdfc' }), ALL, [smsCredit]);
    expect(t.get('d')).toMatchObject({ otherAccountId: 'sbi', existingOther: { id: 'inc_sms_9', kind: 'credit' }, createOther: false });
  });

  it('links by reference to an entry in another account even without a "self" clue', () => {
    const smsCredit: ExistingRecord = {
      id: 'inc_sms_9', kind: 'credit', bankProfileId: 'sbi', amount: 5000, timestamp: 0, referenceId: '777', merchantNormalized: '',
    };
    const d = row({ key: 'd', amount: 5000, referenceId: '777', merchant: 'Rohit' });
    expect(pairTransfers([d], m({ d: 'hdfc' }), ALL, [smsCredit]).get('d')?.existingOther?.id).toBe('inc_sms_9');
  });

  it('"to self" with several other accounts asks the user which one', () => {
    const d = row({ key: 'd', amount: 5000, counterparty: { ...noCp, isSelf: true } });
    expect(pairTransfers([d], m({ d: 'hdfc' }), ALL, []).get('d')).toMatchObject({ otherAccountId: null, createOther: false });
  });

  it('shows an ATM withdrawal as bank → Cash without adding a Cash entry', () => {
    const d = row({ key: 'd', amount: 2000, category: 'cash_withdrawals', paymentMode: 'atm' });
    expect(pairTransfers([d], m({ d: 'sbi' }), ALL, []).get('d')).toMatchObject({ kind: 'atm', otherAccountId: 'cash_u1', createOther: false });
  });
});

describe('global scan AI fields', () => {
  it('keeps only well-formed hints', () => {
    const h = normalizeScanHints({
      account: { bankName: ' HDFC Bank ', last4: 'XX4821', cardLast4: 'null', upiId: 'Rohit@HDFC' },
      counterparty: { name: 'Rohit', last4: '1190', isSelf: 'yes' },
      paymentMode: 'UPI',
      uncertain: ['amount', 'colour'],
    });
    expect(h.account).toEqual({ bankName: 'HDFC Bank', last4: '4821', cardLast4: null, upiId: 'rohit@hdfc' });
    expect(h.counterparty).toEqual({ name: 'Rohit', last4: '1190', upiId: null, isSelf: false });
    expect(h.paymentMode).toBe('upi');
    expect(h.uncertain).toEqual(['amount']);
    expect(normalizeScanHints({ paymentMode: 'barter' }).paymentMode).toBe('unknown');
  });

  it('reads the source type and statement account', () => {
    expect(normalizeScanSource({ sourceType: 'upi_app', statementAccount: { bankName: null, last4: null } })).toEqual({
      sourceType: 'upi_app',
      statementAccount: null,
    });
    expect(normalizeScanSource({ sourceType: 'x', statementAccount: { last4: 'A/c 001234567890' } }).statementAccount).toEqual({
      bankName: null,
      last4: '7890',
    });
  });

  it('redaction can keep only the last 4 digits of the account number', () => {
    const text = 'Account No: 001234567890 Statement for Nov';
    expect(redactFinancialPii(text)).not.toContain('7890');
    const kept = redactFinancialPii(text, { keepAccountLast4: true });
    expect(kept).toContain('••7890');
    expect(kept).not.toContain('0012345');
  });
});

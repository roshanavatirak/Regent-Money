// @nestjs/schedule ships ESM that this Jest setup can't load; the decorator isn't under test
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));

import { BadRequestException } from '@nestjs/common';
import { GlobalScanService } from './global-scan.service';

const banks = [
  { id: 'hdfc', userId: 'u1', bankName: 'HDFC Bank', accountNumberSuffix: '4821', upiId: 'rohit@hdfc', debitCardSuffixes: null, accountType: 'Savings', isDeleted: false },
  { id: 'sbi', userId: 'u1', bankName: 'State Bank of India', accountNumberSuffix: '1190', upiId: null, debitCardSuffixes: null, accountType: 'Savings', isDeleted: false },
  { id: 'cash_u1', userId: 'u1', bankName: 'Cash', accountNumberSuffix: '', upiId: null, debitCardSuffixes: null, accountType: 'Cash', isDeleted: false },
];

const make = (opts: { savedDebits?: any[]; savedCredits?: any[]; ocr?: any } = {}) => {
  const txUpdates: any[] = [];
  const incUpdates: any[] = [];
  const queries: any[] = [];
  const syncCalls: any[] = [];
  const repo = (rows: any[], updates: any[]) => ({
    find: jest.fn(async ({ where }: any) => (where?.id ? rows.filter((r) => where.id._value?.includes(r.id)) : rows)),
    update: jest.fn(async (crit: any, patch: any) => updates.push({ crit, patch })),
  });
  const syncService = {
    syncOcrTransactions: jest.fn(async (_u: string, data: any, _from?: string) => {
      syncCalls.push(data);
      return { success: true, addedTransactionsCount: data.transactions.filter((t: any) => t.type === 'debit').length, addedIncomeCount: data.transactions.filter((t: any) => t.type === 'credit').length, updatedBalance: 100 };
    }),
    invalidateUserSyncCache: jest.fn(async () => undefined),
    // Linking an existing row goes through updateLedgerRow (raises row_version, re-encrypts)
    updateLedgerRow: jest.fn(async (_u: string, ledger: string, id: string, changes: any) => {
      (ledger === 'transactions' ? txUpdates : incUpdates).push({ crit: { id, userId: _u }, patch: changes });
      return true;
    }),
    scanCategory: jest.fn(async (tx: any) => tx.category || 'miscellaneous'),
    extractTextFromPdfBuffer: jest.fn(async () => 'text'),
  };
  const aiService = { parseImageOcr: jest.fn(async () => opts.ocr), parseStatementText: jest.fn() };
  const service = new GlobalScanService(
    { find: jest.fn(async () => banks) } as any,
    repo(opts.savedDebits || [], txUpdates) as any,
    repo(opts.savedCredits || [], incUpdates) as any,
    { find: jest.fn(async () => []) } as any,
    { find: jest.fn(async () => []) } as any,
    { query: jest.fn(async (...a: any[]) => queries.push(a)) } as any,
    aiService as any,
    syncService as any,
    {} as any,
  );
  return { service, syncCalls, txUpdates, incUpdates, queries, syncService };
};

describe('GlobalScanService.save', () => {
  it('saves each account’s rows through the normal import', async () => {
    const { service, syncCalls } = make();
    const res = await service.save('u1', {
      rows: [
        { bankProfileId: 'hdfc', amount: 520, type: 'debit', date: '2026-11-25', merchant: 'Zomato', category: 'food' },
        { bankProfileId: 'sbi', amount: 48000, type: 'credit', date: '2026-11-25', merchant: 'Acme', category: 'salary' },
        { bankProfileId: 'hdfc', amount: 214, type: 'debit', date: '2026-11-24', merchant: 'Uber' },
      ],
    });
    expect(syncCalls.map((c) => [c.bankProfileId, c.transactions.length])).toEqual([['hdfc', 2], ['sbi', 1]]);
    expect(syncCalls.every((c) => c.applyBalanceChange === true)).toBe(true);
    expect(res).toMatchObject({ success: true, addedTransactionsCount: 2, addedIncomeCount: 1 });
  });

  it('passes on whether it was a photo or a statement', async () => {
    const { service, syncService } = make();
    const rows = [{ bankProfileId: 'hdfc', amount: 520, type: 'debit' as const, date: '2026-11-25', merchant: 'Zomato', category: 'food' }];
    await service.save('u1', { rows }, 'image');
    expect(syncService.syncOcrTransactions).toHaveBeenCalledWith('u1', expect.anything(), 'image');
  });

  it('a self transfer adds a debit and an income record sharing one transfer group', async () => {
    const { service, syncCalls } = make();
    await service.save('u1', {
      rows: [],
      transfers: [{ fromBankProfileId: 'hdfc', toBankProfileId: 'sbi', amount: 5000, date: '2026-11-25', time: '10:14', referenceId: '629349830131' }],
    });
    const out = syncCalls.find((c) => c.bankProfileId === 'hdfc').transactions[0];
    const inn = syncCalls.find((c) => c.bankProfileId === 'sbi').transactions[0];
    expect(out).toMatchObject({ type: 'debit', amount: 5000, category: 'self_transfer', merchant: 'To State Bank of India' });
    expect(inn).toMatchObject({ type: 'credit', amount: 5000, category: 'self_transfer', merchant: 'From HDFC Bank' });
    expect(out.transferGroupId).toMatch(/^xfer_/);
    expect(out.transferGroupId).toBe(inn.transferGroupId);
  });

  it('links a side that SMS already saved instead of adding it again', async () => {
    const { service, syncCalls, incUpdates } = make({ savedCredits: [{ id: 'inc_sms_9', bankProfileId: 'sbi' }] });
    await service.save('u1', {
      rows: [],
      transfers: [{ fromBankProfileId: 'hdfc', amount: 5000, date: '2026-11-25', existingCreditId: 'inc_sms_9' }],
    });
    expect(syncCalls).toHaveLength(1);
    expect(syncCalls[0].bankProfileId).toBe('hdfc');
    const group = syncCalls[0].transactions[0].transferGroupId;
    expect(incUpdates).toEqual([{ crit: { id: 'inc_sms_9', userId: 'u1' }, patch: expect.objectContaining({ transferGroupId: group, category: 'self_transfer' }) }]);
  });

  it('refuses accounts that aren’t the user’s, and entries it can’t find', async () => {
    const { service, syncCalls } = make();
    await expect(
      service.save('u1', { rows: [{ bankProfileId: 'someone_else', amount: 1, type: 'debit', date: '2026-11-25', merchant: 'x' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.save('u1', { rows: [], transfers: [{ fromBankProfileId: 'hdfc', amount: 5, date: '2026-11-25', existingCreditId: 'not_mine' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.save('u1', { rows: [], transfers: [{ fromBankProfileId: 'hdfc', toBankProfileId: 'hdfc', amount: 5, date: '2026-11-25' }] }),
    ).rejects.toThrow('two different accounts');
    expect(syncCalls).toHaveLength(0);
  });

  it('remembers "always use this account" rules', async () => {
    const { service, queries } = make();
    await service.save('u1', { rows: [], rememberRules: [{ merchant: 'Swiggy!', bankProfileId: 'hdfc' }] });
    expect(queries).toHaveLength(1);
    expect(queries[0][1].slice(1, 4)).toEqual(['u1', 'swiggy', 'hdfc']);
  });
});

describe('GlobalScanService.scan', () => {
  it('returns each row with its account, and Cash for a diary line', async () => {
    const { service } = make({
      ocr: {
        isValid: true,
        sourceType: 'handwritten',
        statementAccount: null,
        transactions: [
          { date: '2026-11-21', amount: 64, type: 'debit', merchant: 'Milk', category: 'groceries', paymentMode: 'cash', account: { bankName: null, last4: null, cardLast4: null, upiId: null }, counterparty: { name: null, last4: null, upiId: null, isSelf: false }, uncertain: [] },
          { date: '2026-11-22', amount: 2000, type: 'debit', merchant: 'ATM', category: 'cash_withdrawals', paymentMode: 'atm', account: { bankName: 'SBI', last4: null, cardLast4: null, upiId: null }, counterparty: { name: null, last4: null, upiId: null, isSelf: false }, uncertain: ['date'] },
        ],
      },
    });
    const res = await service.scan('u1', [{ buffer: Buffer.from('x'), mimetype: 'image/jpeg' }], { kind: 'diary' });
    expect(res.files[0]).toMatchObject({ ok: true, sourceType: 'handwritten' });
    expect(res.rows[0]).toMatchObject({ merchant: 'Milk', match: { bankProfileId: 'cash_u1' }, transfer: null });
    expect(res.rows[1]).toMatchObject({ match: { bankProfileId: 'sbi' }, transfer: { kind: 'atm', otherAccountId: 'cash_u1' }, uncertain: ['date'] });
  });

  it('a file the AI can’t read is reported, the others still come back', async () => {
    const { service } = make({ ocr: { isValid: false, rejectionReason: 'Too blurry', transactions: [] } });
    const res = await service.scan('u1', [{ buffer: Buffer.from('x'), mimetype: 'image/png' }], { kind: 'screenshot' });
    expect(res.files[0]).toMatchObject({ ok: false, error: 'Too blurry' });
    expect(res.rows).toEqual([]);
  });

  it('rejects more than 5 files and an account that isn’t the user’s', async () => {
    const { service } = make();
    const f = { buffer: Buffer.from('x'), mimetype: 'image/png' };
    await expect(service.scan('u1', [f, f, f, f, f, f], { kind: 'screenshot' })).rejects.toThrow('up to 5');
    await expect(service.scan('u1', [f], { kind: 'screenshot', forcedAccountId: 'nope' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

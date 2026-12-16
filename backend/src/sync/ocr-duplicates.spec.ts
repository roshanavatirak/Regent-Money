// Saving scanned rows: Indian time whatever the server's zone, and no second copy of a saved entry.
jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, Interval: () => () => undefined, CronExpression: {} }));
jest.mock('pdf.js-extract', () => ({ PDFExtract: class { extract = jest.fn(); } }));
jest.mock('../notifications/notifications.service', () => ({ NotificationsService: class {} }));

import { SyncService } from './sync.service';
import { rowMoment } from './duplicate-match';

const at = (time: string, date = '2026-11-24') => rowMoment(date, time)!;

function make(saved: { tx?: any[]; income?: any[] } = {}) {
  const added: any[] = [];
  const repo = (rows: any[]) => ({
    find: jest.fn(async ({ where }: any) =>
      rows
        .filter((r) => (where.bankProfileId ? r.bankProfileId === where.bankProfileId : true) && (where.smsId ? where.smsId._value.includes(r.smsId) : true))
        .map((r) => ({ ...r })),
    ),
    create: (x: any) => ({ ...x }),
    save: jest.fn(async (list: any[]) => added.push(...list)),
  });
  const bank = { id: 'hdfc', bankName: 'HDFC', currentBalance: 1000 };
  const svc: any = Object.create(SyncService.prototype);
  svc.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  svc.withUserLock = (_u: string, fn: () => any) => fn();
  svc.bankProfileRepository = { findOne: jest.fn(async () => bank), save: jest.fn() };
  svc.transactionRepository = repo(saved.tx || []);
  svc.incomeRecordRepository = repo(saved.income || []);
  svc.userMerchantTagRepository = { find: jest.fn(async () => []) };
  const encrypted = async (_u: string, _id: string, f: any) => ({ ...f, encAmount: null });
  svc.fieldCipherService = { encryptTransactionFields: encrypted, encryptIncomeFields: encrypted };
  Object.defineProperty(svc, 'transferLinker', { value: { linkRows: jest.fn() } });
  svc.notificationsService = { sendNotification: jest.fn(async () => undefined) };
  svc.invalidateUserSyncCache = jest.fn();
  const save = (...rows: any[]) =>
    svc.syncOcrTransactions('u1', {
      bankProfileId: 'hdfc',
      transactions: rows.map((r) => ({ amount: 214, type: 'debit', date: '2026-11-24', time: '14:32', merchant: 'Swiggy', category: 'food', ...r })),
    }, 'image');
  return { svc, save, added, bank };
}
const swiggy = (p: any = {}) => ({ id: 'tx_sms_1', bankProfileId: 'hdfc', amount: 214, merchant: 'Swiggy', timestamp: at('14:32'), smsId: 'sms_1', ...p });

describe('Saving scanned rows', () => {
  it('saves the printed time as Indian time', async () => {
    const { save, added } = make();
    await save({ time: '14:32' }, { time: '11:10 PM', amount: 300 }, { time: null, amount: 400 });
    expect(added.map((r) => new Date(r.timestamp).toISOString())).toEqual([
      '2026-11-24T09:02:00.000Z',
      '2026-11-24T17:40:01.000Z',
      '2026-11-24T06:30:02.000Z',
    ]);
  });

  it('does not add a certain repeat or move the balance; asks instead', async () => {
    const { svc, save, added, bank } = make({ tx: [swiggy()] });
    await save({ merchant: 'SWIGGY LIMITED', time: '14:36' });
    expect(added).toEqual([]);
    expect(bank.currentBalance).toBe(1000);
    expect(svc.notificationsService.sendNotification).toHaveBeenCalledTimes(1);
  });

  it('finds the same reference saved in another account', async () => {
    const { save, added } = make({ tx: [swiggy({ bankProfileId: 'sbi', smsId: 'ref_629349830131' })] });
    await save({ referenceId: '629349830131' });
    expect(added).toEqual([]);
  });

  it('adds a repeat the user ticked anyway, under its own identity', async () => {
    const { save, added, bank } = make({ tx: [swiggy({ smsId: 'ref_629349830131' })] });
    await save({ referenceId: '629349830131', addAnyway: true });
    expect(added).toHaveLength(1);
    expect(added[0].smsId).toMatch(/^user_confirmed_/);
    expect(bank.currentBalance).toBe(786);
  });

  it('keeps a new reference on a row added anyway', async () => {
    const { save, added } = make({ tx: [swiggy()] });
    await save({ referenceId: '629349830999', addAnyway: true });
    expect(added[0].smsId).toBe('ref_629349830999');
  });

  it('two real payments of the same amount are both saved', async () => {
    const { save, added } = make({ tx: [swiggy()] });
    await save({ time: '14:32' }, { time: '19:05' });
    expect(added).toHaveLength(1);
    expect(added[0].timestamp).toBe(at('19:05') + 1000);
  });

  it('a credit keeps its reference, so scanning it again finds it', async () => {
    const first = make();
    await first.save({ type: 'credit', merchant: 'Acme', referenceId: '629349830777' });
    expect(first.added[0].smsId).toBe('ref_629349830777');
    const again = make({ income: [{ ...first.added[0], amount: 214, source: 'Acme' }] });
    await again.save({ type: 'credit', merchant: 'Acme', referenceId: '629349830777' });
    expect(again.added).toEqual([]);
  });
});

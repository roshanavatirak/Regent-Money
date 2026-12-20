jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
  CronExpression: {},
}));
jest.mock('pdf.js-extract', () => ({
  PDFExtract: class {
    extract = jest.fn();
  },
}));
jest.mock('../notifications/notifications.service', () => ({
  NotificationsService: class {},
}));

import { SyncService } from './sync.service';
import { LedgerRow } from './sms-dedupe.util';
import { cleanUpiRef, isScanPayRow, smsMovesScanPay } from './scan-pay.util';

/**
 * Scan & pay + the bank SMS and the UPI app's notification for the same payment, through the real
 * ingest code, against an in-memory ledger. Storage, encryption, locking and balance SQL are stubbed.
 */

const USER = 'user_1';
const T0 = new Date(2026, 10, 30, 14, 30, 0).getTime();
const HDFC = {
  id: 'bank_hdfc',
  userId: USER,
  bankName: 'HDFC Bank',
  accountNumberSuffix: '4020',
  smsSenderId: 'HDFCBK',
  smsConsent: true,
  isDeleted: false,
  currentBalance: 5000,
};
const KOTAK = {
  id: 'bank_kotak',
  userId: USER,
  bankName: 'Kotak',
  accountNumberSuffix: '1234',
  smsSenderId: 'KOTAKB',
  smsConsent: true,
  isDeleted: false,
  currentBalance: 1000,
};

function makeService() {
  const ledgers: Record<'transactions' | 'income', Map<string, any>> = {
    transactions: new Map(),
    income: new Map(),
  };
  const balanceCalls: Array<{ bank: string; delta?: number; absolute?: number }> = [];
  let seq = 0;

  const repoFor = (ledger: 'transactions' | 'income') => ({
    save: jest.fn(async (e: any) => {
      for (const row of Array.isArray(e) ? e : [e])
        ledgers[ledger].set(row.id, { ...row });
      return e;
    }),
    update: jest.fn(async (where: any, patch: any) => {
      const row = ledgers[ledger].get(where.id);
      if (row) Object.assign(row, patch);
    }),
  });

  const svc: any = Object.create(SyncService.prototype);
  svc.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  svc.transactionRepository = repoFor('transactions');
  svc.incomeRecordRepository = repoFor('income');
  svc.bankProfileRepository = {
    find: jest.fn(async () => [HDFC, KOTAK]),
    findOne: jest.fn(async ({ where }: any) => [HDFC, KOTAK].find((b) => b.id === where.id) || null),
  };
  svc.notificationsService = {
    findDuplicateReviews: jest.fn(async () => []),
    resolveStaleDuplicateReviews: jest.fn(async () => 0),
  };
  svc.fieldCipherService = {
    encryptCounterparty: jest.fn(async () => Buffer.from('enc')),
    encryptTransactionFields: jest.fn(async () => ({
      encAmount: Buffer.from('a'),
      encMerchant: Buffer.from('m'),
      encNote: Buffer.from('n'),
      merchantIdx: null,
      rowVersion: BigInt(1),
    })),
  };
  svc.withUserLock = (_u: string, fn: () => any) => fn();
  // Row changes go through updateLedgerRow (row_version guard); here it edits the in-memory row
  svc.updateLedgerRow = jest.fn(async (_u: string, ledger: 'transactions' | 'income', id: string, changes: any) => {
    const row = ledgers[ledger].get(id);
    if (!row) return false;
    Object.assign(row, changes);
    return true;
  });
  svc.invalidateUserSyncCache = jest.fn(async () => undefined);
  svc.sendSmsDuplicateReview = jest.fn(async () => undefined);
  svc.applySmsBalance = jest.fn(
    async (_u: string, b: any, _t: number, change: any) => {
      balanceCalls.push({ bank: b.id, ...change });
      return 0;
    },
  );
  svc.buildSmsLedgerEntity = jest.fn(
    async (
      _u: string,
      ledger: 'transactions' | 'income',
      item: any,
      options: any = {},
    ) => ({
      id: `${options.idPrefix || 'tx_sms_'}${++seq}`,
      amount: item.amount,
      timestamp: item.timestamp,
      bankProfileId: item.bankProfileId ?? null,
      smsId: item.smsId || item.contentId || null,
      contentId: item.contentId ?? null,
      party: item.merchant,
      category: item.category,
      detectedFrom: item.detectedFrom ?? null,
      isDeleted: !!options.isDeleted,
      status: options.status || 'cleared',
    }),
  );
  // Every stored row is a candidate (the real query narrows by time and identity)
  svc.loadSmsLedgerRows = jest.fn(
    async (_u: string, ledger: 'transactions' | 'income') => {
      const entities = new Map<string, any>();
      const rows: LedgerRow[] = [];
      for (const r of ledgers[ledger].values()) {
        entities.set(r.id, r);
        rows.push({
          id: r.id,
          amount: r.amount,
          timestamp: r.timestamp,
          smsId: r.smsId ?? null,
          contentId: r.contentId ?? null,
          party: r.party,
          bankProfileId: r.bankProfileId ?? null,
          isDeleted: !!r.isDeleted,
          notifId: r.notifId ?? null,
          notifSeen: r.notifSeen ?? null,
          balanceMoved: r.balanceMoved ?? null,
        });
      }
      return { rows, entities };
    },
  );

  return { svc: svc as SyncService, ledgers, balanceCalls };
}

const REF = '435219876610';

const scanPay = (over: any = {}) => ({
  clientId: 'sp_abcdef123',
  amount: 450,
  payee: 'Sharma General Store',
  vpa: 'sharmastore@okaxis',
  category: 'groceries',
  bankProfileId: 'bank_hdfc',
  referenceId: REF,
  app: 'com.google.android.apps.nbu.paisa.user',
  timestamp: T0,
  ...over,
});

const sms = (bank: 'hdfc' | 'kotak', over: any = {}) => ({
  sender: bank === 'hdfc' ? 'AX-HDFCBK' : 'AX-KOTAKB',
  timestamp: T0 + 30_000,
  smsId: `ref_${REF}`,
  contentId: 'sms_777',
  parsed: {
    amount: 450,
    type: 'debit' as const,
    merchant: 'SHARMAGENERAL',
    accountSuffix: bank === 'hdfc' ? '4020' : '1234',
    bankName: bank === 'hdfc' ? 'HDFC Bank' : 'Kotak',
    isSalary: false,
    referenceId: REF,
    ...over,
  },
});

const gpayNotif = () => ({
  source: 'com.google.android.apps.nbu.paisa.user',
  timestamp: T0 - 5_000,
  notifId: 'notif_222',
  parsed: {
    amount: 450,
    type: 'debit' as const,
    merchant: 'Sharma General Store',
    accountSuffix: 'XXXX',
    bankName: 'Bank',
    referenceId: REF,
  },
});

describe('scan-pay.util', () => {
  it('keeps only real UPI references', () => {
    expect(cleanUpiRef(' 435219876610 ')).toBe('435219876610');
    expect(cleanUpiRef('ABC123')).toBeUndefined();
    expect(cleanUpiRef(42)).toBeUndefined();
  });
  it('tells Scan & pay rows and when the SMS moves one', () => {
    const row: LedgerRow = { id: 'x', amount: 1, timestamp: 0, isDeleted: false, bankProfileId: 'a', notifSeen: 'regent.scanpay=scanpay_1' };
    expect(isScanPayRow(row)).toBe(true);
    expect(smsMovesScanPay(row, 'b')).toBe(true);
    expect(smsMovesScanPay(row, 'a')).toBe(false);
    expect(smsMovesScanPay({ ...row, notifSeen: 'com.phonepe.app=notif_1' }, 'b')).toBe(false);
  });
});

describe('Scan & pay', () => {
  it('saves one row on the picked account and moves its balance once, also when retried', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    const first: any = await svc.recordScanPay(USER, scanPay());
    expect(first).toMatchObject({ success: true, bankProfileId: 'bank_hdfc', accountSuffix: '4020' });
    const again: any = await svc.recordScanPay(USER, scanPay());
    expect(again.id).toBe(first.id);
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0]).toMatchObject({
      smsId: `ref_${REF}`,
      notifId: 'scanpay_sp_abcdef123',
      bankProfileId: 'bank_hdfc',
      balanceMoved: true,
      category: 'groceries',
    });
    expect(balanceCalls).toEqual([{ bank: 'bank_hdfc', delta: -450 }]);
  });

  it('the bank SMS for it completes the row without moving the balance again', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.recordScanPay(USER, scanPay());
    const res: any = await svc.ingestDirectSms(USER, sms('hdfc') as any);
    expect(res).toMatchObject({ success: true, merged: true });
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toEqual([{ bank: 'bank_hdfc', delta: -450 }]);
  });

  it('an SMS from another account moves the payment there', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.recordScanPay(USER, scanPay());
    await svc.ingestDirectSms(USER, sms('kotak') as any);
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0].bankProfileId).toBe('bank_kotak');
    expect(balanceCalls).toEqual([
      { bank: 'bank_hdfc', delta: -450 },
      { bank: 'bank_hdfc', delta: 450 },
      { bank: 'bank_kotak', delta: -450 },
    ]);
  });

  it('when the bank SMS came first, the row gets the payee and tag and keeps its account', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectSms(USER, sms('kotak') as any);
    const res: any = await svc.recordScanPay(USER, scanPay());
    expect(res).toMatchObject({ bankProfileId: 'bank_kotak' });
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0]).toMatchObject({ category: 'groceries', text: 'Sharma General Store' });
    expect(balanceCalls).toEqual([{ bank: 'bank_kotak', delta: -450 }]);
  });

  it("when Google Pay's notification came first, Scan & pay names the account and moves it once", async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, gpayNotif());
    expect(balanceCalls).toHaveLength(0);
    await svc.recordScanPay(USER, scanPay());
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0]).toMatchObject({ bankProfileId: 'bank_hdfc', balanceMoved: true });
    await svc.ingestDirectSms(USER, sms('hdfc') as any);
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toEqual([{ bank: 'bank_hdfc', delta: -450 }]);
  });

  it('with no account picked, the bank SMS names it and moves the balance', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.recordScanPay(USER, scanPay({ bankProfileId: undefined }));
    expect(balanceCalls).toHaveLength(0);
    await svc.ingestDirectSms(USER, sms('hdfc') as any);
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0].bankProfileId).toBe('bank_hdfc');
    expect(balanceCalls).toEqual([{ bank: 'bank_hdfc', delta: -450 }]);
  });
  // A payment to a person is finished in the UPI app itself, so Scan & pay saves it with no UPI reference.
  describe('paid in the UPI app (no reference)', () => {
    const person = (over: any = {}) =>
      scanPay({ referenceId: undefined, payee: 'Ravi Kumar', vpa: 'ravi.k@okhdfcbank', category: undefined, ...over });
    const paytm = (over: any = {}) => ({
      source: 'net.one97.paytm',
      timestamp: T0 + 20_000,
      notifId: 'notif_333',
      parsed: { amount: 450, type: 'debit' as const, merchant: 'Ravi Kumar', accountSuffix: 'XXXX', bankName: 'Bank', referenceId: REF, ...over },
    });

    it("the UPI app's notification and the bank SMS complete the same row", async () => {
      const { svc, ledgers, balanceCalls } = makeService();
      await svc.recordScanPay(USER, person());
      await svc.ingestDirectNotification(USER, paytm());
      expect(ledgers.transactions.size).toBe(1);
      await svc.ingestDirectSms(USER, sms('hdfc', { merchant: 'RAVI KUMAR' }) as any);
      expect(ledgers.transactions.size).toBe(1);
      expect(balanceCalls).toEqual([{ bank: 'bank_hdfc', delta: -450 }]);
    });

    it('the bank SMS alone completes it', async () => {
      const { svc, ledgers, balanceCalls } = makeService();
      await svc.recordScanPay(USER, person({ bankProfileId: undefined }));
      await svc.ingestDirectSms(USER, sms('kotak', { merchant: 'RAVI KUMAR' }) as any);
      expect(ledgers.transactions.size).toBe(1);
      expect([...ledgers.transactions.values()][0].bankProfileId).toBe('bank_kotak');
      expect(balanceCalls).toEqual([{ bank: 'bank_kotak', delta: -450 }]);
    });

    it("when the UPI app's notification came first, Scan & pay joins it", async () => {
      const { svc, ledgers } = makeService();
      await svc.ingestDirectNotification(USER, paytm({}));
      await svc.recordScanPay(USER, person({ timestamp: T0 + 60_000 }));
      expect(ledgers.transactions.size).toBe(1);
    });
  });
});

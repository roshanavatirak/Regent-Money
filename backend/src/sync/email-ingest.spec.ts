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

/**
 * Bank email + SMS + payment notification for the same payment, through the real ingest code,
 * against an in-memory ledger. Storage, encryption, locking and the balance SQL are stubbed.
 */

const USER = 'user_1';
const T0 = new Date(2026, 10, 30, 14, 30, 0).getTime();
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
  const balanceCalls: Array<{ delta?: number; absolute?: number }> = [];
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
  svc.bankProfileRepository = { find: jest.fn(async () => [KOTAK]) };
  svc.notificationsService = {
    findDuplicateReviews: jest.fn(async () => []),
    resolveStaleDuplicateReviews: jest.fn(async () => 0),
  };
  svc.fieldCipherService = {
    encryptCounterparty: jest.fn(async () => Buffer.from('enc')),
  };
  svc.withUserLock = (_u: string, fn: () => any) => fn();
  // Row changes go through updateLedgerRow (row_version guard); here it edits the in-memory row
  const rowUpdates: Array<{ ledger: string; id: string; changes: any }> = [];
  svc.updateLedgerRow = jest.fn(async (_u: string, ledger: 'transactions' | 'income', id: string, changes: any) => {
    rowUpdates.push({ ledger, id, changes });
    const row = ledgers[ledger].get(id);
    if (!row) return false;
    Object.assign(row, changes);
    return true;
  });
  // Email reading: one active mailbox linked to Kotak
  svc.dataSource = {
    query: jest.fn(async (sql: string) => {
      if (/FROM core\.mailbox_connections/.test(sql)) return [{ id: 'mbx_1', status: 'active', provider: 'gmail' }];
      if (/FROM core\.mailbox_account_links/.test(sql)) return [{ bank_profile_id: 'bank_kotak' }];
      return [];
    }),
  };
  svc.userMerchantTagRepository = { find: jest.fn(async () => []) };
  svc.loadTemplateRules = jest.fn(async () => new Map());
  svc.invalidateUserSyncCache = jest.fn(async () => undefined);
  svc.sendSmsDuplicateReview = jest.fn(async () => undefined);
  svc.applySmsBalance = jest.fn(
    async (_u: string, _b: any, _t: number, change: any) => {
      balanceCalls.push(change);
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
          emailId: r.emailId ?? null,
        });
      }
      return { rows, entities };
    },
  );

  return { svc: svc as SyncService, ledgers, balanceCalls, rowUpdates };
}

const phonepe = (over: any = {}) => ({
  source: 'com.phonepe.app',
  timestamp: T0,
  notifId: 'notif_111',
  parsed: {
    amount: 120,
    type: 'debit' as const,
    merchant: 'Sharma Tea Stall',
    accountSuffix: 'XXXX',
    bankName: 'Bank',
    ...over,
  },
});

const kotakSms = (over: any = {}) => ({
  sender: 'AX-KOTAKB',
  timestamp: T0 + 40_000,
  smsId: 'sms_900',
  contentId: 'sms_900',
  parsed: {
    amount: 120,
    type: 'debit' as const,
    merchant: 'SHARMATEA',
    accountSuffix: '1234',
    bankName: 'Kotak',
    isSalary: false,
    ...over,
  },
});

const kotakEmail = (over: any = {}) => ({
  mailboxId: 'mbx_1',
  items: [
    {
      emailId: 'mail_00000000000000aa',
      senderDomain: 'kotak.com',
      dkimPass: true,
      type: 'debit' as const,
      amount: 120,
      merchant: 'Sharma Tea Stall',
      timestamp: T0,
      timeApprox: false,
      accountSuffix: '1234',
      ...over,
    },
  ],
});

describe('Email reading through the real ingest code', () => {
  it('a new email creates one row on the linked account and moves the balance', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    const res: any = await svc.ingestEmailItems(USER, kotakEmail());
    expect(res).toMatchObject({ success: true, added: 1 });
    const row = [...ledgers.transactions.values()][0];
    expect(row).toMatchObject({ bankProfileId: 'bank_kotak', emailId: 'mail_00000000000000aa', detectedFrom: 'email:gmail' });
    expect(row.id.startsWith('tx_mail_')).toBe(true);
    expect(balanceCalls).toEqual([{ delta: -120 }]);
  });

  it('the same email read again changes nothing', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestEmailItems(USER, kotakEmail());
    const again: any = await svc.ingestEmailItems(USER, kotakEmail());
    expect(again).toMatchObject({ added: 0, alreadyRecorded: 1 });
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toHaveLength(1);
  });

  it('SMS first, then the email: one row, balance moved once', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectSms(USER, kotakSms() as any);
    const res: any = await svc.ingestEmailItems(USER, kotakEmail({ timestamp: T0 + 10 * 60_000 }));
    expect(res).toMatchObject({ attached: 1, added: 0 });
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0].emailId).toBe('mail_00000000000000aa');
    expect(balanceCalls).toHaveLength(1);
  });

  it('email first, then the SMS: one row, balance moved once, the SMS gives the exact time', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestEmailItems(USER, kotakEmail({ timestamp: T0 + 2 * 60 * 60_000, timeApprox: true }));
    const res: any = await svc.ingestDirectSms(USER, kotakSms() as any);
    expect(res).toMatchObject({ duplicate: true, idempotent: true });
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0]).toMatchObject({ contentId: 'sms_900', timestamp: T0 + 40_000 });
    expect(balanceCalls).toHaveLength(1);
  });

  it('notification first, then the email: the email completes it and moves the balance', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, phonepe());
    const res: any = await svc.ingestEmailItems(USER, kotakEmail({ timestamp: T0 + 5 * 60_000 }));
    expect(res).toMatchObject({ merged: 1 });
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0]).toMatchObject({ notifId: 'notif_111', bankProfileId: 'bank_kotak' });
    expect(balanceCalls).toEqual([{ delta: -120 }]);

    // ...and the SMS that arrives later neither adds a row nor moves the balance again
    await svc.ingestDirectSms(USER, kotakSms() as any);
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toHaveLength(1);
  });

  it('email first, then the notification: attaches, nothing more', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestEmailItems(USER, kotakEmail());
    const res: any = await svc.ingestDirectNotification(USER, phonepe());
    expect(res).toMatchObject({ duplicate: true, merged: true });
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toHaveLength(1);
  });

  it('every change to an existing row goes through updateLedgerRow, never a plain update', async () => {
    const { svc, rowUpdates } = makeService();
    const plain = (svc as any).transactionRepository.update;
    // SMS first, email attaches
    await svc.ingestDirectSms(USER, kotakSms() as any);
    plain.mockClear();
    await svc.ingestEmailItems(USER, kotakEmail({ timestamp: T0 + 10 * 60_000 }));
    expect(plain).not.toHaveBeenCalled();
    expect(rowUpdates.at(-1)?.changes).toMatchObject({ emailId: 'mail_00000000000000aa' });

    // Email first, SMS attaches
    const second = makeService();
    await second.svc.ingestEmailItems(USER, kotakEmail({ timestamp: T0 + 2 * 60 * 60_000, timeApprox: true }));
    const plain2 = (second.svc as any).transactionRepository.update;
    plain2.mockClear();
    await second.svc.ingestDirectSms(USER, kotakSms() as any);
    expect(plain2).not.toHaveBeenCalled();
    expect(second.rowUpdates.at(-1)?.changes).toMatchObject({ contentId: 'sms_900', timestamp: T0 + 40_000 });
  });

  it('rejects an email whose DKIM failed or whose sender is not a bank', async () => {
    const { svc, ledgers } = makeService();
    expect(await svc.ingestEmailItems(USER, kotakEmail({ dkimPass: false }))).toMatchObject({ rejected: 1, added: 0 });
    expect(await svc.ingestEmailItems(USER, kotakEmail({ senderDomain: 'kotak.com.evil.in' }))).toMatchObject({ rejected: 1 });
    expect(ledgers.transactions.size).toBe(0);
  });

  it('ignores another bank the mailbox is not linked to', async () => {
    const { svc, ledgers } = makeService();
    const res: any = await svc.ingestEmailItems(USER, kotakEmail({ senderDomain: 'hdfcbank.net' }));
    expect(res).toMatchObject({ ignored: 1, added: 0 });
    expect(ledgers.transactions.size).toBe(0);
  });

  it('a stated balance with an exact time sets the balance instead of a delta', async () => {
    const { svc, balanceCalls } = makeService();
    await svc.ingestEmailItems(USER, kotakEmail({ availableBalance: 880 }));
    expect(balanceCalls).toEqual([{ absolute: 880 }]);
  });
});

describe('"Which account?" for emails that don\'t say the account', () => {
  const KOTAK2 = { ...KOTAK, id: 'bank_kotak_2', accountNumberSuffix: '5678' };

  /** Two Kotak accounts linked to the mailbox, so an email with no last digits is unclear. */
  function twoAccounts() {
    const made = makeService();
    const svc: any = made.svc;
    svc.bankProfileRepository = {
      find: jest.fn(async () => [KOTAK, KOTAK2]),
      findOne: jest.fn(async ({ where }: any) => [KOTAK, KOTAK2].find((b) => b.id === where.id) || null),
    };
    svc.dataSource.query = jest.fn(async (sql: string) => {
      if (/FROM core\.mailbox_connections/.test(sql)) return [{ id: 'mbx_1', status: 'active', provider: 'gmail' }];
      if (/FROM core\.mailbox_account_links/.test(sql)) return [{ bank_profile_id: 'bank_kotak' }, { bank_profile_id: 'bank_kotak_2' }];
      const m = sql.match(/FROM finance\.(transactions|income_records) WHERE id = \$1/);
      if (m) {
        const ledger = m[1] === 'transactions' ? 'transactions' : 'income';
        return [...made.ledgers[ledger as 'transactions' | 'income'].values()]
          .filter((r) => !r.isDeleted)
          .map((r) => ({ id: r.id, email_id: r.emailId, bank_profile_id: r.bankProfileId, status: r.status, timestamp: r.timestamp, row_version: '1', amount: r.amount, enc_amount: null }));
      }
      return [];
    });
    svc.notificationsService.sendNotification = jest.fn(async () => ({ id: 'notif_x' }));
    svc.notificationsService.resolveNotification = jest.fn(async () => undefined);
    Object.defineProperty(svc, 'transferLinker', { value: { linkRows: jest.fn(async () => undefined), adoptMirror: jest.fn(async () => null) } });
    return { ...made, svc };
  }

  it('saves the row with no account, moves no balance, and asks once with the bank\'s accounts', async () => {
    const { svc, ledgers, balanceCalls } = twoAccounts();
    const res: any = await svc.ingestEmailItems(USER, kotakEmail({ accountSuffix: undefined }));
    expect(res).toMatchObject({ added: 1, unassigned: 1 });
    const row = [...ledgers.transactions.values()][0];
    expect(row.bankProfileId).toBeNull();
    expect(balanceCalls).toEqual([]);
    expect(svc.notificationsService.sendNotification).toHaveBeenCalledTimes(1);
    const [, sent] = svc.notificationsService.sendNotification.mock.calls[0];
    expect(sent.title).toBe('Which account? ₹120');
    expect(sent.body).toBe('Sharma Tea Stall, from a Kotak email.');
    expect(sent.payload).toEqual({
      action: 'choose_account',
      source: 'email',
      rows: [{ ledger: 'transactions', id: row.id, bankProfileIds: ['bank_kotak', 'bank_kotak_2'] }],
    });
  });

  it('the details sent with the notification are only row ids', async () => {
    const { svc } = twoAccounts();
    await svc.ingestEmailItems(USER, kotakEmail({ accountSuffix: undefined, merchant: 'SWIGGY', amount: 4321 }));
    const [, sent] = svc.notificationsService.sendNotification.mock.calls[0];
    const payload = JSON.stringify(sent.payload);
    for (const leak of ['4321', 'SWIGGY', 'kotak.com', String(T0)]) expect(payload).not.toContain(leak);
  });

  it('a merchant name loses email addresses, phone numbers and long numbers before it is stored', async () => {
    const { svc, ledgers } = twoAccounts();
    await svc.ingestEmailItems(USER, kotakEmail({ accountSuffix: '1234', merchant: 'Rohit rohit@gmail.com 9876543210 482913' }));
    const row = [...ledgers.transactions.values()][0];
    expect(row.party).toBe('Rohit');
  });

  it('one prompt for many rows from one check', async () => {
    const { svc } = twoAccounts();
    const items = [0, 1, 2].map((i) => ({
      ...kotakEmail({ accountSuffix: undefined }).items[0],
      emailId: `mail_00000000000000b${i}`,
      amount: 100 + i,
      timestamp: T0 + i * 24 * 60 * 60_000,
    }));
    await svc.ingestEmailItems(USER, { mailboxId: 'mbx_1', items } as any);
    expect(svc.notificationsService.sendNotification).toHaveBeenCalledTimes(1);
    const [, sent] = svc.notificationsService.sendNotification.mock.calls[0];
    expect(sent.title).toBe('Which account? 3 payments');
    expect(sent.payload.rows).toHaveLength(3);
  });

  it('no prompt when the email names the account', async () => {
    const { svc } = twoAccounts();
    await svc.ingestEmailItems(USER, kotakEmail({ accountSuffix: '5678' }));
    expect(svc.notificationsService.sendNotification).not.toHaveBeenCalled();
  });

  it('the answer puts the row on the account and moves its balance once', async () => {
    const { svc, ledgers, balanceCalls } = twoAccounts();
    await svc.ingestEmailItems(USER, kotakEmail({ accountSuffix: undefined }));
    const row = [...ledgers.transactions.values()][0];
    const res = await svc.assignEmailRowAccount(USER, {
      ledger: 'transactions',
      id: row.id,
      bankProfileId: 'bank_kotak_2',
      notificationId: 'notif_x',
      resolve: true,
    });
    expect(res).toEqual({ success: true, already: false });
    expect(row.bankProfileId).toBe('bank_kotak_2');
    expect(balanceCalls).toEqual([{ delta: -120 }]);
    expect(svc.notificationsService.resolveNotification).toHaveBeenCalledWith(USER, 'notif_x', 'assigned');

    // Answering again (another phone, a second tap) changes nothing
    const again = await svc.assignEmailRowAccount(USER, { ledger: 'transactions', id: row.id, bankProfileId: 'bank_kotak' });
    expect(again).toEqual({ success: true, already: true });
    expect(row.bankProfileId).toBe('bank_kotak_2');
    expect(balanceCalls).toHaveLength(1);
  });

  it('an SMS that names the account fills it in and moves the balance once', async () => {
    const { svc, ledgers, balanceCalls } = twoAccounts();
    await svc.ingestEmailItems(USER, kotakEmail({ accountSuffix: undefined }));
    expect(balanceCalls).toEqual([]);
    await svc.ingestDirectSms(USER, kotakSms({ accountSuffix: '5678' }) as any);
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0].bankProfileId).toBe('bank_kotak_2');
    expect(balanceCalls).toHaveLength(1);
  });

  it('refuses an account that isn\'t the user\'s', async () => {
    const { svc, ledgers } = twoAccounts();
    await svc.ingestEmailItems(USER, kotakEmail({ accountSuffix: undefined }));
    const row = [...ledgers.transactions.values()][0];
    await expect(
      svc.assignEmailRowAccount(USER, { ledger: 'transactions', id: row.id, bankProfileId: 'bank_other' }),
    ).rejects.toThrow('Bank account not found.');
  });
});

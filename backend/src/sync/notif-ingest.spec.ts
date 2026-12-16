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
 * Payment notification + bank SMS for the same payment, through the real ingest code, against an
 * in-memory ledger. Storage, encryption, locking and the balance SQL are stubbed.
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
  svc.updateLedgerRow = jest.fn(async (_u: string, ledger: 'transactions' | 'income', id: string, changes: any) => {
    const row = ledgers[ledger].get(id);
    if (!row) return false;
    Object.assign(row, changes);
    return true;
  });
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
        });
      }
      return { rows, entities };
    },
  );

  return { svc: svc as SyncService, ledgers, balanceCalls };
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

describe('Notification then SMS for one payment', () => {
  it('creates one row, then the SMS completes it, moves the balance once, and stays silent', async () => {
    const { svc, ledgers, balanceCalls } = makeService();

    const first: any = await svc.ingestDirectNotification(USER, phonepe());
    expect(first).toMatchObject({
      ingested: true,
      appName: 'PhonePe',
      bankName: null,
    });
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toHaveLength(0); // PhonePe didn't say the account

    const second: any = await svc.ingestDirectSms(USER, kotakSms() as any);
    expect(second).toMatchObject({
      success: true,
      merged: true,
      ingested: false,
    });
    expect(ledgers.transactions.size).toBe(1);
    const row = [...ledgers.transactions.values()][0];
    expect(row).toMatchObject({
      notifId: 'notif_111',
      smsId: 'sms_900',
      contentId: 'sms_900',
      bankProfileId: 'bank_kotak',
      timestamp: T0 + 40_000,
    });
    expect(balanceCalls).toEqual([{ delta: -120 }]);
  });

  it('a retried notification and a re-scanned SMS change nothing more', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, phonepe());
    await svc.ingestDirectSms(USER, kotakSms() as any);

    expect(await svc.ingestDirectNotification(USER, phonepe())).toMatchObject({
      duplicate: true,
      idempotent: true,
    });
    expect(await svc.ingestDirectSms(USER, kotakSms() as any)).toMatchObject({
      duplicate: true,
      idempotent: true,
    });
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toHaveLength(1);
  });
});

describe('SMS then notification', () => {
  it('the notification attaches to the SMS row and adds nothing', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectSms(
      USER,
      kotakSms({ referenceId: '432112345678' }) as any,
    );
    expect(balanceCalls).toHaveLength(1);

    const res: any = await svc.ingestDirectNotification(
      USER,
      phonepe({ referenceId: '432112345678' }),
    );
    expect(res).toMatchObject({ duplicate: true, merged: true });
    expect(ledgers.transactions.size).toBe(1);
    expect([...ledgers.transactions.values()][0].notifId).toBe('notif_111');
    expect(balanceCalls).toHaveLength(1);
  });
});

describe('Notification only', () => {
  it('money received goes to income; a bank app with the account digits picks that account', async () => {
    const { svc, ledgers } = makeService();
    await svc.ingestDirectNotification(USER, {
      source: 'com.msf.kbank.mobile',
      timestamp: T0,
      notifId: 'notif_222',
      parsed: {
        amount: 500,
        type: 'credit',
        merchant: 'Amit Verma',
        accountSuffix: '1234',
        bankName: 'Kotak',
      },
    } as any);
    const inc = [...ledgers.income.values()];
    expect(inc).toHaveLength(1);
    expect(inc[0]).toMatchObject({
      bankProfileId: 'bank_kotak',
      notifId: 'notif_222',
    });
    expect(ledgers.transactions.size).toBe(0);
  });

  it('the UPI reference becomes the row identity the SMS will carry', async () => {
    const { svc, ledgers } = makeService();
    await svc.ingestDirectNotification(
      USER,
      phonepe({ referenceId: '432112345678' }),
    );
    expect([...ledgers.transactions.values()][0].smsId).toBe(
      'ref_432112345678',
    );
  });

  it('never reads chat or SMS apps, even ones that handle UPI', async () => {
    const { svc, ledgers } = makeService();
    for (const source of ['com.whatsapp', 'com.truecaller', 'com.google.android.apps.messaging']) {
      const res: any = await svc.ingestDirectNotification(USER, {
        ...phonepe(),
        source,
        appName: 'WhatsApp',
      } as any);
      expect(res).toEqual({ success: false, reason: 'unsupported_source' });
    }
    expect(ledgers.transactions.size).toBe(0);
  });

  it('takes a UPI app the phone found and the person turned on, named by the phone', async () => {
    const { svc, ledgers } = makeService();
    const res: any = await svc.ingestDirectNotification(USER, {
      ...phonepe(),
      source: 'com.newbank.upi',
      appName: 'NewBank <b>UPI</b>',
    } as any);
    expect(res.success).toBe(true);
    expect(res.appName).toBe('NewBank bUPIb');
    expect(ledgers.transactions.size).toBe(1);
  });

  it('two identical ₹120 notifications minutes apart are two payments', async () => {
    const { svc, ledgers } = makeService();
    await svc.ingestDirectNotification(USER, phonepe());
    await svc.ingestDirectNotification(USER, {
      ...phonepe(),
      notifId: 'notif_112',
      timestamp: T0 + 3 * 60_000,
    });
    expect(ledgers.transactions.size).toBe(2);
  });
});

describe('SMS kind from the phone', () => {
  it('reaches the stored row, so the tag can come from it without the SMS text', async () => {
    const { svc } = makeService();
    await svc.ingestDirectSms(
      USER,
      kotakSms({ merchant: 'Spends', kind: 'card_bill_payment', confidence: 0.8 }) as any,
    );
    const item = (svc as any).buildSmsLedgerEntity.mock.calls[0][2];
    expect(item.kind).toBe('card_bill_payment');
  });

  it('picks the tag after the user\'s own rules', async () => {
    const { svc } = makeService();
    const classify = (svc as any).classifyCategory.bind(svc);
    expect(await classify('Spends', USER, [], undefined, 'card_bill_payment')).toBe('card_bill');
    expect(await classify('Spends', USER, [], undefined, 'account_debit')).toBe('miscellaneous');
    expect(
      await classify('Spends', USER, [{ merchantNormalized: 'spends', tag: 'shopping' }], undefined, 'card_bill_payment'),
    ).toBe('shopping');
  });
});

describe('Credits the parser is unsure of', () => {
  const credit = (over: any = {}) =>
    kotakSms({ type: 'credit', merchant: 'Credits', kind: 'account_credit', ...over });

  it('are kept for review: not announced, balance not moved by the amount', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    const res: any = await svc.ingestDirectSms(USER, credit({ confidence: 0.45 }) as any);
    expect(res).toMatchObject({ success: true, ingested: false, needsReview: true });
    const rows = [...ledgers.income.values()];
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('needs_review');
    expect(balanceCalls).toEqual([]);
  });

  it('still take a balance the bank states', async () => {
    const { svc, balanceCalls } = makeService();
    await svc.ingestDirectSms(USER, credit({ confidence: 0.45, availableBalance: 5400 }) as any);
    expect(balanceCalls).toEqual([{ absolute: 5400 }]);
  });

  it('are counted as before when confident, or when an older phone sends no score', async () => {
    for (const confidence of [0.9, 0.7, undefined]) {
      const { svc, ledgers, balanceCalls } = makeService();
      const res: any = await svc.ingestDirectSms(USER, credit({ confidence }) as any);
      expect(res.ingested).toBe(true);
      expect(res.needsReview).toBeUndefined();
      expect([...ledgers.income.values()][0].status).toBe('cleared');
      expect(balanceCalls).toEqual([{ delta: 120 }]);
    }
  });

  it('never apply to debits', async () => {
    const { svc, ledgers } = makeService();
    const res: any = await svc.ingestDirectSms(USER, kotakSms({ confidence: 0.3 }) as any);
    expect(res.ingested).toBe(true);
    expect([...ledgers.transactions.values()][0].status).toBe('cleared');
  });
});

describe('Answering a review from the app', () => {
  const validate = (p: any) =>
    (Object.create(SyncService.prototype) as any).validateOutboxPayload(
      { table: 'finance.income_records', textField: 'source', cols: {} },
      p,
      false,
      Date.now(),
    );

  it('lets the app clear an income row, but never mark one for review', () => {
    expect(validate({ status: 'cleared' }).status).toBe('cleared');
    expect(() => validate({ status: 'needs_review' })).toThrow();
    expect(() => validate({ status: 'pending' })).toThrow();
  });
});

describe('Template answers the user saved', () => {
  const TPL = 'tpl_0a1b2c3d';
  const credit = (over: any = {}) =>
    kotakSms({ type: 'credit', merchant: 'Credits', kind: 'account_credit', templateKey: TPL, ...over });
  const withRules = (svc: any, rules: Array<[string, string]>) => {
    svc.loadTemplateRules = jest.fn(async () => new Map(rules));
  };

  it('"not money in" drops the next SMS of that template, saving nothing', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    withRules(svc, [[TPL, 'not_money_in']]);
    const res: any = await svc.ingestDirectSms(USER, credit({ confidence: 0.9 }) as any);
    expect(res).toMatchObject({ success: false, reason: 'user_template_rule' });
    expect(ledgers.income.size).toBe(0);
    expect(balanceCalls).toEqual([]);
  });

  it('"money in" counts it without asking, even with a low score', async () => {
    const { svc, ledgers } = makeService();
    withRules(svc, [[TPL, 'money_in']]);
    const res: any = await svc.ingestDirectSms(USER, credit({ confidence: 0.4 }) as any);
    expect(res.ingested).toBe(true);
    expect([...ledgers.income.values()][0].status).toBe('cleared');
  });

  it('other templates and debits are untouched, and the key reaches the row', async () => {
    const { svc } = makeService();
    withRules(svc, [['tpl_ffffffff', 'not_money_in']]);
    const res: any = await svc.ingestDirectSms(USER, credit({ confidence: 0.9 }) as any);
    expect(res.ingested).toBe(true);
    expect((svc as any).buildSmsLedgerEntity.mock.calls[0][2].templateKey).toBe(TPL);
  });
});

describe('smsDecision', () => {
  const { smsDecision } = require('./sync.service');
  const rules = new Map([
    ['tpl_00000001', 'not_money_in'],
    ['tpl_00000002', 'money_in'],
    ['tpl_00000003', 'not_money_out'],
    ['tpl_00000004', 'money_out'],
  ]);
  it('rule first, then the score', () => {
    expect(smsDecision('credit', 0.95, 'tpl_00000001', rules)).toBe('drop');
    expect(smsDecision('credit', 0.2, 'tpl_00000002', rules)).toBe('count');
    expect(smsDecision('credit', 0.69, undefined, rules)).toBe('review');
    expect(smsDecision('credit', undefined, undefined, rules)).toBe('count');
  });
  it('spends count unless the user said messages like this are not money out', () => {
    expect(smsDecision('debit', 0.1, 'tpl_00000001', rules)).toBe('count');
    expect(smsDecision('debit', 0.1, undefined, rules)).toBe('count');
    expect(smsDecision('debit', 0.99, 'tpl_00000003', rules)).toBe('drop');
    expect(smsDecision('debit', 0.1, 'tpl_00000004', rules)).toBe('count');
    // a credit answer never touches a spend, nor the other way round
    expect(smsDecision('credit', 0.95, 'tpl_00000003', rules)).toBe('count');
  });
});

describe('Inbox catch-up credits', () => {
  it('a low-score credit is held and does not move the balance', async () => {
    const { svc, ledgers } = makeService();
    const bank = { ...KOTAK };
    (svc as any).bankProfileRepository.findOne = jest.fn(async () => bank);
    (svc as any).bankProfileRepository.save = jest.fn(async (b: any) => b);
    (svc as any).userMerchantTagRepository = { find: jest.fn(async () => []) };
    (svc as any).dataSource = { query: jest.fn(async () => []) };
    const row = (over: any) => ({ amount: 100, type: 'credit', date: '2026-11-30', merchant: 'X', ...over });
    const res: any = await svc.syncSmsCatchup(USER, {
      bankProfileId: KOTAK.id,
      transactions: [
        row({ timestamp: T0, contentId: 'sms_1', confidence: 0.9 }),
        row({ timestamp: T0 + 1000, contentId: 'sms_2', confidence: 0.4, amount: 270.4 }),
      ],
    } as any);
    expect(res).toMatchObject({ addedIncomeCount: 2, needsReviewCount: 1 });
    const statuses = [...ledgers.income.values()].map((r) => r.status).sort();
    expect(statuses).toEqual(['cleared', 'needs_review']);
    expect(bank.currentBalance).toBe(1100);
  });

  it('a spend whose template the user marked "not money out" is skipped', async () => {
    const { svc, ledgers } = makeService();
    const bank = { ...KOTAK };
    (svc as any).bankProfileRepository.findOne = jest.fn(async () => bank);
    (svc as any).bankProfileRepository.save = jest.fn(async (b: any) => b);
    (svc as any).userMerchantTagRepository = { find: jest.fn(async () => []) };
    (svc as any).dataSource = {
      query: jest.fn(async (sql: string) =>
        sql.includes('FROM finance.sms_template_rules') ? [{ template_key: 'tpl_0000000a', answer: 'not_money_out' }] : [],
      ),
    };
    const row = (over: any) => ({ amount: 100, type: 'debit', date: '2026-11-30', merchant: 'X', ...over });
    await svc.syncSmsCatchup(USER, {
      bankProfileId: KOTAK.id,
      transactions: [
        row({ timestamp: T0, contentId: 'sms_d1', templateKey: 'tpl_0000000a' }),
        row({ timestamp: T0 + 1000, contentId: 'sms_d2', templateKey: 'tpl_0000000b', amount: 40 }),
      ],
    } as any);
    const kept = [...ledgers.transactions.values()];
    expect(kept).toHaveLength(1);
    expect(kept[0].amount).toBe(40);
  });
});

describe('Saved template answers: list and forget', () => {
  it('lists answers newest first with the latest payment name, and forgets one', async () => {
    const { svc } = makeService();
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM finance.sms_template_rules WHERE')) {
        return [
          { template_key: 'tpl_00000002', answer: 'not_money_in', updated_at: '200' },
          { template_key: 'tpl_00000001', answer: 'money_in', updated_at: '100' },
        ];
      }
      if (sql.includes('DISTINCT ON')) {
        return [{ template_key: 'tpl_00000002', id: 'income_sms_x', enc_amount: Buffer.from('a'), enc_source: Buffer.from('b'), row_version: '2' }];
      }
      return [];
    });
    (svc as any).dataSource = { query };
    (svc as any).fieldCipherService.decryptIncomeFields = jest.fn(async () => ({ source: 'slice' }));

    expect(await svc.getSmsTemplateRules(USER)).toEqual([
      { templateKey: 'tpl_00000002', answer: 'not_money_in', updatedAt: 200, label: 'slice' },
      { templateKey: 'tpl_00000001', answer: 'money_in', updatedAt: 100, label: null },
    ]);

    await svc.deleteSmsTemplateRule(USER, 'tpl_00000002');
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('DELETE FROM finance.sms_template_rules'), [USER, 'tpl_00000002']);
    await expect(svc.deleteSmsTemplateRule(USER, 'drop table')).rejects.toThrow();
  });
});

describe('Flagging an older spend from the phone', () => {
  it('a spend can be flagged and answered; other statuses are refused', () => {
    const validate = (p: any) =>
      (Object.create(SyncService.prototype) as any).validateOutboxPayload(
        { table: 'finance.transactions', textField: 'merchant', cols: {} },
        p,
        false,
        Date.now(),
      );
    expect(validate({ status: 'needs_review_counted' }).status).toBe('needs_review_counted');
    expect(validate({ status: 'cleared' }).status).toBe('cleared');
    expect(() => validate({ status: 'needs_review' })).toThrow();
  });
});

describe('Balance from a notification', () => {
  const kotakApp = (over: any = {}) => ({
    ...phonepe({ accountSuffix: '1234', bankName: 'Kotak', merchant: 'Spends', amount: 4.07, ...over }),
    source: 'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge',
    notifId: 'notif_811',
  });

  it('moves the known account at once (no SMS needed)', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, kotakApp());
    expect(balanceCalls).toEqual([{ delta: -4.07 }]);
    expect([...ledgers.transactions.values()][0]).toMatchObject({ bankProfileId: 'bank_kotak', balanceMoved: true });

    await svc.ingestDirectNotification(USER, kotakApp()); // retried
    expect(balanceCalls).toHaveLength(1);
  });

  it('remembers the app, and keeps it when the SMS completes the row', async () => {
    const { svc, ledgers } = makeService();
    await svc.ingestDirectNotification(USER, phonepe());
    await svc.ingestDirectSms(USER, kotakSms());
    const rows = [...ledgers.transactions.values()];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ contentId: 'sms_900', detectedFrom: 'app:com.phonepe.app' });
  });

  it('money received adds to it', async () => {
    const { svc, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, kotakApp({ type: 'credit', amount: 500 }));
    expect(balanceCalls).toEqual([{ delta: 500 }]);
  });

  it('the SMS that follows does not count it again', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, kotakApp());
    const res: any = await svc.ingestDirectSms(USER, kotakSms({ amount: 4.07 }) as any);
    expect(res.merged).toBe(true);
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toEqual([{ delta: -4.07 }]);
  });

  it('the SMS that follows still sets a balance the bank states', async () => {
    const { svc, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, kotakApp());
    await svc.ingestDirectSms(USER, kotakSms({ amount: 4.07, availableBalance: 990 }) as any);
    expect(balanceCalls).toEqual([{ delta: -4.07 }, { absolute: 990 }]);
  });

  it('a row saved before this fix is counted by its SMS, once', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, kotakApp());
    [...ledgers.transactions.values()][0].balanceMoved = null;
    balanceCalls.length = 0;
    await svc.ingestDirectSms(USER, kotakSms({ amount: 4.07 }) as any);
    await svc.ingestDirectSms(USER, kotakSms({ amount: 4.07 }) as any);
    expect(balanceCalls).toEqual([{ delta: -4.07 }]);
  });

  it('PhonePe without the account, then the bank app with the same reference: one row, counted once', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    await svc.ingestDirectNotification(USER, phonepe({ amount: 4.07, referenceId: '432112345678' }));
    expect(balanceCalls).toEqual([]);
    await svc.ingestDirectNotification(USER, kotakApp({ referenceId: '432112345678' }));
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toEqual([{ delta: -4.07 }]);
  });

  describe('two apps, no shared reference', () => {
    const paytm = (id: string, at: number) => ({
      ...phonepe({ type: 'credit', amount: 2000, merchant: 'Kartik Gopal Avatirak' }), source: 'net.one97.paytm', notifId: id, timestamp: at,
    });
    const kotak = (id: string, at: number) => ({
      ...kotakApp({ type: 'credit', amount: 2000, merchant: 'KARTIK GOPAL AVATIRAK' }), notifId: id, timestamp: at,
    });

    it.each([['Paytm first', true], ['Kotak first', false]])('%s: one payment, counted once, also after a retry and the SMS', async (_n, paytmFirst) => {
      const { svc, ledgers, balanceCalls } = makeService();
      const a = paytm('notif_p', T0), b = kotak('notif_k', T0 + 15_000);
      for (const n of paytmFirst ? [a, b, b, a] : [b, a, a, b]) await svc.ingestDirectNotification(USER, n);
      await svc.ingestDirectSms(USER, kotakSms({ type: 'credit', amount: 2000 }) as any);
      expect(ledgers.income.size).toBe(1);
      expect([...ledgers.income.values()][0]).toMatchObject({ bankProfileId: 'bank_kotak', balanceMoved: true });
      expect(balanceCalls).toEqual([{ delta: 2000 }]);
    });

    it('two real payments seen by both apps stay two', async () => {
      const { svc, ledgers, balanceCalls } = makeService();
      await svc.ingestDirectNotification(USER, paytm('p1', T0));
      await svc.ingestDirectNotification(USER, kotak('k1', T0 + 10_000));
      await svc.ingestDirectNotification(USER, paytm('p2', T0 + 60_000));
      await svc.ingestDirectNotification(USER, kotak('k2', T0 + 70_000));
      expect(ledgers.income.size).toBe(2);
      expect(balanceCalls).toEqual([{ delta: 2000 }, { delta: 2000 }]);
    });

    it('a payment the user deleted is not brought back by the second app', async () => {
      const { svc, ledgers, balanceCalls } = makeService();
      await svc.ingestDirectNotification(USER, paytm('p1', T0));
      [...ledgers.income.values()][0].isDeleted = true;
      await svc.ingestDirectNotification(USER, kotak('k1', T0 + 10_000));
      expect(ledgers.income.size).toBe(1);
      expect(balanceCalls).toEqual([]);
    });

    it('the UPI app gives the name and tag the bank app left out', async () => {
      const { svc, ledgers } = makeService();
      (svc as any).classifyCategory = jest.fn(async () => 'food');
      await svc.ingestDirectNotification(USER, kotakApp({ amount: 120 }));
      [...ledgers.transactions.values()][0].category = 'miscellaneous';
      await svc.ingestDirectNotification(USER, phonepe());
      expect(ledgers.transactions.size).toBe(1);
      expect([...ledgers.transactions.values()][0]).toMatchObject({ text: 'Sharma Tea Stall', category: 'food' });
    });
  });

  it('a typed payment that gets a notification, then its SMS, stays counted once', async () => {
    const { svc, ledgers, balanceCalls } = makeService();
    ledgers.transactions.set('tx_manual_1', {
      id: 'tx_manual_1', amount: 4.07, timestamp: T0, smsId: 'manual_entry', bankProfileId: 'bank_kotak', party: 'Tea', isDeleted: false,
    });
    await svc.ingestDirectNotification(USER, kotakApp());
    await svc.ingestDirectSms(USER, kotakSms({ amount: 4.07 }) as any);
    expect(ledgers.transactions.size).toBe(1);
    expect(balanceCalls).toEqual([]);
  });

  describe('inbox catch-up', () => {
    const catchup = (svc: any) =>
      svc.syncSmsCatchup(USER, {
        bankProfileId: 'bank_kotak',
        transactions: [{ type: 'debit', amount: 120, merchant: 'SHARMATEA', timestamp: T0 + 40_000, smsId: 'sms_900', contentId: 'sms_900' }],
      });
    const withBank = () => {
      const made = makeService();
      const bank = { ...KOTAK };
      (made.svc as any).bankProfileRepository.findOne = jest.fn(async () => bank);
      (made.svc as any).bankProfileRepository.save = jest.fn(async (b: any) => b);
      (made.svc as any).userMerchantTagRepository = { find: jest.fn(async () => []) };
      return { ...made, bank };
    };

    it('counts a payment whose notification did not name the account', async () => {
      const { svc, bank } = withBank();
      await svc.ingestDirectNotification(USER, phonepe());
      await catchup(svc);
      await catchup(svc);
      expect(bank.currentBalance).toBe(880);
    });

    it('leaves one already counted alone', async () => {
      const { svc, bank, balanceCalls } = withBank();
      await svc.ingestDirectNotification(USER, kotakApp({ amount: 120 }));
      await catchup(svc);
      expect(balanceCalls).toEqual([{ delta: -120 }]);
      expect(bank.currentBalance).toBe(1000);
    });
  });
});

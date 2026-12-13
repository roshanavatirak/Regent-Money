import {
  openLog,
  openNotification,
  payloadIndex,
  sealLog,
  sealNotification,
} from './notification-cipher';
import type { Notification } from './entities/notification.entity';
import type { NotificationLog } from './entities/notification-log.entity';

/** Reversible stand-in for the user-key cipher; checks the context it is given. */
const cipher: any = {
  encryptText: jest.fn(
    async (u: string, t: string, c: string, id: string, text: string) =>
      Buffer.from(
        JSON.stringify({
          u,
          t,
          c,
          id,
          v: Buffer.from(text).toString('base64'),
        }),
      ),
  ),
  decryptText: jest.fn(
    async (u: string, t: string, c: string, id: string, env: Buffer) => {
      const e = JSON.parse(env.toString());
      if (e.u !== u || e.t !== t || e.c !== c || e.id !== id)
        throw new Error('context mismatch');
      return Buffer.from(e.v, 'base64').toString();
    },
  ),
};

const review = (): Notification =>
  ({
    id: 'notif_1',
    userId: 'u1',
    title: 'Potential Duplicate: ₹400',
    body: 'another ₹400 at Swiggy around 2:05 PM',
    type: 'review',
    payload: {
      action: 'duplicate_transaction_review',
      transactionData: {
        amount: 400,
        merchant: 'Swiggy',
        smsId: 'sms_abc',
        contentId: 'c_1',
        cardSuffix: '5678',
      },
    },
  }) as Notification;

describe('notification encryption at rest', () => {
  it('stores no title, text, amount, merchant or card digits readable', async () => {
    const sealed = await sealNotification(cipher, review());
    expect(sealed.title).toBe('');
    expect(sealed.body).toBe('');
    const plain = JSON.stringify({
      title: sealed.title,
      body: sealed.body,
      payload: sealed.payload,
    });
    for (const leak of ['400', 'Swiggy', '5678', '2:05'])
      expect(plain).not.toContain(leak);
    expect(sealed.encTitle).toBeInstanceOf(Buffer);
    expect(sealed.encPayload).toBeInstanceOf(Buffer);
  });

  it('keeps only what duplicate checks search on readable', () => {
    expect(payloadIndex(review().payload)).toEqual({
      action: 'duplicate_transaction_review',
      transactionData: { smsId: 'sms_abc', contentId: 'c_1' },
    });
    expect(
      payloadIndex({
        action: 'choose_account',
        source: 'email',
        rows: [{ id: 'tx1' }],
      }),
    ).toEqual({
      action: 'choose_account',
      source: 'email',
    });
    expect(payloadIndex(null)).toBeNull();
  });

  it('the user gets back exactly what was sent', async () => {
    const opened = await openNotification(
      cipher,
      await sealNotification(cipher, review()),
    );
    expect(opened.title).toBe('Potential Duplicate: ₹400');
    expect(opened.body).toBe('another ₹400 at Swiggy around 2:05 PM');
    expect(opened.payload.transactionData.merchant).toBe('Swiggy');
    expect((opened as any).encTitle).toBeUndefined();
  });

  it('an answer saved after sending shows on top of the encrypted payload', async () => {
    const sealed = await sealNotification(cipher, review());
    sealed.payload = { ...sealed.payload, resolved: true, decision: 'ignore' };
    const opened = await openNotification(cipher, sealed);
    expect(opened.payload.resolved).toBe(true);
    expect(opened.payload.decision).toBe('ignore');
    expect(opened.payload.transactionData.amount).toBe(400);
  });

  it('a notification moved to another row or user cannot be read', async () => {
    const sealed = await sealNotification(cipher, review());
    const moved = await openNotification(cipher, {
      ...sealed,
      id: 'notif_2',
    } as Notification);
    expect(moved.title).toBe('Notification');
    expect(moved.body).toBe('');
  });

  it('if encryption fails, the text is dropped, never stored readable', async () => {
    const broken: any = {
      encryptText: jest.fn().mockRejectedValue(new Error('kms down')),
    };
    const sealed = await sealNotification(broken, review());
    expect(sealed.title).toBe('');
    expect(sealed.body).toBe('');
    expect(sealed.encTitle).toBeNull();
    expect(JSON.stringify(sealed.payload)).not.toContain('Swiggy');
  });

  it('rows stored before encryption are still shown', async () => {
    const old = review();
    const opened = await openNotification(cipher, old);
    expect(opened.title).toBe('Potential Duplicate: ₹400');
  });

  it('smart-alert logs keep no readable numbers', async () => {
    const log = {
      id: 'notif_9',
      userId: 'u1',
      signalType: 'pace',
      title: 'Budget update',
      body: '₹8,400 consumed, ₹350 per day left',
      numbersUsed: { amount: 8400, per_day: 350 },
    } as unknown as NotificationLog;
    const sealed = await sealLog(cipher, log);
    expect(
      JSON.stringify({
        t: sealed.title,
        b: sealed.body,
        n: sealed.numbersUsed,
      }),
    ).not.toMatch(/8,?400|350/);
    const opened = await openLog(cipher, sealed);
    expect(opened.body).toBe('₹8,400 consumed, ₹350 per day left');
    expect(opened.numbersUsed).toEqual({ amount: 8400, per_day: 350 });
  });
});

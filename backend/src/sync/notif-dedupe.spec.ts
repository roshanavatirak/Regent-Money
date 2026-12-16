import {
  classifyNotification,
  classifySms,
  isNotificationOnly,
  LedgerRow,
  NotificationCandidate,
  SmsCandidate,
} from './sms-dedupe.util';

const T0 = new Date(2026, 10, 30, 14, 30, 0).getTime();
const MIN = 60_000;

const row = (over: Partial<LedgerRow>): LedgerRow => ({
  id: 'row_' + Math.random().toString(36).slice(2, 8),
  amount: 120,
  timestamp: T0,
  smsId: null,
  contentId: null,
  party: 'SHARMATEA',
  bankProfileId: 'bank_1',
  isDeleted: false,
  notifId: null,
  ...over,
});

const notif = (
  over: Partial<NotificationCandidate>,
): NotificationCandidate => ({
  amount: 120,
  timestamp: T0,
  notifId: 'notif_111',
  bankProfileId: null,
  ...over,
});

const sms = (over: Partial<SmsCandidate>): SmsCandidate => ({
  amount: 120,
  timestamp: T0,
  merchant: 'SHARMATEA',
  bankProfileId: 'bank_1',
  smsId: 'sms_900',
  contentId: 'sms_900',
  ...over,
});

/** Row created from a notification (no SMS yet). */
const notifRow = (over: Partial<LedgerRow> = {}) =>
  row({
    notifId: 'notif_111',
    smsId: 'notif_111',
    party: 'Sharma Tea Stall',
    bankProfileId: null,
    ...over,
  });

describe('classifyNotification', () => {
  it('a retried notification is a no-op', () => {
    const r = notifRow();
    expect(classifyNotification([r], notif({})).kind).toBe('same');
  });

  it('attaches to the SMS row with the same UPI reference', () => {
    const r = row({ smsId: 'ref_432112345678', contentId: 'sms_5' });
    const m = classifyNotification(
      [r],
      notif({ referenceId: '432112345678', timestamp: T0 + 30 * MIN }),
    );
    expect(m).toEqual({ kind: 'attach', row: r });
  });

  it('a second app announcing the same reference is a no-op', () => {
    const r = row({ smsId: 'ref_432112345678', notifId: 'notif_from_gpay' });
    expect(
      classifyNotification(
        [r],
        notif({ notifId: 'notif_from_bank', referenceId: '432112345678' }),
      ).kind,
    ).toBe('same');
  });

  it('attaches to an SMS row with the same amount minutes apart, whatever the names say', () => {
    const r = row({
      timestamp: T0 + 2 * MIN,
      smsId: 'sms_900',
      contentId: 'sms_900',
    });
    expect(classifyNotification([r], notif({})).kind).toBe('attach');
  });

  it('picks the closest row in time', () => {
    const far = row({
      timestamp: T0 + 8 * MIN,
      smsId: 'sms_1',
      contentId: 'sms_1',
    });
    const near = row({
      timestamp: T0 + 1 * MIN,
      smsId: 'sms_2',
      contentId: 'sms_2',
    });
    expect(classifyNotification([far, near], notif({}))).toEqual({
      kind: 'attach',
      row: near,
    });
  });

  it('two ₹120 payments: the second notification does not reuse the row the first one took', () => {
    const smsRow = row({
      timestamp: T0 + MIN,
      smsId: 'sms_1',
      contentId: 'sms_1',
      notifId: 'notif_first',
    });
    expect(
      classifyNotification(
        [smsRow],
        notif({ notifId: 'notif_second', timestamp: T0 + 3 * MIN }),
      ).kind,
    ).toBe('new');
  });

  describe('two apps', () => {
    const fromPaytm = (over: Partial<LedgerRow> = {}) =>
      notifRow({ amount: 2000, party: 'Kartik Gopal Avatirak', notifSeen: 'net.one97.paytm=notif_111', ...over });
    const fromKotak = (over: Partial<NotificationCandidate> = {}) =>
      notif({ amount: 2000, notifId: 'notif_222', app: 'com.kotak811', merchant: 'KARTIK GOPAL AVATIRAK', bankProfileId: 'bank_1', timestamp: T0 + 20_000, ...over });
    const kind = (r: LedgerRow, n: NotificationCandidate) => classifyNotification([r], n).kind;

    it('announcing one payment without a shared reference join', () => {
      expect(kind(fromPaytm(), fromKotak())).toBe('join');
      expect(kind(fromPaytm({ smsId: 'ref_432112345678' }), fromKotak())).toBe('join');
      expect(kind(fromPaytm(), fromKotak({ merchant: 'Credits' }))).toBe('join');
    });

    it('stay two payments when anything says so', () => {
      expect(kind(fromPaytm(), fromKotak({ app: 'net.one97.paytm' }))).toBe('new');
      expect(kind(fromPaytm(), fromKotak({ merchant: 'Neha Sharma' }))).toBe('new');
      expect(kind(fromPaytm(), fromKotak({ timestamp: T0 + 3 * MIN }))).toBe('new');
      expect(kind(fromPaytm({ bankProfileId: 'bank_2' }), fromKotak())).toBe('new');
      expect(kind(fromPaytm({ smsId: 'ref_999999999999' }), fromKotak({ referenceId: '432112345678' }))).toBe('new');
      expect(kind(fromPaytm({ notifSeen: null }), fromKotak())).toBe('new');
    });

    it('a retry of the second app is recognised', () => {
      const joined = fromPaytm({ notifSeen: 'net.one97.paytm=notif_111 com.kotak811=notif_222' });
      expect(kind(joined, fromKotak())).toBe('same');
    });
  });

  it('a different amount, a far-off time, or another account is new', () => {
    expect(classifyNotification([row({ amount: 121 })], notif({})).kind).toBe(
      'new',
    );
    expect(
      classifyNotification([row({ timestamp: T0 + 11 * MIN })], notif({})).kind,
    ).toBe('new');
    expect(
      classifyNotification(
        [row({ bankProfileId: 'bank_1' })],
        notif({ bankProfileId: 'bank_2' }),
      ).kind,
    ).toBe('new');
  });

  it('a different UPI reference on the row is a different payment', () => {
    const r = row({ smsId: 'ref_999999999999' });
    expect(
      classifyNotification([r], notif({ referenceId: '432112345678' })).kind,
    ).toBe('new');
  });

  it('a deleted payment is matched, so it is never brought back', () => {
    const r = row({ isDeleted: true, smsId: 'sms_1', contentId: 'sms_1' });
    expect(classifyNotification([r], notif({})).kind).toBe('attach');
  });
});

describe('classifySms with notification rows', () => {
  it('SMS after the notification completes the row instead of adding a second one', () => {
    const r = notifRow();
    expect(classifySms([r], sms({ timestamp: T0 + 40_000 }))).toEqual({
      kind: 'merge',
      row: r,
    });
  });

  it('SMS with the reference the notification already stored completes it', () => {
    const r = notifRow({ smsId: 'ref_432112345678' });
    expect(
      classifySms(
        [r],
        sms({ referenceId: '432112345678', smsId: 'ref_432112345678' }),
      ).kind,
    ).toBe('merge');
  });

  it('re-scanning that SMS later is a plain no-op', () => {
    const merged = notifRow({
      smsId: 'sms_900',
      contentId: 'sms_900',
      bankProfileId: 'bank_1',
    });
    expect(isNotificationOnly(merged)).toBe(false);
    expect(classifySms([merged], sms({})).kind).toBe('same');
  });

  it('merge wins over the 2-minute duplicate review', () => {
    const r = notifRow({ party: 'SHARMATEA' });
    expect(classifySms([r], sms({ timestamp: T0 + MIN })).kind).toBe('merge');
  });

  it('two SMS for two ₹120 payments: only one can complete a given notification row', () => {
    const r = notifRow();
    const claimed = new Set<string>([r.id]);
    expect(
      classifySms([r], sms({ smsId: 'sms_901', contentId: 'sms_901' }), claimed)
        .kind,
    ).not.toBe('merge');
  });

  it('an SMS for a deleted notification payment is recognised but restores nothing', () => {
    const r = notifRow({ isDeleted: true });
    expect(classifySms([r], sms({})).kind).toBe('same');
  });

  it('beyond 10 minutes the SMS is its own payment', () => {
    const r = notifRow();
    expect(classifySms([r], sms({ timestamp: T0 + 11 * MIN })).kind).toBe(
      'new',
    );
  });

  it('rows without a notification still follow the old rules', () => {
    const r = row({ smsId: 'sms_900', contentId: 'sms_900' });
    expect(classifySms([r], sms({})).kind).toBe('same');
  });
});

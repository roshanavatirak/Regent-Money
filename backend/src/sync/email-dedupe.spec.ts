import {
  classifyEmail,
  classifyNotification,
  classifySms,
  EmailCandidate,
  isEmailOnly,
  isNotificationOnly,
  LedgerRow,
  SmsCandidate,
} from './sms-dedupe.util';

const T0 = new Date(2026, 11, 11, 14, 5, 0).getTime();
const MIN = 60_000;
const HOUR = 60 * MIN;

const row = (over: Partial<LedgerRow>): LedgerRow => ({
  id: 'row_' + Math.random().toString(36).slice(2, 8),
  amount: 400,
  timestamp: T0,
  smsId: null,
  contentId: null,
  party: 'SWIGGY',
  bankProfileId: 'kotak_1',
  isDeleted: false,
  notifId: null,
  emailId: null,
  ...over,
});

const email = (over: Partial<EmailCandidate> = {}): EmailCandidate => ({
  amount: 400,
  timestamp: T0,
  emailId: 'mail_00000000000000aa',
  bankProfileId: 'kotak_1',
  timeApprox: false,
  ...over,
});

const sms = (over: Partial<SmsCandidate> = {}): SmsCandidate => ({
  amount: 400,
  timestamp: T0,
  merchant: 'SWIGGY',
  bankProfileId: 'kotak_1',
  smsId: 'sms_900',
  contentId: 'sms_900',
  ...over,
});

/** Saved from the bank SMS. */
const smsRow = (over: Partial<LedgerRow> = {}) => row({ smsId: 'sms_900', contentId: 'sms_900', ...over });
/** Saved from a payment-app notification only (balance not moved yet). */
const notifRow = (over: Partial<LedgerRow> = {}) =>
  row({ notifId: 'notif_111', smsId: 'notif_111', party: 'Swiggy', bankProfileId: null, ...over });
/** Saved from a bank email only. */
const emailRow = (over: Partial<LedgerRow> = {}) =>
  row({ emailId: 'mail_00000000000000aa', smsId: 'mail_00000000000000aa', party: 'Swiggy', ...over });

describe('classifyEmail: email after SMS / notification / manual', () => {
  it('the same email again is a no-op', () => {
    expect(classifyEmail([emailRow()], email()).kind).toBe('same');
  });

  it('attaches to the SMS row with the same reference, whatever the time', () => {
    const r = smsRow({ smsId: 'ref_634512345678', timestamp: T0 - 5 * HOUR });
    const m = classifyEmail([r], email({ referenceId: '634512345678', timeApprox: true, timestamp: T0 }));
    expect(m).toEqual({ kind: 'attach', row: r });
  });

  it('attaches to the one SMS row with the same amount and account nearby', () => {
    const r = smsRow({ timestamp: T0 - 2 * MIN });
    expect(classifyEmail([r], email())).toEqual({ kind: 'attach', row: r });
  });

  it('merges into a notification-only row (the email moves the balance)', () => {
    const r = notifRow({ timestamp: T0 - MIN });
    expect(classifyEmail([r], email({ bankProfileId: 'kotak_1' }))).toEqual({ kind: 'merge', row: r });
  });

  it('attaches to a row the user typed by hand', () => {
    const r = row({ id: 'tx_manual_1', timestamp: T0 - 20 * MIN });
    expect(classifyEmail([r], email()).kind).toBe('attach');
  });

  it('asks when two rows could be this payment', () => {
    const a = smsRow({ timestamp: T0 - 3 * MIN });
    const b = smsRow({ smsId: 'sms_901', contentId: 'sms_901', timestamp: T0 - 1 * MIN });
    const m = classifyEmail([a, b], email());
    expect(m).toEqual({ kind: 'duplicate', row: b });
  });

  it('is new when the amount differs', () => {
    expect(classifyEmail([smsRow({ amount: 401 })], email()).kind).toBe('new');
  });

  it('is new for another account', () => {
    expect(classifyEmail([smsRow({ bankProfileId: 'hdfc_1' })], email()).kind).toBe('new');
  });

  it('is new when both carry different references', () => {
    const r = smsRow({ smsId: 'ref_111111111111' });
    expect(classifyEmail([r], email({ referenceId: '222222222222' })).kind).toBe('new');
  });

  it('an exact email time only matches within 30 minutes', () => {
    expect(classifyEmail([smsRow({ timestamp: T0 - 45 * MIN })], email()).kind).toBe('new');
  });

  it('an approximate email time matches within 6 hours', () => {
    const r = smsRow({ timestamp: T0 - 5 * HOUR });
    expect(classifyEmail([r], email({ timeApprox: true })).kind).toBe('attach');
    expect(classifyEmail([smsRow({ timestamp: T0 - 7 * HOUR })], email({ timeApprox: true })).kind).toBe('new');
  });

  it('never brings back a payment the user deleted', () => {
    expect(classifyEmail([smsRow({ isDeleted: true })], email()).kind).toBe('same');
    const byRef = smsRow({ smsId: 'ref_634512345678', isDeleted: true });
    expect(classifyEmail([byRef], email({ referenceId: '634512345678' })).kind).toBe('same');
  });

  it('a second email for a row that already has one is a no-op', () => {
    const r = smsRow({ smsId: 'ref_634512345678', emailId: 'mail_00000000000000bb' });
    expect(classifyEmail([r], email({ referenceId: '634512345678' })).kind).toBe('same');
  });

  it('a confirmed duplicate review (row saved with the email id as sms id) is recognised', () => {
    const r = row({ smsId: 'mail_00000000000000aa' });
    expect(classifyEmail([r], email()).kind).toBe('same');
  });

  it('two emails in one batch never claim the same row', () => {
    const r = smsRow();
    expect(classifyEmail([r], email(), new Set([r.id])).kind).toBe('new');
  });
});

describe('classifySms: SMS after the email', () => {
  it('fills in the email row with the same reference (no second balance move)', () => {
    const r = emailRow({ smsId: 'ref_634512345678', timestamp: T0 - 3 * HOUR });
    const m = classifySms([r], sms({ referenceId: '634512345678', smsId: 'ref_634512345678' }));
    expect(m).toEqual({ kind: 'email', row: r });
  });

  it('fills in the email row with the same amount and account within 6 hours', () => {
    const r = emailRow({ timestamp: T0 + 4 * HOUR });
    expect(classifySms([r], sms())).toEqual({ kind: 'email', row: r });
  });

  it('merchant names may differ between email and SMS', () => {
    const r = emailRow({ party: 'Swiggy Instamart' });
    expect(classifySms([r], sms({ merchant: 'UPI-SWIGGY LI' })).kind).toBe('email');
  });

  it('a re-read of that SMS afterwards is a no-op', () => {
    // After the fill-in the row carries the SMS identity and exact time
    const r = emailRow({ smsId: 'sms_900', contentId: 'sms_900' });
    expect(isEmailOnly(r)).toBe(false);
    expect(classifySms([r], sms()).kind).toBe('same');
  });

  it('a deleted email row is not brought back by the SMS', () => {
    expect(classifySms([emailRow({ isDeleted: true })], sms()).kind).toBe('same');
  });

  it('another account or amount is a new payment', () => {
    expect(classifySms([emailRow({ bankProfileId: 'hdfc_1' })], sms()).kind).toBe('new');
    expect(classifySms([emailRow({ amount: 500 })], sms()).kind).toBe('new');
  });

  it('a notification row completed by an email is not merged again by the SMS', () => {
    const r = notifRow({ emailId: 'mail_00000000000000aa', bankProfileId: 'kotak_1' });
    expect(isNotificationOnly(r)).toBe(false);
    expect(classifySms([r], sms()).kind).toBe('email');
  });
});

describe('classifyNotification: notification after the email', () => {
  it('attaches to the email row within 6 hours', () => {
    const r = emailRow({ timestamp: T0 - 3 * HOUR });
    const m = classifyNotification([r], { amount: 400, timestamp: T0, notifId: 'notif_111', bankProfileId: null });
    expect(m).toEqual({ kind: 'attach', row: r });
  });

  it('keeps the 10-minute window for SMS rows', () => {
    const r = smsRow({ timestamp: T0 - 3 * HOUR });
    const m = classifyNotification([r], { amount: 400, timestamp: T0, notifId: 'notif_111', bankProfileId: null });
    expect(m.kind).toBe('new');
  });
});

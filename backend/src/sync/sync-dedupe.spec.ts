jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));
jest.mock('pdf.js-extract', () => ({ PDFExtract: class { extract = jest.fn(); } }));
jest.mock('../notifications/notifications.service', () => ({ NotificationsService: class {} }));

import { findDuplicateTransactionIds } from './sync.service';

const T = 1_800_000_000_000;

describe('Duplicate check on the full sync', () => {
  it('two different payments that are still encrypted (amount unknown) are never duplicates', () => {
    const rows = [
      { id: 'a', bankProfileId: 'b1', amount: null, merchant: null, timestamp: T },
      { id: 'b', bankProfileId: 'b1', amount: null, merchant: null, timestamp: T + 500 },
    ];
    expect(findDuplicateTransactionIds(rows)).toEqual([]);
  });

  it('decrypted rows with different amounts in the same 2 seconds are kept', () => {
    const rows = [
      { id: 'a', bankProfileId: 'b1', amount: 3000, merchant: 'Landlord', timestamp: T },
      { id: 'b', bankProfileId: 'b1', amount: 2500, merchant: 'Landlord', timestamp: T + 500 },
    ];
    expect(findDuplicateTransactionIds(rows)).toEqual([]);
  });

  it('a true copy (same account, amount, merchant, 2-second window) is found, the first kept', () => {
    const rows = [
      { id: 'a', bankProfileId: 'b1', amount: 40, merchant: 'Chai Kash', timestamp: T },
      { id: 'b', bankProfileId: 'b1', amount: '40.00', merchant: 'CHAI KASH', timestamp: T + 900 },
    ];
    expect(findDuplicateTransactionIds(rows)).toEqual(['b']);
  });

  it('same bank reference twice is a duplicate; a user-confirmed repeat never is', () => {
    const rows = [
      { id: 'a', smsId: 'ref_123', bankProfileId: 'b1', timestamp: T },
      { id: 'b', smsId: 'ref_123', bankProfileId: 'b1', timestamp: T },
      { id: 'c', smsId: 'user_confirmed_1', bankProfileId: 'b1', amount: 40, timestamp: T },
      { id: 'd', smsId: 'user_confirmed_1', bankProfileId: 'b1', amount: 40, timestamp: T },
    ];
    expect(findDuplicateTransactionIds(rows)).toEqual(['b']);
  });
});

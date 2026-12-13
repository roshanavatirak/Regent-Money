import { updateLedgerRowIn } from './ledger-row';

/** A row with no encrypted copy, so the test needs no cipher: only the SQL is checked. */
function fakeDb() {
  const calls: { sql: string; params: any[] }[] = [];
  return {
    calls,
    query: jest.fn(async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT')) return [{ id: 'tx_1', row_version: '4', enc_amount: null, enc_text: null, enc_note: null, amount: 120 }];
      return [[{ '?column?': 1 }], 1];
    }),
  };
}

describe('updateLedgerRowIn', () => {
  it('writes the email id and counterparty and raises row_version by one', async () => {
    const db = fakeDb();
    const enc = Buffer.from('enc');
    const ok = await updateLedgerRowIn(db, {} as any, 'user_1', 'transactions', 'tx_1', { emailId: 'mail_00000000000000aa', encCounterparty: enc, bankProfileId: 'bank_1' }, () => {
      throw new Error('unreadable');
    });
    expect(ok).toBe(true);
    const update = db.calls.find((c) => c.sql.startsWith('UPDATE'))!;
    expect(update.sql).toContain('email_id = $');
    expect(update.sql).toContain('enc_counterparty = $');
    expect(update.sql).toContain('bank_profile_id = $');
    expect(update.sql).toContain('AND row_version = $5');
    expect(update.params[2]).toBe('5'); // new version
    expect(update.params[4]).toBe('4'); // expected current version
    expect(update.params).toContain('mail_00000000000000aa');
    expect(update.params).toContain(enc);
  });
});

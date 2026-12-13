jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));

import { PfService, type PfAccountView } from './pf.service';
import type { PassbookRead, PassbookYear } from './pf-passbook.parser';
import type { SalarySlipRead } from './pf-salary-slip.parser';

/** In-memory stand-in for the three tables PfService touches. */
function fakeDb() {
  const profiles = new Map<string, { user_id: string; current_balance: number; is_deleted: boolean }>();
  const details = new Map<string, any>();
  const entries = new Map<string, any>();
  const queries: { sql: string; params: any[] }[] = [];

  const query = jest.fn(async (sql: string, params: any[] = []) => {
    queries.push({ sql, params });
    const s = sql.replace(/\s+/g, ' ').trim();
    if (s.startsWith('SELECT id FROM core.bank_profiles')) {
      const p = profiles.get(params[0]);
      return p && p.user_id === params[1] && !p.is_deleted ? [{ id: params[0] }] : [];
    }
    if (s.startsWith('UPDATE core.bank_profiles SET current_balance')) {
      const p = profiles.get(params[0]);
      if (p && p.user_id === params[1]) p.current_balance = params[2];
      return [];
    }
    if (s.startsWith('DELETE FROM wealth.pf_entries WHERE user_id = $1')) {
      for (const [k, e] of entries) if (e.user_id === params[0]) entries.delete(k);
      return [];
    }
    if (s.startsWith('DELETE FROM wealth.pf_details')) {
      for (const [k, d] of details) if (d.user_id === params[0]) details.delete(k);
      return [];
    }
    if (s.startsWith('INSERT INTO wealth.pf_details')) {
      details.set(params[0], { bank_profile_id: params[0], user_id: params[1], uan_last4: params[2], enc_settings: params[3], created_at: params[4] });
      return [];
    }
    if (s.startsWith('UPDATE wealth.pf_details')) {
      const d = details.get(params[0]);
      if (d) Object.assign(d, { enc_settings: params[2], uan_last4: s.includes('uan_last4') ? params[3] ?? d.uan_last4 : d.uan_last4 });
      return [];
    }
    if (s.startsWith('SELECT uan_last4, enc_settings, created_at FROM wealth.pf_details') || s.startsWith('SELECT enc_settings FROM wealth.pf_details')) {
      const d = details.get(params[0]);
      return d && d.user_id === params[1] ? [d] : [];
    }
    if (s.startsWith('INSERT INTO wealth.pf_entries')) {
      const [id, user_id, bank_profile_id, kind, due_month, posted_at, enc_data] = params;
      const prev = entries.get(id);
      if (prev && prev.user_id !== user_id) return [];
      entries.set(id, { id, user_id, bank_profile_id, kind, due_month, posted_at, source: params[8] ?? 'manual', enc_data });
      return [];
    }
    if (s.startsWith('SELECT id, kind, due_month, posted_at, source, enc_data FROM wealth.pf_entries')) {
      return [...entries.values()].filter((e) => e.user_id === params[0] && e.bank_profile_id === params[1]).sort((a, b) => b.posted_at - a.posted_at);
    }
    if (s.startsWith('SELECT id, due_month, source, posted_at FROM wealth.pf_entries')) {
      return [...entries.values()].filter((e) => e.user_id === params[0] && e.kind === 'contribution');
    }
    if (s.startsWith("SELECT id FROM wealth.pf_entries WHERE user_id = $1 AND bank_profile_id = $2 AND kind = 'opening'")) {
      return [...entries.values()].filter((e) => e.user_id === params[0] && e.kind === 'opening').slice(0, 1);
    }
    if (s.startsWith("SELECT id FROM wealth.pf_entries WHERE user_id = $1 AND bank_profile_id = $2 AND kind = 'contribution' AND due_month = $3 AND id <> $4")) {
      return [...entries.values()].filter((e) => e.user_id === params[0] && e.kind === 'contribution' && e.due_month === params[2] && e.id !== params[3]).slice(0, 1);
    }
    if (s.startsWith("SELECT id FROM wealth.pf_entries WHERE user_id = $1 AND bank_profile_id = $2 AND kind = 'contribution'")) {
      return [...entries.values()].filter((e) => e.user_id === params[0] && e.kind === 'contribution' && e.due_month === params[2]).slice(0, 1);
    }
    if (s.startsWith('SELECT id FROM wealth.pf_entries WHERE id = $1 AND user_id = $2')) {
      const e = entries.get(params[0]);
      return e && e.user_id === params[1] ? [{ id: e.id }] : [];
    }
    if (s.startsWith('DELETE FROM wealth.pf_entries WHERE id = $1')) {
      const e = entries.get(params[0]);
      if (!e || e.user_id !== params[1]) return [[], 0];
      entries.delete(params[0]);
      return [[{ id: params[0] }], 1];
    }
    throw new Error(`unexpected query: ${s}`);
  });
  return { query, profiles, details, entries, queries };
}

/** "Encrypts" by wrapping the text with its context, so a mixed-up row id or table fails to read. */
const fakeCipher = {
  encryptText: jest.fn(async (u: string, t: string, c: string, id: string, text: string) => Buffer.from(JSON.stringify({ u, t, c, id, text }))),
  decryptText: jest.fn(async (u: string, t: string, c: string, id: string, env: Buffer) => {
    const w = JSON.parse(env.toString());
    if (w.u !== u || w.t !== t || w.c !== c || w.id !== id) throw new Error('tampered');
    return w.text;
  }),
};

function setup() {
  const db = fakeDb();
  const sync = {
    createBankProfile: jest.fn(async (userId: string, data: any) => {
      db.profiles.set(data.id, { user_id: userId, current_balance: data.currentBalance, is_deleted: false });
      return data;
    }),
    deleteBankProfile: jest.fn(async (_u: string, id: string) => {
      const p = db.profiles.get(id);
      if (p) p.is_deleted = true;
    }),
    invalidateUserSyncCache: jest.fn(async () => undefined),
  };
  const service = new PfService({ query: db.query } as any, fakeCipher as any, sync as any);
  return { db, sync, service };
}

describe('PfService', () => {
  it('creates the PF account as a non-SMS account with an empty suffix and the savings as its balance', async () => {
    const { db, sync, service } = setup();
    const view = await service.saveAccount('u1', { uanLast4: '5458', employer: 'Gyanvix', age: 23, openingYou: 4168, openingCompany: 1274, openingPension: 2894 });

    expect(sync.createBankProfile).toHaveBeenCalledWith('u1', expect.objectContaining({ id: 'pf_u1', accountType: 'PF', accountNumberSuffix: '', smsConsent: false }));
    expect(db.profiles.get('pf_u1')!.current_balance).toBe(5442);
    expect(view.account).toMatchObject({ uanLast4: '5458', employer: 'Gyanvix', age: 23 });
    expect(view.account!.totals).toMatchObject({ savings: 5442, pension: 2894 });
    expect(sync.invalidateUserSyncCache).toHaveBeenCalledWith('u1');
  });

  it('never stores the employer or amounts in plain text', async () => {
    const { db, service } = setup();
    await service.saveAccount('u1', { employer: 'Gyanvix', openingYou: 4168 });
    const stored = JSON.stringify([...db.details.values(), ...db.entries.values()].map((r) => ({ ...r, enc_settings: undefined, enc_data: undefined })));
    expect(stored).not.toContain('Gyanvix');
    expect(stored).not.toContain('4168');
  });

  it('replaces a month saved twice and keeps the balance right', async () => {
    const { db, service } = setup();
    await service.saveAccount('u1', {});
    await service.saveEntry('u1', { kind: 'contribution', dueMonth: '202612', you: 2500, company: 700, pension: 1700 });
    const view = await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-12', you: 2568, company: 785, pension: 1783 });

    expect(view.account!.entries.filter((e) => e.kind === 'contribution')).toHaveLength(1);
    expect(view.account!.totals).toMatchObject({ savings: 3353, pension: 1783 });
    expect(db.profiles.get('pf_u1')!.current_balance).toBe(3353);
  });

  it('refuses a contribution without a month, an empty entry, or an entry before the account exists', async () => {
    const { service } = setup();
    await expect(service.saveEntry('u1', { kind: 'interest', amount: 100 })).rejects.toThrow('Add your EPFO account first.');
    await service.saveAccount('u1', {});
    await expect(service.saveEntry('u1', { kind: 'contribution', you: 100 })).rejects.toThrow('Pick the month.');
    await expect(service.saveEntry('u1', { kind: 'withdrawal', amount: 0 })).rejects.toThrow('Enter an amount.');
  });

  it('will not move an entry onto a month that already has one', async () => {
    const { service } = setup();
    await service.saveAccount('u1', {});
    const a = await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-11', you: 1600 });
    await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-12', you: 2568 });
    const nov = a.account!.entries[0].id;
    await expect(service.saveEntry('u1', { id: nov, kind: 'contribution', dueMonth: '2026-12', you: 1 })).rejects.toThrow('That month is already added.');
  });

  it("can't read, change or delete another person's entries", async () => {
    const { service } = setup();
    await service.saveAccount('u1', {});
    const mine = await service.saveEntry('u1', { kind: 'interest', amount: 125 });
    await service.saveAccount('u2', {});
    const id = mine.account!.entries[0].id;
    await expect(service.saveEntry('u2', { id, kind: 'interest', amount: 1 })).rejects.toThrow('Entry not found.');
    await expect(service.deleteEntry('u2', id)).rejects.toThrow('Entry not found.');
    expect((await service.get('u2')).account!.entries).toHaveLength(0);
  });

  it('deleting an entry updates the balance; removing the account erases everything', async () => {
    const { db, sync, service } = setup();
    await service.saveAccount('u1', { openingYou: 1000 });
    const v = await service.saveEntry('u1', { kind: 'withdrawal', amount: 400 });
    expect(db.profiles.get('pf_u1')!.current_balance).toBe(600);
    const w = v.account!.entries.find((e) => e.kind === 'withdrawal')!;
    await service.deleteEntry('u1', w.id);
    expect(db.profiles.get('pf_u1')!.current_balance).toBe(1000);

    await service.deleteAccount('u1');
    expect(db.entries.size).toBe(0);
    expect(db.details.size).toBe(0);
    expect(sync.deleteBankProfile).toHaveBeenCalledWith('u1', 'pf_u1');
    expect((await service.get('u1')).account).toBeNull();
  });

  it('a PF account added again after removal starts empty', async () => {
    const { service } = setup();
    await service.saveAccount('u1', { openingYou: 1000 });
    await service.deleteAccount('u1');
    const view = await service.saveAccount('u1', {});
    expect(view.account!.entries).toHaveLength(0);
    expect(view.account!.totals.savings).toBe(0);
  });

  describe('months from EPFO SMS', () => {
    it('adds a month, split like the month before, and moves the balance', async () => {
      const { db, service } = setup();
      await service.saveAccount('u1', {});
      await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-11', you: 1600, company: 489, pension: 1111 });
      const view = await service.ingestSms('u1', [{ smsId: 's1', postedAt: 1_800_000_000_000, dueMonth: '202612', contribution: 5136 }]);

      expect(view.added).toBe(1);
      const dec = view.account!.entries.find((e) => e.dueMonth === '2026-12')!;
      expect(dec.source).toBe('sms');
      expect(dec.you + dec.company + dec.pension).toBeCloseTo(5136, 2);
      expect(dec.you).toBeCloseTo((5136 * 1600) / 3200, 2);
      expect(db.profiles.get('pf_u1')!.current_balance).toBeCloseTo(view.account!.totals.savings, 2);
    });

    it('never replaces a month the user typed in', async () => {
      const { service } = setup();
      await service.saveAccount('u1', {});
      await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-12', you: 2568, company: 785, pension: 1783 });
      const view = await service.ingestSms('u1', [{ smsId: 's1', postedAt: Date.now(), dueMonth: '2026-12', contribution: 9999 }]);
      expect(view.added).toBe(0);
      expect(view.account!.totals.savings).toBe(3353);
    });

    it('a later SMS for the same month replaces the earlier one; an older one does not', async () => {
      const { service } = setup();
      await service.saveAccount('u1', {});
      await service.ingestSms('u1', [{ smsId: 'a', postedAt: 2000, dueMonth: '2026-12', contribution: 4000 }]);
      await service.ingestSms('u1', [{ smsId: 'b', postedAt: 1000, dueMonth: '2026-12', contribution: 1 }]);
      let view = await service.get('u1');
      expect(view.account!.entries).toHaveLength(1);
      expect(view.account!.totals.you).toBe(2000);
      view = await service.ingestSms('u1', [{ smsId: 'c', postedAt: 3000, dueMonth: '2026-12', contribution: 5136 }]);
      expect(view.account!.entries).toHaveLength(1);
      expect(view.account!.totals.you).toBe(2568);
    });

    it('with no earlier month, splits by the standard rule (pension capped by the ceiling)', async () => {
      const { service } = setup();
      await service.saveAccount('u1', {});
      const view = await service.ingestSms('u1', [{ smsId: 'a', postedAt: 1000, dueMonth: '2026-12', contribution: 5136 }]);
      expect(view.account!.totals).toMatchObject({ you: 2568, pension: 1783, savings: 3353 });
    });

    it('skips nonsense and needs an account', async () => {
      const { service } = setup();
      await expect(service.ingestSms('u1', [])).rejects.toThrow('Add your EPFO account first.');
      await service.saveAccount('u1', {});
      const view = await service.ingestSms('u1', [
        { smsId: 'a', postedAt: 1000, dueMonth: '2026-13', contribution: 100 },
        { smsId: 'b', postedAt: 1000, dueMonth: '2026-12', contribution: 0 },
      ]);
      expect(view.added).toBe(0);
    });

    it('months already in the balance typed at setup are not counted again', async () => {
      const { service } = setup();
      const now = Date.now();
      await service.saveAccount('u1', { openingYou: 4168, openingCompany: 1274, openingPension: 2894 });
      const view = await service.ingestSms('u1', [
        { smsId: 'old', postedAt: now - 5 * 86_400_000, dueMonth: '2026-11', contribution: 3200 },
        { smsId: 'new', postedAt: now + 60_000, dueMonth: '2027-01', contribution: 5136 },
      ]);
      expect(view.added).toBe(1);
      expect(view.account!.totals.savings).toBe(5442 + 3353);
    });

    it('keeps the newest EPFO balance and can match the savings to it', async () => {
      const { service } = setup();
      await service.saveAccount('u1', { uanLast4: '5458' });
      await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-12', you: 2568, company: 785, pension: 1783 });
      let view: PfAccountView = await service.ingestSms('u1', [], { amount: 5442, postedAt: 2000 });
      expect(view.account!.epfo).toEqual({ balance: 5442, at: 2000 });
      // An older one does not replace it; details still read back
      view = await service.ingestSms('u1', [], { amount: 1, postedAt: 1000 });
      expect(view.account!.epfo!.balance).toBe(5442);
      expect(view.account!.uanLast4).toBe('5458');

      view = await service.matchEpfo('u1');
      expect(view.account!.totals.savings).toBe(5442);
      // The gap went into a starting balance, split like the totals (2568 : 785)
      const opening = view.account!.entries.find((e) => e.kind === 'opening')!;
      expect(opening.you + opening.company).toBeCloseTo(2089, 2);
      expect(opening.you).toBeCloseTo((2089 * 2568) / 3353, 2);
      expect(view.account!.totals.pension).toBe(1783);
    });

    it('will not match when the months already add up to more than EPFO shows', async () => {
      const { service } = setup();
      await service.saveAccount('u1', {});
      await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-12', you: 2568, company: 785, pension: 1783 });
      await service.ingestSms('u1', [], { amount: 1000, postedAt: 2000 });
      await expect(service.matchEpfo('u1')).rejects.toThrow('Your months add up to more than EPFO shows');
    });
  });

  describe('passbook import', () => {
    const year = (extra: Partial<PassbookYear> = {}): PassbookYear => ({
      label: '2026-27',
      startYear: 2026,
      opening: { you: 0, company: 0, pension: 0 },
      months: [
        { dueMonth: '2026-11', postedAt: Date.UTC(2026, 10, 15), salary: 13333, you: 1600, company: 489, pension: 1111 },
        { dueMonth: '2026-12', postedAt: Date.UTC(2026, 11, 8), salary: 21403, you: 2568, company: 785, pension: 1783 },
      ],
      withdrawals: [],
      interest: { you: 0, company: 0 },
      closing: { you: 4168, company: 1274, pension: 2894 },
      ...extra,
    });
    const read = (y = year()): PassbookRead => ({ company: 'GYANVIX PRIVATE LIMITED', uanLast4: '5458', years: [y], unread: 0 });

    it('preview changes nothing and says which typed months it would replace', async () => {
      const { service } = setup();
      await service.saveAccount('u1', {});
      await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-12', you: 1, company: 1, pension: 1 });
      const r = await service.importPassbook('u1', read(), false);
      expect(r.preview).toEqual({ company: 'GYANVIX PRIVATE LIMITED', years: [{ label: '2026-27', months: ['2026-11', '2026-12'], savings: 5442, pension: 2894 }], replaces: 1, readBy: 'rules' });
      expect((await service.get('u1')).account!.totals.savings).toBe(2);
    });

    it('replaces the setup balance and typed months with the EPFO record, fills details, and is safe to repeat', async () => {
      const { service } = setup();
      // Setup copied the closing balance, which already holds Nov and Dec
      await service.saveAccount('u1', { openingYou: 4168, openingCompany: 1274, openingPension: 2894 });
      await service.saveEntry('u1', { kind: 'contribution', dueMonth: '2026-12', you: 2568, company: 785, pension: 1783 });
      let r = await service.importPassbook('u1', read(), true);
      expect(r.account!.totals).toMatchObject({ you: 4168, company: 1274, pension: 2894, savings: 5442 });
      expect(r.account!.entries.filter((e) => e.kind === 'contribution').every((e) => e.source === 'passbook')).toBe(true);
      expect(r.account!.entries.find((e) => e.kind === 'opening')).toBeUndefined();
      expect(r.account!.employer).toBe('GYANVIX PRIVATE LIMITED');
      expect(r.account!.uanLast4).toBe('5458');
      r = await service.importPassbook('u1', read(), true);
      expect(r.account!.totals.savings).toBe(5442);
      expect(r.account!.entries).toHaveLength(2);
    });

    it('adds interest and withdrawals once, and SMS never replaces a passbook month', async () => {
      const { service } = setup();
      await service.saveAccount('u1', {});
      const y = year({ interest: { you: 100, company: 30 }, withdrawals: [{ postedAt: Date.UTC(2026, 11, 20), amount: 1000 }], closing: { you: 4168 + 100 - 1000, company: 1274 + 30, pension: 2894 } });
      await service.importPassbook('u1', read(y), true);
      await service.importPassbook('u1', read(y), true);
      const v = await service.ingestSms('u1', [{ smsId: 's', postedAt: Date.now(), dueMonth: '2026-12', contribution: 99999 }]);
      expect(v.added).toBe(0);
      expect(v.account!.totals).toMatchObject({ interest: 130, withdrawn: 1000, savings: 5442 + 130 - 1000 });
    });

    it('refuses another UAN, unreadable rows and totals that do not add up', async () => {
      const { service } = setup();
      await service.saveAccount('u1', { uanLast4: '1111' });
      await expect(service.importPassbook('u1', read(), true)).rejects.toThrow('different UAN');
      await expect(service.importPassbook('u1', { ...read(), uanLast4: null, unread: 1 }, true)).rejects.toThrow("couldn't be read");
      await expect(service.importPassbook('u1', { ...read(year({ closing: { you: 1, company: 1, pension: 1 } })), uanLast4: null }, true)).rejects.toThrow("couldn't be read");
    });
  });

  describe('passbook AI fallback', () => {
    const ruled = (closingYou: number, unread = 1): PassbookRead => ({
      company: 'X', uanLast4: '5458', unread,
      years: [{ label: '2026-27', startYear: 2026, opening: { you: 0, company: 0, pension: 0 }, months: [], withdrawals: [], interest: { you: 0, company: 0 }, closing: { you: closingYou, company: 0, pension: 0 } }],
    });
    const answer = { years: [{ startYear: 2026, opening: { you: 0, company: 0, pension: 0 }, months: [{ dueMonth: '2026-12', date: '2026-12-08', salary: 0, you: 100, company: 0, pension: 0 }], withdrawals: [], interest: { you: 0, company: 0 }, closing: { you: 100, company: 0, pension: 0 } }] };

    const withAi = (reply: any) => {
      const db = setup().db;
      const ai = { parsePassbookText: jest.fn(async () => reply) };
      const sync = { assertScanQuota: jest.fn(async () => undefined), invalidateUserSyncCache: jest.fn(), createBankProfile: jest.fn(), deleteBankProfile: jest.fn() };
      const service = new PfService({ query: db.query } as any, fakeCipher as any, sync as any, ai as any);
      return { service, ai, sync };
    };

    it('the rules read it: no AI call', async () => {
      const { service, ai } = withAi(answer);
      const r = await service.readPassbook('u1', [], ruled(0, 0));
      expect(r.readBy).toBe('rules');
      expect(ai.parsePassbookText).not.toHaveBeenCalled();
    });

    it('rules fail: the AI reads it once per file, within the scan allowance', async () => {
      const { service, ai, sync } = withAi(answer);
      const r = await service.readPassbook('u1', ['Financial Year - 2026-2027'], ruled(100), 'hash1');
      expect(r.readBy).toBe('ai');
      await service.readPassbook('u1', ['Financial Year - 2026-2027'], ruled(100), 'hash1');
      expect(ai.parsePassbookText).toHaveBeenCalledTimes(1);
      expect(sync.assertScanQuota).toHaveBeenCalledTimes(1);
    });

    it('an AI reading that does not add up is refused', async () => {
      const { service } = withAi(answer);
      const r = await service.readPassbook('u1', ['x'], ruled(999));
      expect(r.readBy).not.toBe('ai');
      await expect(service.importPassbook('u1', r, false)).rejects.toThrow("couldn't be read");
    });
  });

  describe('salary slip AI fallback', () => {
    const withAi = (reply: any) => {
      const db = setup().db;
      const ai = { parseSalarySlip: jest.fn(async () => reply) };
      const sync = { assertScanQuota: jest.fn(async () => undefined) };
      return { service: new PfService({ query: db.query } as any, fakeCipher as any, sync as any, ai as any), ai };
    };
    const rules = (p: Partial<SalarySlipRead>): SalarySlipRead => ({ month: '2026-12', basic: null, da: null, pfSalary: null, you: null, companyTotal: null, ...p });

    it('labels read it: no AI', async () => {
      const { service, ai } = withAi(null);
      const r = await service.readSalarySlip('u1', { lines: [], byRules: rules({ basic: 21403, pfSalary: 21403, you: 2568 }) });
      expect(r.readBy).toBe('rules');
      expect(ai.parseSalarySlip).not.toHaveBeenCalled();
    });

    it('labels missed it: the AI fills in, the slip month from the labels wins', async () => {
      const { service, ai } = withAi({ month: '2026-11', basic: 21403, you: 2568 });
      const r = await service.readSalarySlip('u1', { lines: ['Payslip December 2026'], byRules: rules({}) });
      expect(r).toMatchObject({ month: '2026-12', pfSalary: 21403, you: 2568, readBy: 'ai' });
      expect(ai.parseSalarySlip).toHaveBeenCalledWith({ text: 'Payslip December 2026' });
    });

    it('a photo goes to the AI; a reading that does not check out is refused', async () => {
      const { service } = withAi({ month: '2026-12', basic: 21403, you: 9999 });
      await expect(service.readSalarySlip('u1', { imageBase64: 'x', mimeType: 'image/jpeg' })).rejects.toThrow('Could not find PF on this slip.');
    });
  });

  describe('EPFO messages that could not be read', () => {
    it('are counted in data health, with no text, and capped', () => {
      const record = jest.fn();
      const service = new PfService({ query: jest.fn() } as any, fakeCipher as any, {} as any, undefined, undefined, { record } as any);
      service.noteUnreadable('u1', 3);
      service.noteUnreadable('u1', 0);
      service.noteUnreadable('u1', 5000);
      expect(record).toHaveBeenCalledTimes(2);
      expect(record).toHaveBeenNthCalledWith(1, 'epfo_unreadable', '3 EPFO messages could not be read', 'u1');
      expect(record).toHaveBeenNthCalledWith(2, 'epfo_unreadable', '100 EPFO messages could not be read', 'u1');
    });
  });
});

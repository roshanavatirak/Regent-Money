import { parsePassbookLines, passbookFromAi, passbookReadable, passbookTextForAi, yearAddsUp } from './pf-passbook.parser';

// Rows as the PDF reader gives them for a real passbook (FY 2026-27); name, date of birth and
// member ID replaced, UAN made up.
const PASSBOOK = [
  'सदस्य पासबुक / Member Passbook',
  'स् थापना आईडी / नाम | Establishment ID/Name XXXXX0000000000 / GYANVIX PRIVATE LIMITED',
  'सदस्य आईडी / नाम | Member ID/Name XXXXX00000000000000000 / A MEMBER',
  'जन्म ितिथ | Date of Birth 01-01-2000',
  'यू ए न | UAN 100000005458',
  'ईपीएफ पासबुक [ िवत्तीय वषर् - 2026-2027 ] / EPF Passbook [ Financial Year - 2026-2027 ]',
  'OB Int. Updated upto 31/03/2026 0 0 0',
  'Wage Month कार कमर्चारी / िनयोक्ता / पेंशन /',
  'Cont. for the Due-Month',
  'Nov-2026 15-11-2026 CR 13,333 13,333 1,600 489 1,111',
  '202611',
  'Cont. for the Due-Month',
  'Dec-2026 08-12-2026 CR 21,403 21,403 2,568 785 1,783',
  '202612',
  'Total Contributions for the year [ 2026 ] 4,168 1,274 2,894',
  'Total Transfer-Ins/VDRs for the year [ 2026 ] 0 0 0',
  'Total Withdrawals for the year [ 2026 ] 0 0 0',
  'Int. Updated upto 31/03/2027 0 0 0',
  'Closing Balance as on 31/03/2027 4,168 1,274 2,894',
  'Page 1 of 1',
];

describe('EPFO passbook', () => {
  it('reads every month, the company and only the last 4 of the UAN', () => {
    const r = parsePassbookLines(PASSBOOK);
    expect(r.company).toBe('GYANVIX PRIVATE LIMITED');
    expect(r.uanLast4).toBe('5458');
    expect(r.unread).toBe(0);
    expect(r.years).toHaveLength(1);
    const y = r.years[0];
    expect(y.label).toBe('2026-27');
    expect(y.months).toEqual([
      expect.objectContaining({ dueMonth: '2026-11', salary: 13333, you: 1600, company: 489, pension: 1111 }),
      expect.objectContaining({ dueMonth: '2026-12', salary: 21403, you: 2568, company: 785, pension: 1783 }),
    ]);
    expect(new Date(y.months[1].postedAt).toISOString().slice(0, 10)).toBe('2026-12-08');
    expect(y.closing).toEqual({ you: 4168, company: 1274, pension: 2894 });
    expect(yearAddsUp(y)).toBe(true);
    // Nothing personal comes out
    expect(JSON.stringify(r)).not.toMatch(/A MEMBER|01-01-2000|100000005458/);
  });

  it('a later year: opening balance, interest and a withdrawal, still adding up', () => {
    const r = parsePassbookLines([
      'EPF Passbook [ Financial Year - 2027-2028 ]',
      'OB Int. Updated upto 31/03/2027 4,168 1,274 2,894',
      'Apr-2027 10-04-2027 CR 21,403 21,403 2,568 785 1,783',
      '202704',
      'Jun-2027 20-06-2027 DR 0 0 1,000 500 0',
      'Int. Updated upto 31/03/2028 500 150 0',
      'Closing Balance as on 31/03/2028 6,236 1,709 4,677',
    ]);
    const y = r.years[0];
    expect(y.opening).toEqual({ you: 4168, company: 1274, pension: 2894 });
    expect(y.withdrawals).toEqual([{ postedAt: Date.UTC(2027, 5, 20, 6, 30), amount: 1500 }]);
    expect(y.interest).toEqual({ you: 500, company: 150 });
    expect(yearAddsUp(y)).toBe(true);
  });

  it('flags rows it cannot read and totals that do not match', () => {
    const r = parsePassbookLines([
      'EPF Passbook [ Financial Year - 2026-2027 ]',
      'Nov-2026 15-11-2026 TI 5,000 1,000 0',
      'Dec-2026 08-12-2026 CR 21,403 21,403 2,568 785 1,783',
      '202612',
      'Closing Balance as on 31/03/2027 9,999 785 1,783',
    ]);
    expect(r.unread).toBe(1);
    expect(yearAddsUp(r.years[0])).toBe(false);
  });

  describe('AI fallback', () => {
    // A layout change: a transfer-in row the rules don't know
    const NEW_LAYOUT = [
      ...PASSBOOK.slice(0, 7),
      'Oct-2026 20-10-2026 TI 0 0 5,000 2,000 0',
      ...PASSBOOK.slice(7, 18),
      'Closing Balance as on 31/03/2027 9,168 3,274 2,894',
      'Page 1 of 1',
    ];

    it('the rules refuse a row they do not know, so the fallback is needed', () => {
      const r = parsePassbookLines(NEW_LAYOUT);
      expect(r.unread).toBe(1);
      expect(passbookReadable(r)).toBe(false);
      expect(passbookReadable(parsePassbookLines(PASSBOOK))).toBe(true);
    });

    it('the AI sees only the rows: no name, date of birth, UAN, member or establishment ID', () => {
      const text = passbookTextForAi(NEW_LAYOUT);
      expect(text).toContain('Nov-2026 15-11-2026 CR 13,333 13,333 1,600 489 1,111');
      expect(text).toContain('Oct-2026 20-10-2026 TI');
      expect(text).not.toMatch(/A MEMBER|01-01-2000|100000005458|5458|XXXXX0000000000|Establishment|Member ID|GYANVIX/);
    });

    const aiAnswer = (closingYou = 9168) => ({
      years: [
        {
          startYear: 2026,
          opening: { you: 0, company: 0, pension: 0 },
          months: [
            { dueMonth: '2026-10', date: '2026-10-20', salary: 0, you: 5000, company: 2000, pension: 0 },
            { dueMonth: '2026-11', date: '2026-11-15', salary: 13333, you: 1600, company: 489, pension: 1111 },
            { dueMonth: '2026-12', date: '2026-12-08', salary: 21403, you: 2568, company: 785, pension: 1783 },
          ],
          withdrawals: [],
          interest: { you: 0, company: 0 },
          closing: { you: closingYou, company: 3274, pension: 2894 },
        },
      ],
    });

    it('takes the AI reading only when it adds up to the passbook closing line', () => {
      const byRules = parsePassbookLines(NEW_LAYOUT);
      const r = passbookFromAi(aiAnswer(), byRules)!;
      expect(r.readBy).toBe('ai');
      expect(r.years[0].months.map((m) => m.dueMonth)).toEqual(['2026-10', '2026-11', '2026-12']);
      // Personal details never come from the AI
      expect(r.company).toBe('GYANVIX PRIVATE LIMITED');
      expect(r.uanLast4).toBe('5458');
    });

    it('the AI cannot change the closing balance or leave out a row', () => {
      const byRules = parsePassbookLines(NEW_LAYOUT);
      // Claims a different closing: the passbook's own closing line is used instead
      expect(passbookFromAi(aiAnswer(1), byRules)!.years[0].closing).toEqual({ you: 9168, company: 3274, pension: 2894 });
      // An amount changed: no longer adds up to that line, refused
      const changed = aiAnswer();
      changed.years[0].months[0].you = 6000;
      expect(passbookFromAi(changed, byRules)).toBeNull();
      const missingRow = aiAnswer();
      missingRow.years[0].months.shift();
      expect(passbookFromAi(missingRow, byRules)).toBeNull();
      expect(passbookFromAi({ years: [] }, byRules)).toBeNull();
      expect(passbookFromAi('not json', byRules)).toBeNull();
    });
  });
});

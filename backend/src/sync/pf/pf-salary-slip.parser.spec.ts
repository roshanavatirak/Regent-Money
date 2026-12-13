import { parseSalarySlip, slipChecks, slipFromAi, slipMonth, slipTextForAi } from './pf-salary-slip.parser';

describe('salary slip', () => {
  it('reads a two-column slip: earnings and deductions on one line', () => {
    const r = parseSalarySlip([
      'GYANVIX PRIVATE LIMITED',
      'Payslip for the month of December 2026',
      'Employee Name A MEMBER Employee ID GX-0042',
      'UAN 100000005458 PF No. XXXXX00000000000000000',
      'Earnings Amount Deductions Amount',
      'Basic 21,403.00 Provident Fund 2,568.00',
      'House Rent Allowance 8,561.00 Professional Tax 200.00',
      'Special Allowance 5,036.00',
      'Gross Earnings 35,000.00 Total Deductions 2,768.00',
      'Net Pay 32,232.00',
    ]);
    expect(r).toEqual({ month: '2026-12', basic: 21403, da: null, pfSalary: 21403, you: 2568, companyTotal: null });
  });

  it('adds DA to basic and reads the company PF when shown', () => {
    const r = parseSalarySlip([
      'Salary Slip - Nov 2026',
      'Basic Salary : ₹ 15,000',
      'Dearness Allowance : ₹ 5,000',
      'Employee PF Contribution : ₹ 2,400',
      "Employer's PF Contribution : ₹ 2,400",
      'EPS 1,666',
    ]);
    expect(r).toMatchObject({ month: '2026-11', basic: 15000, da: 5000, pfSalary: 20000, you: 2400, companyTotal: 2400 });
  });

  it('ignores numbers that are not PF amounts', () => {
    const r = parseSalarySlip(['Pay period: 01/2027', 'PF Account Number 123456', 'PF Arrears 500', 'VPF 1,000', 'Basic 10,000', 'EPF 1,200', 'YTD PF 14,400']);
    expect(r).toMatchObject({ month: '2027-01', basic: 10000, you: 1200 });
  });

  it('months', () => {
    expect(slipMonth("Payslip Sept'26")).toBe('2026-09');
    expect(slipMonth('Pay slip for March, 2027')).toBe('2027-03');
    expect(slipMonth('Salary Slip')).toBeNull();
  });

  describe('AI fallback', () => {
    it('checks: PF is 12% of Basic + DA, or ₹1,800 on the ₹15,000 limit', () => {
      expect(slipChecks({ month: '2026-12', pfSalary: 21403, you: 2568, companyTotal: null })).toBe(true);
      expect(slipChecks({ month: '2026-12', pfSalary: 40000, you: 1800, companyTotal: 1800 })).toBe(true);
      expect(slipChecks({ month: '2026-12', pfSalary: 21403, you: 5000, companyTotal: null })).toBe(false);
      expect(slipChecks({ month: null, pfSalary: null, you: 2568, companyTotal: null })).toBe(false);
      expect(slipChecks({ month: '2026-13', pfSalary: 21403, you: 2568, companyTotal: null })).toBe(false);
      expect(slipChecks({ month: '2026-12', pfSalary: 21403, you: 2568, companyTotal: 9000 })).toBe(false);
    });

    it('the AI sees no name, IDs, PAN, bank account or UAN', () => {
      const text = slipTextForAi([
        'GYANVIX PRIVATE LIMITED',
        'Payslip for the month of December 2026',
        'Employee Name A MEMBER',
        'Employee ID GX-0042 PAN ABCDE1234F',
        'Bank A/c 123456789012 IFSC SBIN0000001',
        'UAN 100000005458',
        'Basic 21,403.00 Provident Fund 2,568.00',
        'Contact a.member@example.com ABCDE1234F 987654321098',
      ]);
      expect(text).toContain('Basic 21,403.00 Provident Fund 2,568.00');
      expect(text).toContain('December 2026');
      expect(text).not.toMatch(/A MEMBER|GX-0042|ABCDE1234F|123456789012|SBIN|100000005458|example\.com|987654321098/);
    });

    it('keeps an AI reading only when it checks out, and only its PF figures', () => {
      expect(slipFromAi({ month: '2026-12', basic: '21,403', da: null, you: 2568, name: 'A MEMBER' })).toEqual({
        month: '2026-12', basic: 21403, da: null, pfSalary: 21403, you: 2568, companyTotal: null, readBy: 'ai',
      });
      expect(slipFromAi({ month: '2026-12', basic: 21403, you: 9999 })).toBeNull();
      expect(slipFromAi(null)).toBeNull();
      expect(slipFromAi('text')).toBeNull();
    });
  });
});

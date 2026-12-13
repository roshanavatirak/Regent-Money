/**
 * Salary slip (docs/plans/pf-account.md, Phase 4): fills one month of the EPFO account.
 * Read in memory by labels, without AI, then thrown away. Only the month, Basic + DA (the PF
 * salary) and the PF amounts come out; name, employee ID, PAN, bank account, UAN and net pay
 * are never returned.
 *
 * Slips differ by company, so this reads label → amount pairs anywhere on a line ("Basic
 * 21,403.00  Provident Fund 2,568.00" holds two). Not checked on real slips yet.
 */

export interface SalarySlipRead {
  /** YYYY-MM, when the slip names its month. */
  month: string | null;
  basic: number | null;
  da: number | null;
  /** Basic + DA: what PF is worked out on. */
  pfSalary: number | null;
  /** Your PF deduction. */
  you: number | null;
  /** The company's PF (EPF + pension) when the slip shows it. */
  companyTotal: number | null;
  /** 'rules' (labels) or 'ai' (the fallback, for slips the labels can't read and for photos). */
  readBy?: 'rules' | 'ai';
}

/**
 * A reading that makes sense: PF salary and your PF both there, and your PF is 12% of the PF
 * salary (±₹2), or ₹1,800 when it is worked out on the ₹15,000 wage limit. The company's PF,
 * when given, is no more than a little over yours.
 */
export function slipChecks(s: Pick<SalarySlipRead, 'pfSalary' | 'you' | 'companyTotal' | 'month'>): boolean {
  if (!s.pfSalary || !s.you || s.pfSalary <= 0 || s.you <= 0 || s.pfSalary > 1e7) return false;
  if (s.month != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month)) return false;
  const twelve = Math.abs(s.you - Math.round(s.pfSalary * 0.12)) <= 2;
  const capped = s.pfSalary >= 15000 && Math.abs(s.you - 1800) <= 1;
  if (!twelve && !capped) return false;
  return s.companyTotal == null || s.companyTotal <= s.you * 1.05 + 2;
}

/**
 * What the AI may see of a slip PDF: its lines without the ones that name or identify the
 * person (name, IDs, PAN, bank account, UAN, PF number, address, date of birth), and with every
 * long number and PAN-like code masked. Earnings, deductions and the month are all it needs.
 */
export function slipTextForAi(lines: string[]): string {
  const personal = /\b(name|pan|account|a\/c|bank|ifsc|uan|pf\s*no|pf\s*number|employee\s*(id|code|no)|emp\s*(id|code|no)|designation|department|address|date of birth|dob|aadhaa?r|mobile|email|location)\b/i;
  return lines
    .filter((l) => !personal.test(l))
    .map((l) => l.replace(/\b\d{9,}\b/g, '[ID]').replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[ID]').replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '[EMAIL]'))
    .join('\n')
    .slice(0, 12000);
}

/** The AI's reading, kept only if it passes slipChecks; nothing else is taken from it. */
export function slipFromAi(raw: any): SalarySlipRead | null {
  const num = (v: unknown) => {
    const x = typeof v === 'string' ? parseFloat(v.replace(/,/g, '')) : Number(v);
    return Number.isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : null;
  };
  if (!raw || typeof raw !== 'object') return null;
  const basic = num(raw.basic);
  const da = num(raw.da);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(raw.month)) ? String(raw.month) : null;
  const pfSalary = num(raw.pfSalary) ?? (basic != null ? Math.round((basic + (da ?? 0)) * 100) / 100 : null);
  const read: SalarySlipRead = { month, basic, da, pfSalary, you: num(raw.you), companyTotal: num(raw.companyTotal), readBy: 'ai' };
  return slipChecks(read) ? read : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// The currency word must stand alone: "Arrears" must not end in "rs" + amount
const AMOUNT = /(?:₹|\brs\.?|\binr\b)?\s*([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.\d{1,2})?|[0-9]+(?:\.\d{1,2})?)/i;

const money = (s: string) => {
  const n = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

/** "November 2026", "Nov-2026", "Nov'26", "11/2026" → 2026-11. Prefers what follows "pay slip" / "month of". */
export function slipMonth(text: string): string | null {
  const t = text.replace(/\s+/g, ' ');
  const near = /(?:pay\s*slip|salary\s*slip|pay\s*period|month(?:\s*of)?)[^A-Za-z0-9]{0,6}(.{0,24})/i.exec(t)?.[1] ?? '';
  for (const s of [near, t]) {
    for (const m of s.matchAll(/\b([A-Za-z]{3,9})[\s'’,-]*(\d{4}|\d{2})\b/g)) {
      const word = m[1].toLowerCase();
      const i = MONTHS.indexOf(word.slice(0, 3));
      // Whole month names, or their 3-letter (or "sept") short forms only
      const full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][i];
      if (i < 0 || !(word === full || word.length === 3 || word === 'sept')) continue;
      const y = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
      if (y >= 2000 && y <= 2100) return `${y}-${String(i + 1).padStart(2, '0')}`;
    }
    const num = /\b(0?[1-9]|1[0-2])\s*[\/-]\s*(20\d{2})\b/.exec(s);
    if (num) return `${num[2]}-${num[1].padStart(2, '0')}`;
  }
  return null;
}

type Kind = 'basic' | 'da' | 'you' | 'company';

const kindOf = (label: string): Kind | null => {
  const l = label.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!l || /\b(no|number|uan|acc|account|a c|id|code|arrears?|ytd|year|total|loan|advance)\b/.test(l)) return null;
  if (/^basic\b/.test(l)) return 'basic';
  if (/^(da|d a|dearness)\b/.test(l)) return 'da';
  const pf = /\b(pf|epf|provident fund)\b/.test(l);
  if (!pf || /\b(vpf|voluntary|admin|edli|eps|pension)\b/.test(l)) return null;
  if (/\b(employer|company|er)\b/.test(l)) return 'company';
  return 'you';
};

/** Reads the slip from its text lines (each line = one row of the page, left to right). */
export function parseSalarySlip(lines: string[]): SalarySlipRead {
  const found: Partial<Record<Kind, number>> = {};
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    // label, then its amount; a line can hold an earning and a deduction side by side
    const pair = new RegExp(`([A-Za-z][A-Za-z .&'()/-]{1,40}?)\\s*[:\\-]?\\s*${AMOUNT.source}`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = pair.exec(line))) {
      const kind = kindOf(m[1]);
      const amt = money(m[2]);
      if (!kind || !Number.isFinite(amt) || amt <= 0 || amt > 1e7) continue;
      if (found[kind] == null) found[kind] = amt;
    }
  }
  const basic = found.basic ?? null;
  const da = found.da ?? null;
  return {
    month: slipMonth(lines.slice(0, 25).join(' ')),
    basic,
    da,
    pfSalary: basic != null ? Math.round((basic + (da ?? 0)) * 100) / 100 : null,
    you: found.you ?? null,
    companyTotal: found.company ?? null,
  };
}

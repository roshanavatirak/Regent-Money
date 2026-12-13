import { BadRequestException } from '@nestjs/common';
import type { PDFExtractOptions } from 'pdf.js-extract';
import { loadPdfExtract } from '../pdf-extract.loader';

/**
 * EPFO member passbook (docs/plans/pf-account.md, Phase 3). Read in memory, deterministically
 * (no AI), then thrown away. Only amounts, months, the company name and the UAN's last 4
 * digits come out; the name, date of birth, full UAN and member ID are never returned.
 *
 * Layout (real passbook, FY 2026-27): one page per member ID and financial year.
 *   "OB Int. Updated upto 31/03/2026  0 0 0"                 opening balance (you, company, pension)
 *   "Nov-2026 15-11-2026 CR 13,333 13,333 1,600 489 1,111"   wage month, date, type, EPF/EPS wages, amounts
 *   "202611"                                                 due month (YYYYMM), the line under "Cont. for the Due-Month"
 *   "Int. Updated upto 31/03/2027  0 0 0"                    interest credited for the year
 *   "Closing Balance as on 31/03/2027  4,168 1,274 2,894"    checked against what was read
 */

export interface PassbookRow {
  dueMonth: string; // YYYY-MM
  postedAt: number;
  salary: number;
  you: number;
  company: number;
  pension: number;
}

export interface PassbookYear {
  /** "2026-27" style label and the year it starts (April). */
  label: string;
  startYear: number;
  opening: { you: number; company: number; pension: number };
  months: PassbookRow[];
  withdrawals: { postedAt: number; amount: number }[];
  /** Interest credited for the year (employee + employer shares). */
  interest: { you: number; company: number };
  closing: { you: number; company: number; pension: number } | null;
}

export interface PassbookRead {
  company: string | null;
  /** 'rules' when read by this file's fixed rules, 'ai' when the AI fallback read the rows. */
  readBy?: 'rules' | 'ai';
  uanLast4: string | null;
  years: PassbookYear[];
  /** Rows that looked like transactions but could not be read (transfers etc.). */
  unread: number;
}

const num = (s: string) => {
  const n = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};
const AMT = '(-?[0-9][0-9,]*(?:\\.\\d{1,2})?)';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const dateOf = (dmy: string) => {
  const m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(dmy);
  if (!m) return NaN;
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 6, 30); // midday IST
};

const monthOfWage = (s: string) => {
  const m = /^([A-Za-z]{3})-(\d{4})$/.exec(s);
  if (!m) return null;
  const i = MONTHS.indexOf(m[1].toLowerCase());
  return i >= 0 ? `${m[2]}-${String(i + 1).padStart(2, '0')}` : null;
};

const yyyymm = (s: string) => {
  const m = /^(\d{4})(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const mo = Number(m[2]);
  return mo >= 1 && mo <= 12 ? `${m[1]}-${m[2]}` : null;
};

const three = (line: string, label: RegExp) => {
  const m = new RegExp(`${label.source}.*?${AMT}\\s+${AMT}\\s+${AMT}\\s*$`, 'i').exec(line);
  if (!m) return null;
  const v = [num(m[m.length - 3]), num(m[m.length - 2]), num(m[m.length - 1])];
  return v.every(Number.isFinite) ? { you: v[0], company: v[1], pension: v[2] } : null;
};

/** Reads the passbook from its text lines (each line = one row of the page, left to right). */
export function parsePassbookLines(lines: string[]): PassbookRead {
  const out: PassbookRead = { company: null, uanLast4: null, years: [], unread: 0 };
  let year: PassbookYear | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+/g, ' ').trim();
    if (!line) continue;

    const est = /Establishment ID\/Name\s+\S+\s*\/\s*(.+)$/i.exec(line);
    if (est && !out.company) out.company = est[1].trim().slice(0, 80);
    const uan = /\bUAN\s+(\d{12})\b/.exec(line);
    if (uan) out.uanLast4 = uan[1].slice(-4);

    const fy = /Financial Year\s*-\s*(\d{4})-(\d{4})/i.exec(line);
    if (fy) {
      const startYear = Number(fy[1]);
      year = out.years.find((y) => y.startYear === startYear) ?? null;
      if (!year) {
        year = {
          label: `${startYear}-${String(startYear + 1).slice(-2)}`,
          startYear,
          opening: { you: 0, company: 0, pension: 0 },
          months: [],
          withdrawals: [],
          interest: { you: 0, company: 0 },
          closing: null,
        };
        out.years.push(year);
      }
      continue;
    }
    if (!year) continue;

    if (/^OB\b/i.test(line)) {
      const ob = three(line, /^OB\b/);
      if (ob) {
        // A second member ID page in the same year adds its own opening balance
        year.opening.you += ob.you;
        year.opening.company += ob.company;
        year.opening.pension += ob.pension;
      }
      continue;
    }
    if (/^Int\.? Updated/i.test(line)) {
      const it = three(line, /^Int\.? Updated/);
      if (it) {
        year.interest.you += it.you;
        year.interest.company += it.company;
      }
      continue;
    }
    if (/^Closing Balance/i.test(line)) {
      const cb = three(line, /^Closing Balance/);
      if (cb) {
        year.closing = year.closing
          ? { you: year.closing.you + cb.you, company: year.closing.company + cb.company, pension: year.closing.pension + cb.pension }
          : cb;
      }
      continue;
    }

    // A transaction row: wage month, date, type, then numbers
    const tx = new RegExp(`^([A-Za-z]{3}-\\d{4})\\s+(\\d{2}-\\d{2}-\\d{4})\\s+([A-Z]{2,3})\\b(.*)$`).exec(line);
    if (!tx) continue;
    const amounts = (tx[4].match(/-?[0-9][0-9,]*(?:\.\d{1,2})?/g) ?? []).map(num);
    const postedAt = dateOf(tx[2]);
    if (tx[3] === 'CR' && amounts.length >= 5) {
      const [epfWage, , you, company, pension] = amounts.slice(-5);
      // The due month sits on the line under "Cont. for the Due-Month"; else the wage month
      let due: string | null = null;
      for (let j = i + 1; j <= i + 2 && j < lines.length; j++) {
        due = yyyymm(lines[j]);
        if (due) break;
      }
      const dueMonth = due ?? monthOfWage(tx[1]);
      if (!dueMonth || ![you, company, pension, epfWage].every(Number.isFinite)) {
        out.unread++;
        continue;
      }
      const same = year.months.find((m) => m.dueMonth === dueMonth);
      if (same) {
        // Two member IDs for one month (job change): one month, both amounts
        same.you += you;
        same.company += company;
        same.pension += pension;
        same.salary += epfWage;
      } else {
        year.months.push({ dueMonth, postedAt: Number.isFinite(postedAt) ? postedAt : Date.now(), salary: epfWage, you, company, pension });
      }
    } else if (tx[3] === 'DR' && amounts.length >= 3) {
      const [you, company] = amounts.slice(-3);
      const amount = Math.abs(you) + Math.abs(company);
      if (amount > 0 && Number.isFinite(postedAt)) year.withdrawals.push({ postedAt, amount });
      else out.unread++;
    } else {
      out.unread++;
    }
  }
  return out;
}

/** True when opening + months + interest − withdrawals equals the closing line (to the rupee). */
export function yearAddsUp(y: PassbookYear): boolean {
  if (!y.closing) return true;
  const sum = (k: 'you' | 'company' | 'pension') => y.opening[k] + y.months.reduce((t, m) => t + m[k], 0);
  const out = y.withdrawals.reduce((t, w) => t + w.amount, 0);
  const savings = sum('you') + sum('company') + y.interest.you + y.interest.company - out;
  const closingSavings = y.closing.you + y.closing.company;
  return Math.abs(savings - closingSavings) < 1 && Math.abs(sum('pension') - y.closing.pension) < 1;
}

/** True when the fixed rules read every row and every year adds up to its closing line. */
export function passbookReadable(read: PassbookRead): boolean {
  return read.years.length > 0 && read.unread === 0 && read.years.every((y) => !!y.closing && yearAddsUp(y));
}

/**
 * What the AI fallback may see: only the passbook's rows from the first "Financial Year" line
 * on, never the header (establishment, member ID, name, date of birth, UAN), with every long
 * number and ID masked. Amounts, dates, months and row labels are all it needs.
 */
export function passbookTextForAi(lines: string[]): string {
  const start = lines.findIndex((l) => /Financial Year/i.test(l));
  const rows = (start >= 0 ? lines.slice(start) : lines)
    .filter((l) => !/(Establishment|Member\s*ID|Date of Birth|\bUAN\b|\bName\b|Printed On|Disclaimer|never (respond|calls)|Please do not)/i.test(l))
    // 9+ digit runs (UAN, member and establishment numbers, phone numbers), ID-like codes
    .map((l) => l.replace(/\b\d{9,}\b/g, '[ID]').replace(/\b[A-Z]{2,}\d{6,}\w*\b/g, '[ID]'));
  return rows.join('\n').slice(0, 20000);
}

const n = (v: unknown) => {
  const x = typeof v === 'string' ? parseFloat(v.replace(/,/g, '')) : Number(v);
  return Number.isFinite(x) ? Math.round(x * 100) / 100 : NaN;
};
const triple = (v: any) => ({ you: n(v?.you), company: n(v?.company), pension: n(v?.pension) });
const okTriple = (t: { you: number; company: number; pension: number }) => [t.you, t.company, t.pension].every(Number.isFinite);

/**
 * The AI's reading, trusted only as far as it can be checked: the closing balance of each year
 * comes from the fixed rules when they found the line (the AI can't change it), every year must
 * add up to it to the rupee, and nothing personal is taken from the AI at all.
 * Null when anything doesn't check out.
 */
export function passbookFromAi(raw: any, byRules: PassbookRead): PassbookRead | null {
  const list = Array.isArray(raw?.years) ? raw.years : [];
  if (list.length === 0 || list.length > 12) return null;
  const years: PassbookYear[] = [];
  for (const y of list) {
    const startYear = Number(y?.startYear);
    if (!Number.isInteger(startYear) || startYear < 1990 || startYear > 2100) return null;
    const opening = triple(y?.opening ?? {});
    const interest = { you: n(y?.interest?.you ?? 0), company: n(y?.interest?.company ?? 0) };
    const months: PassbookRow[] = [];
    for (const m of Array.isArray(y?.months) ? y.months : []) {
      const dueMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m?.dueMonth)) ? String(m.dueMonth) : null;
      const postedAt = Date.parse(`${m?.date ?? m?.postedAt}T06:30:00Z`);
      const row = { dueMonth, postedAt, salary: n(m?.salary ?? 0), ...triple(m) };
      if (!dueMonth || !okTriple(row) || ![row.you, row.company, row.pension].every((v) => v >= 0)) return null;
      const same = months.find((x) => x.dueMonth === dueMonth);
      if (same) {
        same.you += row.you;
        same.company += row.company;
        same.pension += row.pension;
      } else months.push({ ...row, dueMonth, postedAt: Number.isFinite(postedAt) ? postedAt : Date.UTC(Number(dueMonth.slice(0, 4)), Number(dueMonth.slice(5)) - 1, 15) });
    }
    const withdrawals: { postedAt: number; amount: number }[] = [];
    for (const w of Array.isArray(y?.withdrawals) ? y.withdrawals : []) {
      const postedAt = Date.parse(`${w?.date}T06:30:00Z`);
      const amount = n(w?.amount);
      if (!Number.isFinite(postedAt) || !(amount > 0)) return null;
      withdrawals.push({ postedAt, amount });
    }
    // The closing line the fixed rules read wins over the AI's
    const ruled = byRules.years.find((r) => r.startYear === startYear)?.closing ?? null;
    const closing = ruled ?? (y?.closing ? triple(y.closing) : null);
    if (!closing || !okTriple(closing) || !okTriple(opening) || ![interest.you, interest.company].every(Number.isFinite)) return null;
    const year: PassbookYear = {
      label: `${startYear}-${String(startYear + 1).slice(-2)}`,
      startYear,
      opening,
      months,
      withdrawals,
      interest,
      closing,
    };
    if (!yearAddsUp(year)) return null;
    years.push(year);
  }
  return { company: byRules.company, uanLast4: byRules.uanLast4, years, unread: 0, readBy: 'ai' };
}

/** The PDF's text as rows (same y, left to right), in memory only. */
export async function readPdfLines(buffer: Buffer, password?: string): Promise<string[]> {
  const PDFExtract = await loadPdfExtract();
  const options: PDFExtractOptions = password ? { password } : {};
  const data: any = await new Promise((resolve, reject) => {
    new PDFExtract().extractBuffer(buffer, options, (err, d) => {
      if (!err) return resolve(d);
      const msg = String(err.message || '');
      if (/password|decrypt|incorrect/i.test(msg)) {
        return reject(
          new BadRequestException({
            error: password ? 'INVALID_PASSWORD' : 'PASSWORD_REQUIRED',
            message: password ? 'Incorrect password for this passbook.' : 'This passbook needs its password.',
          }),
        );
      }
      reject(new BadRequestException('Could not read this file. Pick the passbook PDF from EPFO.'));
    });
  });
  const lines: string[] = [];
  for (const page of data?.pages ?? []) {
    const rows: { y: number; items: { x: number; str: string }[] }[] = [];
    for (const c of page.content ?? []) {
      if (!c.str || !c.str.trim()) continue;
      let row = rows.find((r) => Math.abs(r.y - c.y) <= 2.5);
      if (!row) rows.push((row = { y: c.y, items: [] }));
      row.items.push({ x: c.x, str: c.str });
    }
    rows.sort((a, b) => a.y - b.y);
    for (const r of rows) lines.push(r.items.sort((a, b) => a.x - b.x).map((it) => it.str.trim()).join(' '));
  }
  return lines;
}

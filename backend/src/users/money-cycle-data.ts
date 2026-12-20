// What the user tells the app about their money cycle that no SMS shows: yearly costs
// (sinking funds), "Salary received" marks, the salary plan and the tags switched off in
// Settings › What counts. Stored as bounded JSON text on
// core.users.money_cycle_data so it follows the user to a new phone.

export interface YearlyCostData {
  id: string;
  name: string;
  amount: number;
  /** 0 = January. */
  month: number;
  category?: string | null;
}

export interface SplitData {
  needs: number;
  wants: number;
  savings: number;
}

/** Salary plan: the salary split into needs / wants / savings, and the user's own choices. */
export interface SalaryPlanData {
  split: SplitData;
  customSplit: SplitData | null;
  customMode: 'percent' | 'amount';
  /** Rupees typed for the user's own split (₹ mode). */
  customAmounts: SplitData | null;
  salary: number | null;
  buckets: Record<string, 'need' | 'want' | 'save'>;
  dismissedAt: number | null;
  active: boolean;
}

export interface MoneyCycleData {
  yearlyCosts: YearlyCostData[];
  salaryMarks: number[];
  salaryPlan: SalaryPlanData | null;
  /**
   * Tags left out of Money in / Money out (category ids). Absent: sent by an app version
   * without What counts, so the saved list is kept.
   */
  notCountedTags?: string[];
  /** When the phone last changed it (epoch ms); the newer copy wins. */
  updatedAt: number;
}

const MAX_COSTS = 20;
const MAX_BUCKETS = 200;
const MAX_MARKS = 36;
const MAX_NOT_COUNTED = 100;
/** A category id as the app stores it: "investment", "office_reimbursement", "custom_haircut_mhx2k9a1". */
const TAG_ID = /^[a-z0-9_]{1,60}$/;

/** What counts ids from untrusted input, once each; undefined when none was sent. */
export function cleanNotCountedTags(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = new Set<string>();
  for (const t of v.slice(0, MAX_NOT_COUNTED * 2)) {
    if (typeof t === 'string' && TAG_ID.test(t)) out.add(t);
    if (out.size >= MAX_NOT_COUNTED) break;
  }
  return [...out];
}
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Whole percents from 0 to 100 that add up to 100, or null. */
function cleanSplit(v: unknown): SplitData | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const s = { needs: Number(r.needs), wants: Number(r.wants), savings: Number(r.savings) };
  const parts = [s.needs, s.wants, s.savings];
  if (!parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 100)) return null;
  return parts.reduce((a, b) => a + b, 0) === 100 ? s : null;
}

/** Rupee amounts for the three parts (0 to 1e9 each), or null. */
function cleanAmounts(v: unknown): SplitData | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const a = { needs: Number(r.needs), wants: Number(r.wants), savings: Number(r.savings) };
  const ok = [a.needs, a.wants, a.savings].every((n) => Number.isFinite(n) && n >= 0 && n <= 1e9);
  return ok ? { needs: Math.round(a.needs), wants: Math.round(a.wants), savings: Math.round(a.savings) } : null;
}

/** The salary plan from untrusted input, or null when it has no valid split. */
export function cleanSalaryPlan(v: unknown): SalaryPlanData | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const split = cleanSplit(r.split);
  if (!split) return null;
  const salary = Number(r.salary);
  const dismissedAt = Number(r.dismissedAt);
  const buckets: Record<string, 'need' | 'want' | 'save'> = {};
  if (r.buckets && typeof r.buckets === 'object') {
    for (const [k, b] of Object.entries(r.buckets as Record<string, unknown>).slice(0, MAX_BUCKETS)) {
      const key = text(k, 40).toLowerCase();
      if (key && (b === 'need' || b === 'want' || b === 'save')) buckets[key] = b;
    }
  }
  return {
    split,
    customSplit: cleanSplit(r.customSplit),
    customMode: r.customMode === 'amount' ? 'amount' : 'percent',
    customAmounts: cleanAmounts(r.customAmounts),
    salary: salary > 0 && salary <= 1e9 ? Math.round(salary * 100) / 100 : null,
    buckets,
    dismissedAt: Number.isFinite(dismissedAt) && dismissedAt > 0 ? Math.round(dismissedAt) : null,
    active: r.active === true,
  };
}

/** A valid copy from untrusted input, or null. Bad entries are dropped, not the whole thing. */
export function cleanMoneyCycleData(input: unknown): MoneyCycleData | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const updatedAt = Number(raw.updatedAt);
  if (!Number.isFinite(updatedAt) || updatedAt <= 0 || updatedAt > Date.now() + 86_400_000) return null;

  const yearlyCosts: YearlyCostData[] = [];
  for (const c of Array.isArray(raw.yearlyCosts) ? raw.yearlyCosts.slice(0, MAX_COSTS) : []) {
    if (!c || typeof c !== 'object') continue;
    const r = c as Record<string, unknown>;
    const id = text(r.id, 40);
    const name = text(r.name, 40);
    const amount = Number(r.amount);
    const month = Number(r.month);
    if (!id || !name || !(amount > 0 && amount <= 1e9) || !Number.isInteger(month) || month < 0 || month > 11) continue;
    const category = text(r.category, 30) || null;
    yearlyCosts.push({ id, name, amount: Math.round(amount * 100) / 100, month, category });
  }

  const salaryMarks = (Array.isArray(raw.salaryMarks) ? raw.salaryMarks : [])
    .map(Number)
    .filter((t) => Number.isFinite(t) && t > 946_684_800_000 && t <= Date.now() + 86_400_000)
    .sort((a, b) => a - b)
    .slice(-MAX_MARKS);

  const notCountedTags = cleanNotCountedTags(raw.notCountedTags);
  return {
    yearlyCosts,
    salaryMarks,
    salaryPlan: cleanSalaryPlan(raw.salaryPlan),
    ...(notCountedTags ? { notCountedTags } : {}),
    updatedAt: Math.round(updatedAt),
  };
}

export function parseMoneyCycleData(stored: string | null | undefined): MoneyCycleData | null {
  if (!stored) return null;
  try {
    return cleanMoneyCycleData(JSON.parse(stored));
  } catch {
    return null;
  }
}

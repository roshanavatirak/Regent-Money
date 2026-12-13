/**
 * PF rules that change by decision, not by code (docs/plans/pf-account.md, "Rule changes"):
 * interest rates, pension wage ceilings, the Rule 9D limit, EPFO's SMS header and balance number.
 * Defaults here; PF_RULES_JSON (same shape, any part) overrides them without a release of the
 * app or the server code. The phone reads them from GET /pf/rules and keeps the last copy.
 * Same shape and checks as src/features/pf/pfRules.ts.
 */
export interface PfRules {
  interestRates: Record<string, number>;
  pensionCeilings: { from: string; amount: number }[];
  taxFreeLimit: number;
  epfoSenders: string[];
  balanceSms: { to: string; body: string };
}

export const DEFAULT_PF_RULES: PfRules = {
  interestRates: { '2023-24': 0.0825, '2024-25': 0.0825, '2025-26': 0.0825 },
  pensionCeilings: [
    { from: '1995-11', amount: 6500 },
    { from: '2014-09', amount: 15000 },
    // 16 days at ₹15,000 and 14 at ₹25,000
    { from: '2026-09', amount: 19667 },
    { from: '2026-10', amount: 25000 },
  ],
  taxFreeLimit: 250000,
  epfoSenders: ['EPFOHO'],
  balanceSms: { to: '7738299899', body: 'EPFOHO UAN ENG' },
};

const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

/** Anything missing or out of range keeps its default. */
export function cleanPfRules(raw: any): PfRules {
  const d = DEFAULT_PF_RULES;
  const rates: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw?.interestRates ?? {})) {
    const r = num(v, 0, 0.2);
    if (/^\d{4}-\d{2}$/.test(k) && r != null) rates[k] = r;
  }
  const ceilings = (Array.isArray(raw?.pensionCeilings) ? raw.pensionCeilings : [])
    .filter((c: any) => /^\d{4}-\d{2}$/.test(c?.from) && num(c?.amount, 1, 1e7) != null)
    .map((c: any) => ({ from: c.from as string, amount: c.amount as number }))
    .sort((a: { from: string }, b: { from: string }) => (a.from < b.from ? -1 : 1));
  const senders = (Array.isArray(raw?.epfoSenders) ? raw.epfoSenders : [])
    .map((s: unknown) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .filter((s: string) => s.length >= 4 && s.length <= 8);
  const sms = raw?.balanceSms;
  return {
    interestRates: Object.keys(rates).length ? rates : d.interestRates,
    pensionCeilings: ceilings.length ? ceilings : d.pensionCeilings,
    taxFreeLimit: num(raw?.taxFreeLimit, 1, 1e8) ?? d.taxFreeLimit,
    epfoSenders: senders.length ? senders : d.epfoSenders,
    balanceSms:
      sms && /^\d{6,12}$/.test(String(sms.to)) && typeof sms.body === 'string' && sms.body.length <= 40
        ? { to: String(sms.to), body: sms.body }
        : d.balanceSms,
  };
}

let cached: { raw: string | undefined; rules: PfRules } | null = null;

/** The rules in force: PF_RULES_JSON over the defaults (read again when the variable changes). */
export function pfRules(): PfRules {
  const raw = process.env.PF_RULES_JSON;
  if (cached && cached.raw === raw) return cached.rules;
  let parsed: unknown = {};
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    parsed = {};
  }
  cached = { raw, rules: cleanPfRules(parsed) };
  return cached.rules;
}

/** Pension wage ceiling for a month (`YYYY-MM`). */
export function ceilingFor(dueMonth: string, rules: PfRules = pfRules()): number {
  let amount = rules.pensionCeilings[0]?.amount ?? 15000;
  for (const c of rules.pensionCeilings) if (c.from <= dueMonth) amount = c.amount;
  return amount;
}

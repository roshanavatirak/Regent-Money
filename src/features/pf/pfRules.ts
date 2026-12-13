// PF rules that change by decision, not by code (docs/plans/pf-account.md, "Rule changes"):
// interest rates, pension wage ceilings, the Rule 9D limit, EPFO's SMS header and balance number.
// The server sends the current set (GET /pf/rules); these defaults are used until it arrives,
// and the last copy is kept on the phone. No imports, so the logic stays easy to test.

export interface PfRules {
  /** Rate EPFO declared per financial year ("2025-26": 0.0825). A year not declared yet uses the latest. */
  interestRates: Record<string, number>;
  /** Pension wage ceiling from each month on (`YYYY-MM`), oldest first. A part month can have its own entry. */
  pensionCeilings: { from: string; amount: number }[];
  /** Rule 9D: your own contributions a year whose interest stays tax-free. */
  taxFreeLimit: number;
  /** EPFO's SMS headers (the part after "VM-"). */
  epfoSenders: string[];
  /** Balance by SMS: where to send what. */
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

let active: PfRules = DEFAULT_PF_RULES;

const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

/** Takes the server's rules, keeping a default for anything missing or out of range. */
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

export const pfRules = (): PfRules => active;
export function setPfRules(rules: PfRules) {
  active = rules;
}

/** "2026-27" for any date from April 2026 to March 2027. */
export const fyLabelOf = (now: Date) => {
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-${String(y + 1).slice(-2)}`;
};

/** The year's declared rate, or the latest declared one until EPFO declares it. */
export function rateFor(fy: string, rules: PfRules = active): number {
  if (rules.interestRates[fy] != null) return rules.interestRates[fy];
  const years = Object.keys(rules.interestRates).sort();
  return years.length ? rules.interestRates[years[years.length - 1]] : 0.0825;
}

/** Pension wage ceiling for a month (`YYYY-MM`). */
export function ceilingFor(dueMonth: string, rules: PfRules = active): number {
  let amount = rules.pensionCeilings[0]?.amount ?? 15000;
  for (const c of rules.pensionCeilings) if (c.from <= dueMonth) amount = c.amount;
  return amount;
}

/**
 * The welcome tour: steps that light up one part of the app and say one line about it.
 * Steps come from the server (admins edit them, no app update) and fall back to these
 * defaults. Mirrors backend/src/onboarding-tour/tour.schema.ts: keep TARGETS and RULES in step.
 */

export const TARGETS = ['home.networth', 'home.quick', 'home.petals', 'home.starthere', 'tab.regent'] as const;
export type TourTargetId = (typeof TARGETS)[number];

export const RULES = ['hasBank', 'smsOn', 'noSms', 'planOn', 'hasSpending', 'android'] as const;
export type TourRule = (typeof RULES)[number];

export interface TourStep {
  id: string;
  target: TourTargetId;
  title: string;
  body: string;
  rules: TourRule[];
  enabled: boolean;
}

export interface TourConfig {
  version: number;
  steps: TourStep[];
}

/** Admin labels for the editor. */
export const TARGET_LABELS: Record<TourTargetId, string> = {
  'home.networth': 'Home · Net worth card',
  'home.quick': 'Home · Quick actions',
  'home.petals': 'Home · Where it went',
  'home.starthere': 'Home · Start here card',
  'tab.regent': 'Bottom bar · Regent',
};
export const RULE_LABELS: Record<TourRule, string> = {
  hasBank: 'Has a bank',
  smsOn: 'SMS on',
  noSms: 'No SMS',
  planOn: 'Salary plan on',
  hasSpending: 'Has spending',
  android: 'Android',
};

export const DEFAULT_TOUR: TourConfig = {
  version: 0,
  steps: [
    {
      id: 'networth',
      target: 'home.networth',
      title: 'Everything you have',
      body: 'All {bankCount} of your banks added up. Money in and out are this month so far.',
      rules: ['hasBank'],
      enabled: true,
    },
    {
      id: 'quick',
      target: 'home.quick',
      title: 'Your shortcuts',
      body: 'Add a spend, money with friends, bills on a calendar, and your subscriptions.',
      rules: [],
      enabled: true,
    },
    {
      id: 'petals',
      target: 'home.petals',
      title: 'Where your money went',
      body: 'Each petal is a category, sized by what you spent. Tap one to see how it compares.',
      rules: ['hasSpending'],
      enabled: true,
    },
    {
      id: 'regent',
      target: 'tab.regent',
      title: 'Ask Regent anything',
      body: 'Tap to chat about your money. Hold to just say it, like "200 on lunch".',
      rules: [],
      enabled: true,
    },
  ],
};

/** What the rules look at, for this user right now. */
export interface TourContext {
  bankCount: number;
  smsOn: boolean;
  planOn: boolean;
  hasSpending: boolean;
  android: boolean;
}

export function ruleHolds(rule: TourRule, ctx: TourContext): boolean {
  switch (rule) {
    case 'hasBank':
      return ctx.bankCount > 0;
    case 'smsOn':
      return ctx.smsOn;
    case 'noSms':
      return !ctx.smsOn;
    case 'planOn':
      return ctx.planOn;
    case 'hasSpending':
      return ctx.hasSpending;
    case 'android':
      return ctx.android;
    default:
      return false;
  }
}

/**
 * Steps this user should see: switched on, every rule holding, and (unless replaying) not seen
 * before, so a new version shows only the steps it added.
 */
export function pickSteps(steps: TourStep[], ctx: TourContext, seen: ReadonlySet<string> = new Set(), replay = false): TourStep[] {
  return steps.filter(
    (s) => s.enabled && TARGETS.includes(s.target) && (s.rules || []).every((r) => ruleHolds(r, ctx)) && (replay || !seen.has(s.id)),
  );
}

/** Fills {netWorth}, {bankCount}, {spent} and {firstName}. Unknown words stay as typed. */
export function fillText(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? values[key] : all));
}

/** A config from the server, or null when it doesn't look like one. Bad steps are dropped. */
export function parseTourConfig(raw: unknown): TourConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const version = Number(r.version);
  if (!Number.isInteger(version) || version < 0 || !Array.isArray(r.steps)) return null;
  const steps: TourStep[] = [];
  for (const x of r.steps) {
    if (!x || typeof x !== 'object') continue;
    const s = x as Record<string, unknown>;
    if (typeof s.id !== 'string' || typeof s.title !== 'string' || typeof s.body !== 'string') continue;
    if (!TARGETS.includes(s.target as TourTargetId)) continue;
    const rules = (Array.isArray(s.rules) ? s.rules : []).filter((v): v is TourRule => RULES.includes(v as TourRule));
    steps.push({ id: s.id, target: s.target as TourTargetId, title: s.title, body: s.body, rules, enabled: s.enabled !== false });
  }
  return { version, steps };
}

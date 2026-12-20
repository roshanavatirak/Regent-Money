/**
 * The welcome tour: a short list of steps the app shows on a new user's first dashboard.
 * Admins edit it in the admin app, so a step is data, not code. Mirrors
 * src/features/tour/tourSchema.ts in the app: keep TARGETS, RULES and LIMITS in step.
 */

/** Named spots in the app a step can point at. The app registers each one. */
export const TARGETS = ['home.networth', 'home.quick', 'home.petals', 'home.starthere', 'tab.regent'] as const;
export type TourTarget = (typeof TARGETS)[number];

/** Who sees a step. A step with several rules is shown only when all of them hold. */
export const RULES = ['hasBank', 'smsOn', 'noSms', 'planOn', 'hasSpending', 'android'] as const;
export type TourRule = (typeof RULES)[number];

export interface TourStep {
  /** Stable id: a user who saw it is not shown it again when a new version adds other steps. */
  id: string;
  target: TourTarget;
  title: string;
  /** One line. {netWorth}, {bankCount}, {spent} and {firstName} fill in with the user's own values. */
  body: string;
  rules: TourRule[];
  enabled: boolean;
}

export const LIMITS = { maxSteps: 12, title: 40, body: 160, id: 40 };

export const DEFAULT_STEPS: TourStep[] = [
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
];

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

/** Cleans steps from untrusted input. Returns the clean list and what was wrong. */
export function validateSteps(input: unknown): { steps: TourStep[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(input)) return { steps: [], errors: ['Steps must be a list.'] };
  if (input.length > LIMITS.maxSteps) errors.push(`At most ${LIMITS.maxSteps} steps.`);
  const seen = new Set<string>();
  const steps: TourStep[] = [];
  input.slice(0, LIMITS.maxSteps).forEach((raw, i) => {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const n = i + 1;
    const id = text(r.id, LIMITS.id).toLowerCase();
    const title = text(r.title, LIMITS.title);
    const body = text(r.body, LIMITS.body);
    const target = r.target as TourTarget;
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) errors.push(`Step ${n}: id must be letters, digits, - or _.`);
    else if (seen.has(id)) errors.push(`Step ${n}: id "${id}" is used twice.`);
    if (!TARGETS.includes(target)) errors.push(`Step ${n}: pick where it points.`);
    if (!title) errors.push(`Step ${n}: add a title.`);
    if (!body) errors.push(`Step ${n}: add a line.`);
    const rules = (Array.isArray(r.rules) ? r.rules : []).filter((x): x is TourRule => RULES.includes(x as TourRule));
    if (rules.includes('smsOn') && rules.includes('noSms')) errors.push(`Step ${n}: "SMS on" and "No SMS" can't both apply.`);
    seen.add(id);
    steps.push({ id, target, title, body, rules: [...new Set(rules)], enabled: r.enabled !== false });
  });
  return { steps, errors };
}

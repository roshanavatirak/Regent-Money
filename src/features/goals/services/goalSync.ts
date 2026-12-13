/**
 * Converts goals between the server's shape and the app's, so nothing the server
 * stores (linked account, history, plan) is lost when goals reload.
 */

const num = (v: any): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = parseFloat(String(v));
  return Number.isFinite(n) ? n : undefined;
};

const text = (v: any): string | undefined => (v === null || v === undefined || v === '' ? undefined : String(v));

export function mapServerGoal(g: any): Record<string, any> {
  const goal: Record<string, any> = {
    id: g.id,
    name: g.name,
    targetAmount: num(g.targetAmount ?? g.target_amount) ?? 0,
    currentAmount: num(g.currentAmount ?? g.current_amount) ?? 0,
    targetDate: Number(g.targetDate ?? g.target_date ?? 0),
    status: g.status,
    category: g.category,
    monthlyContribution: num(g.monthlyContribution ?? g.monthly_contribution),
    expectedReturnRate: num(g.expectedReturnRate ?? g.expected_return_rate),
    priority: text(g.priority),
    color: text(g.color),
    icon: text(g.icon),
    strategy: text(g.strategy),
    streakMonths: num(g.streakMonths ?? g.streak_months),
    coverPresetKey: g.coverPresetKey ?? g.cover_preset_key,
    coverImageUri: g.coverImageUri ?? g.cover_image_uri,
    // No account on the server reads as "unknown" so a link saved on this phone,
    // whose upload hasn't landed yet, is kept rather than wiped.
    linkedBankId: text(g.linkedBankId ?? g.linked_bank_id),
    keptIn: Array.isArray(g.keptIn ?? g.kept_in) ? (g.keptIn ?? g.kept_in).filter((x: any) => typeof x === 'string') : undefined,
    entries: Array.isArray(g.entries)
      ? g.entries.map((e: any) => ({ ...e, amount: num(e?.amount) ?? 0 }))
      : undefined,
  };
  // Leave out what the server didn't send, so the merge keeps this phone's value.
  for (const k of Object.keys(goal)) if (goal[k] === undefined) delete goal[k];
  return goal;
}

/** Fields the user can clear; a cleared one is sent as null so the server clears it too. */
const CLEARABLE = ['linkedBankId', 'coverPresetKey', 'coverImageUri'] as const;

export function toGoalPatchBody(updates: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = {};
  for (const [key, value] of Object.entries(updates)) {
    if (value !== undefined) body[key] = value;
    else if ((CLEARABLE as readonly string[]).includes(key)) body[key] = null;
  }
  return body;
}

// Reasons a person can give when an AI answer is wrong or bad, and how a report is put
// together for the admin Feedback inbox. Two ways in:
//   flag   - the report sheet (all reasons, harmful and offensive go in as high priority)
//   thumbs - thumbs down under an answer (everyday quality feedback, shorter list)
// "Other" needs the person's own words; every other reason takes an optional note.
// No React Native imports, so it is unit tested.

export type ReportSource = 'flag' | 'thumbs';

export type ReasonId =
  | 'wrong_numbers'
  | 'not_my_accounts'
  | 'out_of_date'
  | 'didnt_answer'
  | 'harmful'
  | 'offensive'
  | 'other';

export interface Reason {
  id: ReasonId;
  label: string;
}

const ALL: Record<ReasonId, string> = {
  wrong_numbers: 'Wrong numbers',
  not_my_accounts: 'Not my accounts',
  out_of_date: 'Out of date',
  didnt_answer: 'Didn’t answer',
  harmful: 'Harmful or unsafe',
  offensive: 'Offensive',
  other: 'Other',
};

const list = (ids: ReasonId[]): Reason[] => ids.map((id) => ({ id, label: ALL[id] }));

/** The report sheet (flag). */
export const FLAG_REASONS = list([
  'wrong_numbers',
  'not_my_accounts',
  'out_of_date',
  'didnt_answer',
  'harmful',
  'offensive',
  'other',
]);

/** The card under an answer after thumbs down. Harmful content goes through the flag. */
export const THUMBS_REASONS = list(['wrong_numbers', 'out_of_date', 'didnt_answer', 'other']);

export const reasonLabel = (id: ReasonId) => ALL[id];

/** A reason is picked, and "Other" has some words. */
export const canSend = (reason: ReasonId | null, note: string) =>
  !!reason && (reason !== 'other' || note.trim().length > 0);

/** The server keeps descriptions up to this many characters. */
export const MAX_DESCRIPTION = 3000;

export interface ReportInput {
  source: ReportSource;
  reason: ReasonId;
  note: string;
  answer: string;
  question: string;
}

/** What goes to POST /feedback. The note comes first so it is never cut; the answer is cut to fit. */
export function buildReport({ source, reason, note, answer, question }: ReportInput) {
  const label = ALL[reason];
  const words = note.trim();
  const head =
    `Reason: ${label}` +
    `\nFrom: ${source === 'flag' ? 'Report button' : 'Thumbs down'}` +
    (words ? `\n\nWhat they said:\n${words}` : '') +
    (question.trim() ? `\n\nUser question:\n${question.trim().slice(0, 600)}` : '');
  const room = Math.max(0, MAX_DESCRIPTION - head.length - '\n\nAI answer:\n'.length);
  const body = answer.trim();
  const clipped = body.length > room ? `${body.slice(0, Math.max(0, room - 1))}…` : body;
  const description = (head + (clipped ? `\n\nAI answer:\n${clipped}` : '')).slice(0, MAX_DESCRIPTION);

  return {
    kind: 'bug' as const,
    area: 'ai_report',
    impact: source === 'flag' ? label : `Thumbs down: ${label}`,
    priority: (reason === 'harmful' || reason === 'offensive' ? 'high' : 'medium') as 'high' | 'medium',
    title: `Regent answer: ${label}`,
    description,
  };
}

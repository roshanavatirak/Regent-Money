// Bank SMS rows waiting for the user to say whether they are real money in / money out:
// credits the server held back ('needs_review'), and older credits or spends the phone's newer
// parser doubts ('needs_review_counted'). They stay out of the totals until answered.
// Pure helpers: no stores here.

export interface ReviewableRow {
  id: string;
  amount: number | string;
  category?: string | null;
  timestamp: number | string;
  bankProfileId?: string | null;
  status?: string | null;
  isDeleted?: boolean;
  /** 'debit' for a spend; anything else is a credit (income rows carry 'credit'). */
  type?: string;
  /** Present for SMS rows: the answer can be remembered for that message template. */
  templateKey?: string | null;
}

/** 'money_in': yes, this is real (money in, or for a spend, money out). 'not_money_in': it isn't. */
export type ReviewAnswer = 'money_in' | 'not_money_in';

/**
 * Rows still waiting that a remembered answer also covers: same SMS template, same ledger
 * (a credit answer never settles a spend), not answered in this batch already.
 */
export function sameTemplateAnswers<R extends ReviewableRow>(
  given: ReadonlyArray<{ row: ReviewableRow; answer: ReviewAnswer; remember?: boolean }>,
  waiting: readonly R[],
): Array<{ row: R; answer: ReviewAnswer }> {
  const answered = new Set(given.map((g) => g.row.id));
  const byTemplate = new Map<string, ReviewAnswer>();
  for (const g of given) {
    if (g.remember && g.row.templateKey) byTemplate.set(`${isSpend(g.row) ? 'd' : 'c'}:${g.row.templateKey}`, g.answer);
  }
  const out: Array<{ row: R; answer: ReviewAnswer }> = [];
  if (!byTemplate.size) return out;
  for (const r of waiting) {
    if (answered.has(r.id) || !r.templateKey || !isNeedsReview(r)) continue;
    const a = byTemplate.get(`${isSpend(r) ? 'd' : 'c'}:${r.templateKey}`);
    if (a) out.push({ row: r, answer: a });
  }
  return out;
}

export const isSpend = (r: Pick<ReviewableRow, 'type'>): boolean => r.type === 'debit';

/**
 * 'needs_review': a new credit the server held back. 'needs_review_counted': an older row the
 * phone's newer parser doubts (already in the balance). Both wait for the user's answer.
 */
export const isNeedsReview = (r: ReviewableRow | null | undefined): boolean =>
  !!r && (r.status === 'needs_review' || r.status === 'needs_review_counted') && !r.isDeleted;

/** Rows waiting for an answer, newest first. */
export function needsReviewRows<T extends ReviewableRow>(records: readonly T[] | null | undefined): T[] {
  return (records || []).filter(isNeedsReview).sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
}

/** Credits and spends waiting for an answer, newest first; credits are marked type 'credit'. */
export function reviewRowsFrom<I extends ReviewableRow, T extends ReviewableRow>(
  income: readonly I[] | null | undefined,
  spends: readonly T[] | null | undefined,
): Array<(I | T) & { type: string }> {
  const credits = needsReviewRows(income).map((r) => ({ ...r, type: 'credit' }));
  const debits = needsReviewRows(spends).map((r) => ({ ...r, type: 'debit' }));
  return [...credits, ...debits].sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
}

/** What these rows add up to: shown as "on hold", never added to the totals. */
export const heldTotal = (rows: readonly ReviewableRow[]): number =>
  Math.round(rows.reduce((sum, r) => sum + (Math.abs(Number(r.amount)) || 0), 0) * 100) / 100;

/** The question and the two answers, worded for money in or money out. */
export function answerWords(row: Pick<ReviewableRow, 'type'>): { question: string; yes: string; no: string } {
  return isSpend(row)
    ? { question: 'Is this money that left your account?', yes: 'Money out', no: 'Not money out' }
    : { question: 'Is this money you received?', yes: 'Money in', no: 'Not money in' };
}

/** A short label and one plain sentence on why we asked, from the tag the server guessed. */
export function reviewHint(row: Pick<ReviewableRow, 'category' | 'status' | 'type'>): { tag: string; why: string } {
  if (isSpend(row)) {
    return {
      tag: 'Re-checked',
      why: 'We read this older SMS again and it doesn’t look like money that left your account: it may be a reminder or a payment request. It’s left out of your totals until you answer.',
    };
  }
  if (row.status === 'needs_review_counted') {
    return {
      tag: 'Re-checked',
      why: 'We read this older SMS again and aren’t sure it’s money in. It’s left out of your totals until you answer.',
    };
  }
  switch (String(row.category || '').toLowerCase()) {
    case 'emi_loans':
      return {
        tag: 'Loan?',
        why: 'The SMS looks like it’s about a loan. A loan paid into your account is money in; a lender’s notice isn’t.',
      };
    case 'self_transfer':
      return {
        tag: 'Your own money?',
        why: 'It looks like money moving between your own accounts, which isn’t new money in.',
      };
    case 'refund':
    case 'cashback':
      return { tag: 'Refund?', why: 'It looks like a refund or cashback. Check it really reached your account.' };
    default:
      return {
        tag: 'Not sure',
        why: 'We couldn’t tell from the SMS that this money reached your account. Check it before it’s counted.',
      };
  }
}

/** Categories offered when the answer is "money in" (the rest are under More). */
export const MONEY_IN_CATEGORIES = ['money_received', 'salary', 'refund', 'cashback', 'interest', 'investment'];

/** The category to save with a "money in" answer: the one picked, else the server's guess if it counts as income. */
export function categoryForMoneyIn(row: Pick<ReviewableRow, 'category'>, picked?: string | null): string {
  if (picked) return picked;
  const current = String(row.category || '').toLowerCase();
  return MONEY_IN_CATEGORIES.includes(current) ? current : 'money_received';
}

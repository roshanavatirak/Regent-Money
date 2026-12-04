// Server copy of src/services/smsParser.ts (keep identical; sms-parity-cases.json checks both).
// Server-only additions are at the end of the file.

/**
 * What the SMS is about, decided before any tag. Kinds other than account_debit/account_credit
 * name money that is moved rather than earned or spent (see KIND_TAGS in merchantTagRules.ts).
 */
export type SmsKind =
  | 'account_debit'
  | 'account_credit'
  | 'card_spend'
  | 'card_refund'
  | 'card_bill_payment'
  | 'self_transfer'
  | 'cash_withdrawal'
  | 'cash_deposit'
  | 'refund'
  | 'investment_return'
  | 'loan_disbursal'
  | 'emi_debit'
  | 'bank_charge'
  | 'salary';

export const SMS_KINDS: SmsKind[] = [
  'account_debit', 'account_credit', 'card_spend', 'card_refund', 'card_bill_payment', 'self_transfer',
  'cash_withdrawal', 'cash_deposit', 'refund', 'investment_return', 'loan_disbursal', 'emi_debit',
  'bank_charge', 'salary',
];

export interface ParsedTransaction {
  amount: number;
  type: 'debit' | 'credit';
  kind: SmsKind;
  /** 0.05–0.99: how sure the parser is that this is a real movement on the user's account. */
  confidence: number;
  merchant: string;
  accountSuffix: string;
  bankName: string;
  isSalary: boolean;
  availableBalance?: number;
  referenceId?: string;
  /** Set only when the suffix is a debit card (e.g. "Kotak Debit Card XX1479"). */
  isDebitCard?: boolean;
  /**
   * The most stable way to recognise who the money went to or came from, even when the bank
   * prints their name differently each time: "vpa:rohit.c@okaxis" or "acct:4821".
   */
  counterpartyKey?: string;
}

// Counterparty key, kept identical in src/services/smsParser.ts and android SmsParser.kt.
// The whole UPI handle, not just the part before "@": two people can both be "rohit".
const VPA_HANDLE_TO = /\bto\s+(?:vpa\s+)?([a-z0-9][a-z0-9._-]{1,40}@[a-z0-9-]{2,}(?:\.[a-z0-9-]+)*)/i;
const VPA_HANDLE_FROM = /\b(?:from|by)\s+(?:vpa\s+)?([a-z0-9][a-z0-9._-]{1,40}@[a-z0-9-]{2,}(?:\.[a-z0-9-]+)*)/i;
const TO_ACCOUNT_KEY = /\bto\s+(?:a\/c|acct|account|ac)\s*(?:no\.?\s*)?[x*.]*(\d{3,18})\b/i;
const FROM_ACCOUNT_KEY = /\bfrom\s+(?:a\/c|acct|account|ac)\s*(?:no\.?\s*)?[x*.]*(\d{3,18})\b/i;

/**
 * "vpa:<handle>" when the SMS names a UPI ID, else "acct:<last 4>" for the other side's
 * account, else undefined. Never the user's own account.
 */
export function extractCounterpartyKey(clean: string, type: 'debit' | 'credit', ownSuffix: string): string | undefined {
  const vpa = clean.match(type === 'debit' ? VPA_HANDLE_TO : VPA_HANDLE_FROM);
  if (vpa) return `vpa:${vpa[1].toLowerCase()}`;
  const acct = clean.match(type === 'debit' ? TO_ACCOUNT_KEY : FROM_ACCOUNT_KEY);
  if (acct) {
    const last4 = acct[1].slice(-4);
    const own = (ownSuffix || '').replace(/\D/g, '').slice(-4);
    if (last4 !== own) return `acct:${last4}`;
  }
  return undefined;
}

// OTP rule, kept identical in src/services/smsParser.ts and android SmsParser.kt.
const OTP_FUTURE_TX = /\bwill\s*be\s*(?:debited|credited|refunded)\b/g;
const OTP_COMPLETED_TX = /\b(?:debited|credited|withdrawn|deposited|refunded|spent)\b/;
const OTP_DISCLAIMER = /\b(?:never|do\s*not|don't|not\s*to|will\s*never)\s+(?:share|disclose|tell|ask|asks|call)\b[^.]*/g;
const OTP_PHRASE = /\b(?:is\s*your\s*otp|your\s*otp\s*is|use\s*otp|enter\s*otp|otp\s*to\s*verify|otp\s*for|secret\s*(?:otp|code)|verification\s*code\s*is|is\s*the\s*verification\s*code|one\s*time\s*password\s*is)\b/;
const OTP_CODE_AFTER = /\b(?:otp|one\s*time\s*password|verification\s*code|security\s*code|authentication\s*code)\b[^.]{0,30}?\b\d{4,8}\b/;
const OTP_CODE_BEFORE = /\b\d{4,8}\b[^.]{0,20}?\b(?:otp|one\s*time\s*password|verification\s*code)\b/;

/**
 * True when the SMS carries a one-time password. A completed debit/credit alert that only
 * warns "never share your OTP" is not an OTP; a bank OTP mentioning "txn of Rs 500" is.
 */
export function isOtpMessage(body: string): boolean {
  if (!body) return false;
  const lower = body.replace(/\s+/g, ' ').trim().toLowerCase().replace(OTP_FUTURE_TX, ' ');
  if (OTP_COMPLETED_TX.test(lower)) return false;
  const text = lower.replace(OTP_DISCLAIMER, ' ');
  return OTP_PHRASE.test(text) || OTP_CODE_AFTER.test(text) || OTP_CODE_BEFORE.test(text);
}

// Notices that are not money moving in or out of the user's bank account, kept identical in
// src/services/smsParser.ts and android SmsParser.kt. See docs/plans/sms-parser-hardening.md.
// A card issuer or lender confirming a repayment: the bank debit that paid it is the real
// movement, and the "received"/"credited" wording here must never become income.
const LIABILITY = /\b(?:credit\s*card|card\s*(?:account|a\/c)|loan|emi|outstanding|pay\s*later|bnpl|limit)\b/;
const REPAYMENT_RECEIVED = /\b(?:re)?payment\s+(?:of\s+)?(?:(?:rs\.?|inr|₹)\s*)?[\d,]*(?:\.\d+)?\s*(?:has\s+been\s+|is\s+|was\s+)?received\b/;
const RECEIVED_YOUR_PAYMENT = /\b(?:received|receipt\s+of)\s+(?:your\s+|the\s+)?(?:emi\s+|loan\s+|card\s+|bill\s+)?(?:re)?payment\b/;
const PAYMENT_CREDITED_TO_CARD = /\b(?:re)?payment\b.*\bcredited\s+(?:to|in|into)\s+(?:your\s+)?(?:[a-z]+\s+){0,3}?(?:credit\s*)?card\b/;
const THANKS_FOR_PAYMENT = /\bthank\s*(?:you|s)\s+for\s+(?:your\s+|the\s+)?(?:re)?payment\b/;
const BANK_ACCOUNT_CREDIT = /\b(?:credited\s+(?:to|in|into)\s+(?:your\s+)?(?:bank\s+|savings\s+)?(?:a\/c|acct|account|ac)\b|(?:in|to|into)\s+your\s+(?:bank\s+|savings\s+)?(?:a\/c|acct|account)\b)/;
// Collect requests ask for money; nothing has moved yet
const COLLECT_REQUEST = /\b(?:collect\s+request|(?:has\s+)?requested\s+(?:money|a\s+payment|payment|rs|inr)|money\s+request|payment\s+request)/;
// Due reminders and statements carry an amount but are not a transaction
const DUE_NOTICE = /\b(?:is\s+due|due\s+(?:on|by|date)|min(?:imum)?\s*(?:amount\s*)?due|total\s*(?:amount\s*)?due|amount\s+due|overdue|statement\s+(?:for|of|is|has)|bill\s+(?:is\s+|has\s+been\s+)?generated|payment\s+reminder)/;
const COMPLETED_MOVE = /\b(?:debited|credited|deducted|spent|withdrawn|deposited|charged|transferred|used\s+(?:at|for|on)|done\s+(?:at|on|for)|purchase|txn\s+(?:of|at)|transaction\s+(?:of|at))\b/;
const CHEQUE_RETURNED = /\b(?:cheque|chq)\b.*\b(?:returned|dishono(?:u)?red|unpaid)\b/;
// The user's own account, named as where the money landed or left: "credited to A/c XX5039"
const CREDITED_TO_ACCOUNT = /\bcredited\s+(?:to|in|into)\s+(?:your\s+)?(?:a\/c|acct|account|ac)\.?\s*(?:no\.?\s*)?[x*.]*(\d{3,18})\b/i;
const DEBITED_FROM_ACCOUNT = /\bdebited\s+from\s+(?:your\s+)?(?:a\/c|acct|account|ac)\.?\s*(?:no\.?\s*)?[x*.]*(\d{3,18})\b/i;

const DEBITED_WORD = /\bdebited\b/;
const RECEIVED_OR_CREDITED = /\b(?:received|credited)\b/;
const CASHBACK_WORD = /\b(?:cashback|reward|rewards)\b/;
// A cheque-return or similar charge: "Charges Rs 236 debited"
const CHARGE_AMOUNT = /\b(?:charges?|penalty|fee)\s*(?:of\s*)?(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;

export type SenderType = 'lender' | 'card_issuer' | 'other';
// Lenders, BNPL and card-only issuers. Their messages are about what the user owes, so a
// "received"/"credited" from them is a repayment, never money into a bank account.
const LENDER_SENDER = /(?:LAZYP|LZYPAY|SIMPL|BAJAJ|BAJFIN|KREDIT|KRDTBE|MONEYV|MNYVW|HOMECR|TATACAP|HDBFS|KISSHT|ZESTMN|CASHE|DMIFIN)/;
const CARD_ISSUER_SENDER = /(?:SBICRD|SBICARD|ONECRD|ONECARD|UNICRD|UNICARD|AMEX)/;

/** Who sent the SMS, from its DLT header ("VM-BAJAJF" → lender). */
export function senderType(sender: string): SenderType {
  const core = (sender || '').toUpperCase().replace(/^[A-Z]{2}-/, '').replace(/[^A-Z0-9]/g, '');
  if (LENDER_SENDER.test(core)) return 'lender';
  if (CARD_ISSUER_SENDER.test(core)) return 'card_issuer';
  return 'other';
}

/**
 * Why a money-looking SMS is not a transaction on the user's account, or null when it may be one.
 * `lower` is the collapsed, lower-cased message.
 */
export function nonTransactionReason(lower: string, fromSender: SenderType = 'other'): string | null {
  const owedTo = fromSender !== 'other';
  if (
    (LIABILITY.test(lower) || owedTo) &&
    !REVERSAL.test(lower) &&
    !CASHBACK_WORD.test(lower) &&
    !DEBITED_WORD.test(lower) &&
    !BANK_ACCOUNT_CREDIT.test(lower) &&
    (REPAYMENT_RECEIVED.test(lower) ||
      RECEIVED_YOUR_PAYMENT.test(lower) ||
      PAYMENT_CREDITED_TO_CARD.test(lower) ||
      THANKS_FOR_PAYMENT.test(lower) ||
      (owedTo && RECEIVED_OR_CREDITED.test(lower)))
  ) {
    return 'repayment_ack';
  }
  if (COLLECT_REQUEST.test(lower) && !/\b(?:debited|credited|deducted)\b/.test(lower)) return 'collect_request';
  if (DUE_NOTICE.test(lower) && !COMPLETED_MOVE.test(lower)) return 'due_notice';
  if (CHEQUE_RETURNED.test(lower)) return 'cheque_returned';
  return null;
}

// Kind rules, kept identical in src/services/smsParser.ts and android SmsParser.kt
const KIND_CASH_WITHDRAWAL = /\b(?:atm\s*(?:wdl|withdrawal|txn|cash)|cash\s*(?:wdl|withdrawal|withdrawn)|withdrawn\b[^.]{0,40}\batm|at\s+atm)\b/;
const KIND_CARD_BILL = /\btowards\s+(?:[a-z0-9]+\s+){0,4}credit\s*card\b|\bcredit\s*card\s+(?:(?:ending|no\.?)\s+)?(?:[x*]*\d+\s+)?(?:bill\s+)?payment\b/;
const KIND_SELF = /\(\s*self\s*\)|\bself\s*(?:transfer|trf|tfr)\b|\b(?:to|from)\s+own\s+(?:a\/c|acct|account|acc)\b|\btransfer(?:red)?\s+(?:to|from)\s+self\b/;
const KIND_EMI = /\b(?:emi\s+(?:for|of|towards|debited|deducted|paid|amount)|towards\s+(?:your\s+)?(?:loan|emi)|nach|ach\s*(?:dr|debit)|ecs|loan\s+(?:a\/c|account|repayment|emi)|instal+ment)\b/;
const KIND_BANK_CHARGE = /\b(?:sms|annual|maintenance|min(?:imum)?\s*bal(?:ance)?|non[-\s]?maintenance|amc|cheque\s*return|ecs\s*return|nach\s*return|penal)\s*(?:alert\s*)?(?:charges?|fee|penalty)\b/;
const KIND_CASH_DEPOSIT = /\b(?:cash\s*dep(?:osit(?:ed)?)?|deposited\s+(?:in|by|as)\s+cash|by\s+cash)\b/;
const KIND_INVESTMENT_RETURN = /\b(?:fd|rd|fixed\s+deposit|recurring\s+deposit|term\s+deposit)\b[^.]{0,40}\b(?:matur\w*|closed|closure)|\bmaturity\s+proceeds\b|\bredemption\b|\bredeemed\b/;
const KIND_LOAN_DISBURSAL = /\bloan\b[^.]{0,40}\b(?:disburs\w*|credited)\b|\bdisburs(?:ed|al|ement)\b/;

/** What the message is about. `lower` is the collapsed, lower-cased message. */
function classifyKind(
  lower: string,
  type: 'debit' | 'credit',
  onCreditCard: boolean,
  isSalary: boolean,
  isCharge: boolean,
): SmsKind {
  if (type === 'debit') {
    if (isCharge) return 'bank_charge';
    if (KIND_CASH_WITHDRAWAL.test(lower)) return 'cash_withdrawal';
    if (KIND_CARD_BILL.test(lower)) return 'card_bill_payment';
    if (onCreditCard) return 'card_spend';
    if (KIND_SELF.test(lower)) return 'self_transfer';
    if (KIND_EMI.test(lower)) return 'emi_debit';
    if (KIND_BANK_CHARGE.test(lower)) return 'bank_charge';
    return 'account_debit';
  }
  if (REVERSAL.test(lower)) return onCreditCard ? 'card_refund' : 'refund';
  if (KIND_SELF.test(lower)) return 'self_transfer';
  if (KIND_CASH_DEPOSIT.test(lower)) return 'cash_deposit';
  if (KIND_INVESTMENT_RETURN.test(lower)) return 'investment_return';
  if (KIND_LOAN_DISBURSAL.test(lower)) return 'loan_disbursal';
  if (isSalary) return 'salary';
  if (onCreditCard) return 'card_refund';
  return 'account_credit';
}

/**
 * How sure the parser is, in whole points so every engine gets the same number. A specific kind
 * starts higher than a plain debit/credit; each missing piece of evidence lowers it.
 */
function scoreConfidence(f: {
  kind: SmsKind;
  type: 'debit' | 'credit';
  strongVerb: boolean;
  mixedVerbs: boolean;
  accountSuffix: string;
  merchantFallback: boolean;
  senderKnown: boolean;
  hasReference: boolean;
  fromSender: SenderType;
}): number {
  let points = f.kind === 'account_debit' || f.kind === 'account_credit' ? 80 : 90;
  if (!f.strongVerb) points -= 10;
  if (f.mixedVerbs) points -= 5;
  if (f.accountSuffix === 'XXXX') points -= 15;
  if (f.merchantFallback) points -= 10;
  if (!f.senderKnown) points -= 15;
  if (f.hasReference) points += 5;
  // Money "in" from a lender or card issuer is rarely money in a bank account
  if (f.type === 'credit' && f.fromSender !== 'other' && f.kind === 'account_credit') points -= 30;
  return Math.min(99, Math.max(5, points)) / 100;
}

const STRONG_CREDIT = /\b(?:credited|received|deposited|refunded)\b/;
const STRONG_DEBIT = /\b(?:debited|withdrawn|spent|deducted|sent|paid|charged|auto-debited)\b/;
const REVERSAL = /\b(?:refund|refunded|reversed|reversal)\b/;
const VPA_TO = /\bto\s+(?:vpa\s+)?([a-z0-9][a-z0-9._-]{1,40})@[a-z0-9.-]{2,}/i;
const VPA_FROM = /\b(?:from|by)\s+(?:vpa\s+)?([a-z0-9][a-z0-9._-]{1,40})@[a-z0-9.-]{2,}/i;
const PAYEE_CREDITED = /;\s*([A-Za-z][A-Za-z0-9\s&.*-]{1,40}?)\s+credited\b/i;
// Axis and others: "UPI/P2M/629349184814/UBER INDIA Not you?" - the payee follows the reference
const UPI_PATH_PAYEE = /\bupi\/(?:p2[am]|dr|cr)\/\d{9,14}\/([A-Za-z][A-Za-z0-9 &.-]{1,38}?)(?=\/|\s+not\b|\s+if\b|\s+ref\b|\.\s|\.?\s*$)/i;
// Bare 12-digit UPI RRN: "UPI:432198765432", "(UPI 433398765432)"
const UPI_RRN = /\bupi\s*[:\-]?\s*(\d{12})\b/i;
const TO_ACCOUNT =/\bto\s+(?:a\/c|acct|account|ac)\s*(?:no\.?\s*)?[x*.]*(\d{3,18})\b/i;
const ON_MERCHANT =/\bon\s+([A-Za-z][A-Za-z0-9\s&*-]{1,40}?)(?=\s*[.,;]|\s+on\b|\s+avl|\s+avail|\s+if\b|$)/i;

const firstIndex = (rx: RegExp, text: string): number => {
  const m = rx.exec(text);
  return m ? m.index : -1;
};

/** Cleans a merchant candidate, or returns null for dates, amounts, payment rails and account words. */
function usableMerchant(raw: string): string | null {
  const r = raw.trim().replace(/^(?:mr|mrs|ms|dr)\.?\s+/i, '');
  if (
    r.length < 2 ||
    /^\d{1,2}:\d{2}/.test(r) ||
    /^\d{1,2}[-/.]\d{1,2}/.test(r) ||
    /^(?:rs\.?|inr|₹)?\s*[\d,]+(?:\.\d+)?$/i.test(r) ||
    /^(?:rs\.?|inr|₹)(?:[\s\d.]|$)/i.test(r) ||
    /^(?:neft|imps|rtgs|upi|nach|ach|vpa)$/i.test(r) ||
    /^vpa\b/i.test(r) ||
    /^(?:kotak\s*bank|sbi|hdfc|icici|axis|pnb|a\/c|account)$/i.test(r) ||
    /\b(?:card|bank|a\/c|acct|account)\b/i.test(r)
  ) {
    return null;
  }
  return r;
}

/**
 * Highly resilient, production-grade semantic financial SMS parser.
 * Addresses critical real-world edge cases:
 * 1. "Credit Card" spends classified as DEBIT (not false credit).
 * 2. Balance vs. Amount disambiguation (ignores "Avl Bal Rs X" before the debit/credit).
 * 3. Future, conditional, and promised transactions ("will be credited") are filtered.
 * 4. Failed, declined, bounced, and reversed transactions are filtered.
 * 5. Time expressions ("debited at 10:00 AM") are excluded from merchant names.
 * 6. Word-boundary bank detection (prevents false matches like "reply YES" -> Yes Bank).
 * 7. Supports bare colon amounts ("debited: 500.00").
 */
export const parseSMS = (sender: string, body: string): ParsedTransaction | null => {
  if (!body) return null;

  const clean = body.replace(/\s+/g, ' ').trim();
  const lower = clean.toLowerCase();

  // 1. Exclude future, scheduled, or reversed transactions
  if (
    /\b(?:will be credited|will be debited|will be refunded|will be initiated|will be reversed|is scheduled|request has been placed|subject to clearing|declined|failed|unsuccessful|bounced|rejected|cancelled|canceled)\b/i.test(
      lower,
    )
  ) {
    return null;
  }

  // 2. Exclude OTP messages and marketing spam
  if (isOtpMessage(clean)) {
    return null;
  }
  if (/\b(?:pre-approved\s*loan|apply\s*now|claim\s*your\s*reward|congratulations!?\s*you\s*are\s*eligible)\b/i.test(lower)) {
    return null;
  }
  // Repayment thank-yous, collect requests, due reminders, statements, returned cheques.
  // A returned cheque is still a real debit when the bank charged for it: only the charge counts.
  const fromSender = senderType(sender);
  const ignoreReason = nonTransactionReason(lower, fromSender);
  const chargeMatch = ignoreReason === 'cheque_returned' ? clean.match(CHARGE_AMOUNT) : null;
  const charge = chargeMatch ? parseFloat(chargeMatch[1].replace(/,/g, '')) : NaN;
  const isCharge = charge > 0;
  if (ignoreReason && !isCharge) {
    return null;
  }

  // 3. Detect Transaction Type (Debit vs Credit)
  // Mask 'credit card' / 'debit card' so "credit card" does not falsely trigger credit type
  const textWithoutCard = lower.replace(/\b(?:credit|debit)\s*card\b/g, 'card');
  let type: 'debit' | 'credit' | null = null;

  // Strong verbs decide first. When both appear, the earlier one describes the user's account:
  // "Acct XX6090 debited for Rs 89; NETFLIX credited" is a debit. Refunds/reversals are credits.
  const creditAt = firstIndex(STRONG_CREDIT, textWithoutCard);
  const debitAt = firstIndex(STRONG_DEBIT, textWithoutCard);
  const strongVerb = isCharge || creditAt !== -1 || debitAt !== -1;
  const mixedVerbs = creditAt !== -1 && debitAt !== -1;
  if (isCharge) {
    type = 'debit';
  } else if (creditAt !== -1 && REVERSAL.test(textWithoutCard)) {
    type = 'credit';
  } else if (creditAt !== -1 && debitAt !== -1) {
    type = debitAt < creditAt ? 'debit' : 'credit';
  } else if (creditAt !== -1) {
    type = 'credit';
  } else if (debitAt !== -1) {
    type = 'debit';
  } else if (
    /\b(?:credited|received|refunded|deposited|transferred\s*from|trf\s*from|\bcr\b|inward\s*remittance|cashback\s*received|money\s*received|added\s*to\s*(?:your\s*)?(?:a\/c|account))\b/i.test(
      textWithoutCard,
    )
  ) {
    type = 'credit';
  } else if (
    /\b(?:debited|debit|sent|paid|spent|withdrawn|used\s*for|used\s*at|purchase\s*of|transferred\s*to|trf\s*to|\bdr\b|txn\s*of|transaction\s*of|transaction\s*on|txn\s*on|done\s*at|done\s*on|done\s*for|charged|payment\s*of|payment\s*to|vpa\s*debited|deducted|auto-debit|auto-debited|money\s*sent)\b/i.test(
      textWithoutCard,
    )
  ) {
    type = 'debit';
  }

  // If no debit or credit action detected, not a completed financial transaction SMS
  if (!type) {
    return null;
  }

  // 3.5. Extract Authoritative Available / Closing Balance if explicitly mentioned in SMS
  let availableBalance: number | undefined;
  const balanceRx = /(?:avl\s*bal(?:ance)?|available\s*balance|avail\s*bal|clear\s*bal|total\s*bal|closing\s*bal|ledger\s*bal|\bbal(?:ance)?\s*(?:is)?)(?:\s*(?:in|of|for)\s+(?:your\s+)?(?:a\/c|acct|account|ac)\.?\s*(?:no\.?\s*)?[xX*.]*\d+\s*(?:is)?)?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i;
  const balMatch = clean.match(balanceRx);
  if (balMatch && balMatch[1]) {
    const parsedBal = parseFloat(balMatch[1].replace(/,/g, ''));
    if (!isNaN(parsedBal) && parsedBal >= 0) {
      availableBalance = parsedBal;
    }
  }

  // 4. Extract Amount. Balances, limits and amounts due are masked first: each figure has a role,
  // and only the transaction amount may be picked ("Total due Rs 8,000" is never the spend).
  const maskedForBalance = clean.replace(
    /(?:avl\s*bal|available\s*balance|avail\s*bal|bal|balance|clear\s*bal|total\s*bal|closing\s*bal|ledger\s*bal|limit|min(?:imum)?\s*(?:amount\s*)?due|total\s*(?:amount\s*)?due|amount\s*due|outstanding)(?:\s*(?:in|of|for)\s+(?:your\s+)?(?:a\/c|acct|account|ac)\.?\s*(?:no\.?\s*)?[xX*.]*\d+\s*(?:is)?)?[:\s]*(?:rs\.?|inr|₹)?\s*[\d,]+(?:\.\d{1,2})?/gi,
    '[BALANCE_MASK]',
  );

  let amount: number | null = null;
  let amountMatchIndex: number = -1;

  const amountRegexes = [
    // Preceded by verb: e.g. "debited by Rs 500", "was used for Rs 2,500.00", "debited: 500.00", "deducted Rs 200"
    /(?:debited|credited|paid|sent|withdrawn|spent|used\s*for|charge|towards|payment\s*of|txn\s*of|transaction\s*of|deducted)\s*(?:by|for|with|of)?\s*[:\-\s]*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    // Explicit currency symbol followed by number
    /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
    // Verb with colon and number without currency
    /(?:debited|credited|deducted)\s*[:\-\s]+([\d,]+(?:\.\d{1,2})?)/i,
    // Suffix currency e.g. "500.00 INR"
    /([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|₹)/i,
  ];

  if (isCharge) amount = charge;
  for (const rx of isCharge ? [] : amountRegexes) {
    const match = maskedForBalance.match(rx);
    if (match && match[1]) {
      const parsedVal = parseFloat(match[1].replace(/,/g, ''));
      if (!isNaN(parsedVal) && parsedVal > 0) {
        amount = parsedVal;
        amountMatchIndex = match.index !== undefined ? match.index : -1;
        break;
      }
    }
  }

  if (!amount) {
    return null;
  }

  // 5. Extract Account Number / Suffix
  // Matches: "A/C X4020", "Debit Card X6090", "A/C **9876", "Card ending with 4567", "A/c ...4020", "AC 5039"
  // Money paid into a credit card belongs to the card, not the account it came from
  // An account named as where the money landed or left is the user's own ("Your FD A/c XX9911
  // matured. Rs 1,05,230 credited to A/c XX5039" belongs to XX5039)
  const preferCard = type === 'credit' && CREDIT_CARD_HINT.test(clean);
  const ownAccount = preferCard ? null : clean.match(type === 'credit' ? CREDITED_TO_ACCOUNT : DEBITED_FROM_ACCOUNT);
  const accountSuffix = ownAccount ? ownAccount[1].slice(-4) : extractAccountSuffix(clean, preferCard);

  // 6. Extract Merchant / Beneficiary / Counterparty
  let merchant = '';
  // Lookahead boundary stops before trailing references, dates, URLs, or support info
  const boundaryLookahead =
    '(?=(?:[,.]|\\s+from|\\s+to|\\s+ref|\\s+refno|\\s+upi|\\s+on|\\s+dated|\\s+if|\\s+avail|\\s+bal|\\s+not|\\s+has\\b|\\s+was\\b|\\s+credited\\b|\\s+debited\\b|\\s*[-–]|https?:|\\.\\s*|\\binfo:|$))';

  const merchantDebitRegexes = [
    new RegExp(
      `(?:trf\\s*to|transfer\\s*to|transferred\\s*to|paid\\s*to|sent\\s*to|\\bto\\b|\\bat\\b|towards)\\s+([A-Za-z0-9\\s&.*-]{2,40}?)` +
      boundaryLookahead,
      'i',
    ),
  ];

  // Explicit "from" wins over "by", which often precedes the amount or rail ("by Rs.500", "by NEFT")
  const merchantCreditRegexes = [
    new RegExp(
      `(?:transfer\\s*from|trf\\s*from|transferred\\s*from|received\\s*from|\\bfrom\\b)\\s+([A-Za-z0-9\\s&.*-]{2,40}?)` +
      boundaryLookahead,
      'i',
    ),
    new RegExp(`\\bby\\b\\s+([A-Za-z0-9\\s&.*-]{2,40}?)` + boundaryLookahead, 'i'),
  ];

  // A refund/reversal names the original merchant the way a debit does ("refund ... at MYNTRA")
  const isReversal = type === 'credit' && REVERSAL.test(textWithoutCard);
  const candidateRegexes =
    type === 'debit'
      ? merchantDebitRegexes
      : isReversal
        ? [...merchantDebitRegexes, ...merchantCreditRegexes]
        : merchantCreditRegexes;

  // A UPI handle is the most precise counterparty: "to VPA swiggy@icici", "from priya.k@ybl"
  const vpa = clean.match(type === 'debit' ? VPA_TO : VPA_FROM);
  if (vpa) merchant = usableMerchant(vpa[1].replace(/[._-]+/g, ' ')) || '';
  if (!merchant) {
    const upiPath = clean.match(UPI_PATH_PAYEE);
    if (upiPath) merchant = usableMerchant(upiPath[1]) || '';
  }

  // Search scope order:
  // 1. Text AFTER the transaction amount (prevents capturing preamble text like "Reply YES to confirm your subscription")
  // 2. Full text as fallback (for messages where merchant precedes amount, e.g. "Swiggy was paid Rs. 300")
  const searchScopes: string[] = [];
  if (amountMatchIndex !== -1 && amountMatchIndex < clean.length) {
    searchScopes.push(clean.slice(amountMatchIndex));
  }
  searchScopes.push(clean);

  for (const scope of searchScopes) {
    if (merchant) break;
    for (const rx of candidateRegexes) {
      const match = scope.match(rx);
      const usable = match && match[1] ? usableMerchant(match[1]) : null;
      if (usable) {
        merchant = usable;
        break;
      }
    }
    if (merchant) break;
  }

  // Fallbacks for formats without a "to/at/from" phrase
  if (!merchant && type === 'debit') {
    // ICICI: "Acct XX6090 debited for Rs 89.00 on 02-Nov-26; NETFLIX credited"
    const payee = clean.match(PAYEE_CREDITED);
    if (payee) merchant = usableMerchant(payee[1]) || '';
  }
  if (!merchant && type === 'debit') {
    // Card spends: "spent using Card XX6090 on 02-Nov-26 on AMAZON PAY IN."
    const onRx = new RegExp(ON_MERCHANT.source, 'gi');
    let m: RegExpExecArray | null;
    while (!merchant && (m = onRx.exec(clean)) !== null) {
      merchant = usableMerchant(m[1]) || '';
    }
  }

  // Sanitize merchant string
  merchant = sanitizeMerchantName(merchant);
  if ((!merchant || merchant.length < 2) && type === 'debit') {
    // Account-to-account transfer: "to A/c **9988" -> "Transfer XX9988"
    const toAccount = clean.match(TO_ACCOUNT);
    if (toAccount) merchant = `Transfer XX${toAccount[1].slice(-4)}`;
  }
  if (isCharge) merchant = 'Cheque return charges';
  const merchantFallback = !merchant || merchant.length < 2;
  if (merchantFallback) {
    merchant = type === 'debit' ? 'Spends' : 'Credits';
  }

  // 7. Detect Bank Name
  // Priority 1: Authoritative Sender Header (DLT header: e.g. AD-SBIINB, VK-KOTAKB)
  let bankName = detectBankFromSender(sender) || 'Bank';

  // Priority 2: Full text fallback only when sender is unknown/generic
  if (bankName === 'Bank') {
    const cleanUpper = clean.toUpperCase();
    if (cleanUpper.includes('SBI') || cleanUpper.includes('STATE BANK')) {
      bankName = 'SBI';
    } else if (cleanUpper.includes('KOTAK') || cleanUpper.includes('KKBK')) {
      bankName = 'Kotak';
    } else if (cleanUpper.includes('HDFC')) {
      bankName = 'HDFC';
    } else if (cleanUpper.includes('ICICI')) {
      bankName = 'ICICI';
    } else if (cleanUpper.includes('AXIS')) {
      bankName = 'Axis';
    } else if (cleanUpper.includes('PNB') || cleanUpper.includes('PUNJAB')) {
      bankName = 'PNB';
    } else if (cleanUpper.includes('BOB') || cleanUpper.includes('BANK OF BARODA') || cleanUpper.includes('BARODA')) {
      bankName = 'Bank of Baroda';
    } else if (cleanUpper.includes('CANARA') || cleanUpper.includes('CANBNK')) {
      bankName = 'Canara Bank';
    } else if (cleanUpper.includes('UNION BANK') || cleanUpper.includes('UBISMS')) {
      bankName = 'Union Bank';
    } else if (cleanUpper.includes('INDUSIND')) {
      bankName = 'IndusInd';
    } else if (cleanUpper.includes('IDFC')) {
      bankName = 'IDFC First';
    } else if (cleanUpper.includes('PAYTM') || cleanUpper.includes('PPBL')) {
      bankName = 'Paytm Payments Bank';
    } else if (cleanUpper.includes('FEDERAL') || cleanUpper.includes('FEDBNK') || cleanUpper.includes('JUPITER') || cleanUpper.includes('FIMONEY') || cleanUpper.includes('EPICFI')) {
      bankName = 'Federal Bank';
    } else if (cleanUpper.includes('AUBANK') || cleanUpper.includes('AU BANK')) {
      bankName = 'AU Small Finance';
    } else if (cleanUpper.includes('RBL')) {
      bankName = 'RBL Bank';
    } else if (/\b(?:YES\s*BANK|YESBANK)\b/i.test(cleanUpper)) {
      bankName = 'Yes Bank';
    }
  }

  // 7.5 Extract UPI Reference / RRN / Bank Ref Number
  let referenceId: string | undefined;
  const refRx = /(?:upi\s*ref(?:\s*no\.?)?|rrn|ref\s*no\.?|reference(?:\s*no\.?)?|txn\s*(?:id|no)|imps\s*ref)\s*[:\-]?\s*([A-Za-z0-9]{8,22})/i;
  const refMatch = clean.match(refRx) || clean.match(UPI_RRN);
  if (refMatch && refMatch[1]) {
    referenceId = refMatch[1].trim();
  }

  const counterpartyKey = extractCounterpartyKey(clean, type, accountSuffix);

  // 8. Heuristic for Salary credit detection
  const isSalary =
    type === 'credit' &&
    (lower.includes('salary') ||
      lower.includes('employer') ||
      lower.includes('stipend') ||
      merchant.toLowerCase().includes('payroll'));

  // 9. What the message is about, and how sure we are
  const kind = classifyKind(lower, type, CREDIT_CARD_HINT.test(clean), isSalary, isCharge);
  const confidence = scoreConfidence({
    kind,
    type,
    strongVerb,
    mixedVerbs,
    accountSuffix,
    merchantFallback,
    senderKnown: detectBankFromSender(sender) !== null,
    hasReference: !!referenceId,
    fromSender,
  });

  return {
    amount,
    type,
    kind,
    confidence,
    merchant,
    accountSuffix,
    bankName,
    isSalary,
    availableBalance,
    referenceId,
    ...(isDebitCardSuffix(clean, accountSuffix) ? { isDebitCard: true } : {}),
    ...(counterpartyKey ? { counterpartyKey } : {}),
  };
};

/**
 * Normalizes and cleans merchant names:
 * Strips reference codes, URLs, and punctuation while preserving recognizable brands.
 */
function sanitizeMerchantName(name: string): string {
  if (!name) return '';

  let cleaned = name
    .replace(/\b(?:ref|refno|upi\s*ref|upi|rrn|val|info|trf|ft)\b.*$/i, '')
    .replace(/on\s+\d{2}[-/.]\d{2}[-/.]\d{2,4}.*$/i, '')
    .replace(/\s+(?:thru|through|via)\s+.*$/i, '')
    .replace(/[^\w\s\-\*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Well-known brands get one tidy name. Matched at the start of a word, so "Coca Cola" isn't Ola
  // and "Ajio" or "JioMart" keep their own names. Jio/Airtel names are left as written
  // ("Jio Recharge", "Airtel Postpaid") because the words after them decide the tag.
  const lower = cleaned.toLowerCase();
  for (const [rx, brand] of BRAND_NAMES) {
    if (rx.test(lower)) return brand;
  }

  return cleaned;
}

const BRAND_NAMES: [RegExp, string][] = [
  [/\binstamart/, 'Swiggy Instamart'],
  [/\bzomato/, 'Zomato'],
  [/\bswiggy/, 'Swiggy'],
  [/\bblinkit/, 'Blinkit'],
  [/\bzepto/, 'Zepto'],
  [/\buber/, 'Uber'],
  [/\bola(?:\b|cabs|money)/, 'Ola'],
  [/\brapido/, 'Rapido'],
  [/\bnetflix/, 'Netflix'],
  [/\bspotify/, 'Spotify'],
  [/hotstar/, 'Disney+ Hotstar'],
  [/\bamazon/, 'Amazon'],
  [/\bflipkart/, 'Flipkart'],
  [/\bstarbucks/, 'Starbucks'],
];

/**
 * Template fingerprint: the same bank message with a different amount, date, account or
 * reference gets the same key. Lets a user's answer ("this isn't money in") apply to every
 * future SMS of that template. Kept identical in SmsParser.kt (templateKey) and the backend copy.
 */
export function smsTemplateKey(sender: string, body: string): string {
  const who = (sender || '').toUpperCase().replace(/^[A-Z]{2}-/, '').replace(/-[A-Z]$/, '').replace(/[^A-Z0-9]/g, '');
  const skeleton = (body || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' url ')
    .replace(/[a-z0-9._+-]+@[a-z0-9.-]+/g, ' @ ')
    .replace(/[x*]*\d[\dx*,.:\/-]*/g, ' # ')
    .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\b/g, ' mon ')
    .replace(/[^a-z#@ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const text = `${who}|${skeleton}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `tpl_${h.toString(16).padStart(8, '0')}`;
}

/**
 * Authoritatively identifies bank from the SMS sender header (e.g. AD-SBIINB -> SBI, VK-KOTAKB -> Kotak).
 * Prevents false detections where message text mentions another bank (e.g. "paid to SBI Life Insurance").
 */
export function detectBankFromSender(sender: string): string | null {
  if (!sender) return null;
  const clean = sender.toUpperCase().replace(/^[A-Z]{2}-/i, '').replace(/[^A-Z0-9]/g, '');
  if (clean.includes('SBI') || clean.includes('SBIN')) return 'SBI';
  if (clean.includes('KOTAK') || clean.includes('KKBK') || clean.includes('KMBLTD')) return 'Kotak';
  if (clean.includes('HDFC')) return 'HDFC';
  if (clean.includes('ICICI')) return 'ICICI';
  if (clean.includes('AXIS') || clean.includes('UTIB')) return 'Axis';
  if (clean.includes('PNB') || clean.includes('PUNB')) return 'PNB';
  if (clean.includes('BOB') || clean.includes('BARB')) return 'Bank of Baroda';
  if (clean.includes('CANARA') || clean.includes('CNRB') || clean.includes('CANBNK')) return 'Canara Bank';
  if (clean.includes('UNION') || clean.includes('UBIN') || clean.includes('UBISMS')) return 'Union Bank';
  if (clean.includes('INDUS') || clean.includes('INDB')) return 'IndusInd';
  if (clean.includes('IDFC')) return 'IDFC First';
  if (clean.includes('PAYTM') || clean.includes('PPBL')) return 'Paytm Payments Bank';
  if (clean.includes('FEDERAL') || clean.includes('FEDBNK') || clean.includes('JUPITER') || clean.includes('FIMONEY') || clean.includes('EPICFI')) return 'Federal Bank';
  if (clean.includes('AUBANK') || clean.includes('AU BANK')) return 'AU Small Finance';
  if (clean.includes('RBL') || clean.includes('RATN')) return 'RBL Bank';
  if (clean.includes('YESB') || clean.includes('YESBNK')) return 'Yes Bank';
  if (clean.includes('BOI') || clean.includes('BOIND') || clean.includes('BKID')) return 'Bank of India';
  if (clean.includes('UCOBNK') || clean.includes('UCBA')) return 'UCO Bank';
  if (clean.includes('IOB')) return 'Indian Overseas Bank';
  if (clean.includes('CENTBK') || clean.includes('CBIN')) return 'Central Bank of India';
  if (clean.includes('INDIBK') || clean.includes('IDIB')) return 'Indian Bank';
  return null;
}

// A card suffix ("Debit Card XX1479", "Card x1234") on a bank-account alert, not a credit card
const CARD_SUFFIX = /\bcard\b[^0-9]{0,25}?[xX*.]*(\d{3,18})\b/gi;
const CREDIT_CARD_HINT = /\b(?:credit\s*card|avl\s*limit|avail(?:able)?\s*(?:credit\s*)?limit|sbi\s*card|outstanding|total\s*due|min(?:imum)?\s*due)\b/i;
const DEBIT_CARD_HINT = /\b(?:debit\s*card|bal(?:ance)?)\b/i;

/** True when the SMS suffix belongs to a debit card rather than a bank account or credit card. */
export function isDebitCardSuffix(cleanText: string, suffix: string): boolean {
  if (!suffix || suffix === 'XXXX') return false;
  if (CREDIT_CARD_HINT.test(cleanText) || !DEBIT_CARD_HINT.test(cleanText)) return false;
  const rx = new RegExp(CARD_SUFFIX.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = rx.exec(cleanText)) !== null) {
    if (m[1].slice(-4) === suffix) return true;
  }
  return false;
}

/**
 * Extracts account or card suffix with strict word boundaries and digit groups.
 * Prioritizes bank account numbers (a/c, acct, account) over card numbers, except when
 * preferCard is set (a payment into a credit card), where the card number wins.
 * Within each category, prioritizes masked patterns (e.g. X6090, **1234, ...4020).
 */
export function extractAccountSuffix(cleanText: string, preferCard = false): string {
  const rx = /\b(?:(a\/c|acct|account|ac)|(card))\b[^0-9]{0,25}?([xX*.]*)(\d{3,18})\b/gi;
  const candidates: Array<{ suffix: string; hasMask: boolean; isAccount: boolean }> = [];
  let m: RegExpExecArray | null;
  while ((m = rx.exec(cleanText)) !== null) {
    const isAccount = Boolean(m[1]);
    const mask = m[3] || '';
    const digits = m[4];
    candidates.push({
      suffix: digits.slice(-4),
      hasMask: mask.length > 0,
      isAccount,
    });
  }

  // Also check pattern where suffix precedes debited/credited: "XX1234 debited"
  if (candidates.length === 0) {
    const rxPre = /\b([xX*.]*)(\d{4,18})\s*(?:debited|credited|-credited|-debited)\b/gi;
    while ((m = rxPre.exec(cleanText)) !== null) {
      candidates.push({
        suffix: m[2].slice(-4),
        hasMask: (m[1] || '').length > 0,
        isAccount: true,
      });
    }
  }

  if (candidates.length === 0) return 'XXXX';

  // "Payment received on your Credit Card XX1234 from A/c XX5039": the card is the account
  if (preferCard) {
    const cards = candidates.filter((c) => !c.isAccount);
    if (cards.length > 0) return (cards.find((c) => c.hasMask) || cards[0]).suffix;
  }

  // Bank account numbers (a/c, acct, account) take precedence over card numbers
  const accountCandidates = candidates.filter((c) => c.isAccount);
  if (accountCandidates.length > 0) {
    const masked = accountCandidates.find((c) => c.hasMask);
    return masked ? masked.suffix : accountCandidates[0].suffix;
  }

  const cardCandidates = candidates.filter((c) => !c.isAccount);
  if (cardCandidates.length > 0) {
    const masked = cardCandidates.find((c) => c.hasMask);
    return masked ? masked.suffix : cardCandidates[0].suffix;
  }

  return candidates[0].suffix;
}

// Mirrors DEFAULT_BANK_SENDERS in the Android SmsReceiver.
const KNOWN_BANK_SENDER_IDS = new Set([
  'HDFCBK', 'HDFCBN', 'HDFCLT', 'HDFCAL', 'HDFCCC', 'HDFCSM',
  'SBIPSG', 'SBIBNK', 'SBIUPI', 'SBIINB', 'ATMSBI', 'SBISMS', 'CBSSBI',
  'ICICIB', 'ICICIT', 'ICICIS', 'ICICAC', 'ICICIC',
  'AXISBK', 'AXISBC', 'AXISIN', 'AXISAL', 'AXISMS',
  'KOTAKB', 'KOTAKS', 'KOTAKN', 'KMBLTD',
  'BOBTXN', 'BOBSMS', 'BOBALT', 'BARB',
  'PNBSMS', 'PNBALT', 'PUNBNK', 'PNBTXN',
  'CNRBK', 'CANBNK', 'CANARA', 'CNRSMS',
  'UBININ', 'UBISMS', 'UNIONB',
  'IDFCFB', 'IDFCBK', 'IDFCBN',
  'INDBNK', 'INDUSB', 'INDUSI',
  'YESBNK', 'YESB', 'YESALT',
  'FEDBNK', 'FEDRAL', 'INDIBK', 'INDIAN',
  'BOIND', 'BOISMS', 'BOIALT', 'CBIN', 'CENTBK',
  'IOBCHN', 'IOBBNK', 'UCOBNK', 'RBLBNK', 'RBLSMS',
  'PAYTM', 'PAYTMB', 'AIRTEL', 'AIRBNK',
]);

/**
 * True only for bank DLT headers: a known default sender ID, a recognised bank header,
 * or one of the user's configured sender tags. Phone-number senders (personal SMS) never pass.
 */
export function isBankSmsSender(sender: string, configuredSenderIds: (string | null | undefined)[] = []): boolean {
  if (!sender) return false;
  const upper = sender.toUpperCase().trim();
  if (/^\+?[\d\s-]+$/.test(upper)) return false;

  // "AX-HDFCBK" / "VM-HDFCBK-S" -> "HDFCBK"
  const parts = upper.split('-');
  const core = (parts.length >= 2 ? parts[1] : parts[0]).replace(/[^A-Z0-9]/g, '');
  if (KNOWN_BANK_SENDER_IDS.has(core) || detectBankFromSender(sender)) return true;

  return configuredSenderIds.some((ids) => {
    const tags = (ids || '')
      .split(/[,;\s]+/)
      .map((t) => t.replace(/[^A-Za-z0-9]/g, '').toUpperCase())
      .filter((t) => t.length >= 3);
    return tags.some((tag) => core === tag || core.includes(tag));
  });
}

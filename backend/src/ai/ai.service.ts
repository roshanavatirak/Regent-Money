import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service';
import { redactFinancialPii } from './pii-redaction';

/** Give up on an AI provider after this long and try the next one. */
export const PROVIDER_TIMEOUT_MS = 8000;
/** After a provider says "too many requests" or fails on its side, skip it for this long. */
export const PROVIDER_COOLDOWN_MS = 60_000;
/** Reading a statement or screenshot takes longer than a chat answer: wait this long per AI. */
export const SCAN_STEP_TIMEOUT_MS = 30_000;
/**
 * All the AIs together must answer within this, so the phone is still waiting when the result
 * comes back (it gives up after 60 s on a screenshot and 120 s on a statement).
 */
export const SCAN_IMAGE_BUDGET_MS = 50_000;
export const SCAN_STATEMENT_BUDGET_MS = 110_000;
/** With less time than this left, the next AI isn't tried. */
export const MIN_SCAN_STEP_MS = 5_000;
/**
 * Time kept back for Groq while the Gemini keys are tried, so a slow Gemini can't use up the
 * whole budget before the only AI that runs elsewhere gets a turn.
 */
export const SCAN_GROQ_RESERVE_MS = 15_000;
/**
 * Most output tokens a Groq vision scan asks for (override with GROQ_SCAN_VISION_MAX_TOKENS).
 * Without a cap Groq assumes a large answer and refuses it on the 1000 tokens-per-minute tier.
 */
export const DEFAULT_GROQ_SCAN_VISION_MAX_TOKENS = 1000;
/** Shown when every AI was busy or down, so the user isn't told their clear image was blurry. */
export const SCAN_BUSY_IMAGE_MESSAGE =
  "Our scanner is busy right now and couldn't read this screenshot. Please try again in a minute.";
export const SCAN_BUSY_STATEMENT_MESSAGE =
  "Our scanner is busy right now and couldn't read this statement. Please try again in a minute.";
/** Groq models used for scans when both Gemini keys fail (override with GROQ_SCAN_TEXT_MODEL / GROQ_SCAN_VISION_MODEL). */
export const DEFAULT_GROQ_SCAN_TEXT_MODEL = 'openai/gpt-oss-120b';
export const DEFAULT_GROQ_SCAN_VISION_MODEL = 'qwen/qwen3.8-27b';
/** Default questions per user per day (override with AI_DAILY_LIMIT). */
export const DEFAULT_AI_DAILY_LIMIT = 40;
/** Default statement / screenshot scans per user per day (override with AI_DAILY_SCAN_LIMIT). */
export const DEFAULT_AI_DAILY_SCAN_LIMIT = 20;
/** Default voice entries per user per day (override with AI_DAILY_VOICE_LIMIT). */
export const DEFAULT_AI_DAILY_VOICE_LIMIT = 40;
/** What one chat request may carry, whatever the phone sends. */
export const MAX_QUESTION_CHARS = 2000;
export const MAX_HISTORY_MESSAGES = 8;
export const MAX_HISTORY_MESSAGE_CHARS = 4000;
export const MAX_CONTEXT_CHARS = 60_000;

/**
 * How a provider call ended:
 *  - 'ok'    answer received
 *  - 'next'  provider-side problem (rate limit, outage, timeout, bad key): try the next provider
 *  - 'stop'  the request itself was rejected (400/413/422): every provider would refuse it too
 */
export type ProviderOutcome =
  | { kind: 'ok'; answer: string }
  /** `status` is missing when the provider timed out or couldn't be reached. */
  | { kind: 'next'; cooldown: boolean; status?: number }
  | { kind: 'stop'; status: number; body?: string };

/** Sorts an HTTP status from a provider into what to do next. */
export const classifyProviderStatus = (status: number): 'next-cooldown' | 'next' | 'stop' => {
  if (status === 429 || status >= 500) return 'next-cooldown';
  if (status === 400 || status === 413 || status === 422) return 'stop';
  return 'next'; // 401/403/404 etc.: a problem with this provider's key or model; others may work
};

/**
 * Reads the JSON an AI sent back, even when it wrapped it in ```json fences, added its
 * thinking in <think> tags, or wrote a sentence around it. Returns null if there is none.
 */
export const parseJsonAnswer = (raw: string): any | null => {
  const text = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  const tryParse = (s: string) => {
    try {
      const v = JSON.parse(s);
      return v && typeof v === 'object' ? v : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(text);
  if (direct) return direct;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? tryParse(text.slice(start, end + 1)) : null;
};

/** One statement (as text) or one screenshot, with the instructions every AI gets. */
export type ScanInput =
  | { kind: 'text'; system: string; prompt: string }
  | { kind: 'image'; system: string; prompt: string; base64: string; mimeType: string };

interface ScanProvider {
  /** Name used for the cooldown; the same key shares it with chat. */
  name: string;
  label: string;
  type: 'gemini' | 'groq';
  key: string;
  model?: string;
  /** Groq only: the most output tokens to ask for (none = the provider's default). */
  maxTokens?: number;
}

/** The tags the statement / screenshot prompts let the AI choose from (same list as in the prompts). */
export const SCAN_CATEGORIES = [
  'food', 'groceries', 'shopping', 'transport', 'fuel', 'travel', 'entertainment', 'subscriptions', 'bills',
  'recharge', 'utilities', 'rent', 'medical', 'education', 'fitness', 'personal', 'services', 'emi_loans',
  'insurance', 'investment', 'tax', 'card_bill', 'cash_withdrawals', 'salary', 'interest', 'cashback', 'refund',
  'money_received', 'money_transfer', 'self_transfer', 'miscellaneous',
];
const SCAN_CATEGORY_SET = new Set(SCAN_CATEGORIES);
/** Words older prompts used, or the AI still sometimes answers with. */
const OLD_SCAN_WORDS: Record<string, string> = {
  health: 'medical',
  transfer: 'money_transfer',
  general: 'miscellaneous',
  utility: 'utilities',
  income: 'money_received',
};

/** The AI's category as one of the app's tags, or null when it isn't one (never a made-up tag). */
export const normalizeScanCategory = (raw?: string | null): string | null => {
  const key = String(raw || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  const mapped = OLD_SCAN_WORDS[key] ?? key;
  return SCAN_CATEGORY_SET.has(mapped) ? mapped : null;
};

/** Today's date in India, so the daily limit resets at midnight IST. */
export const istDay = (now = Date.now()) => new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
import { IsNotEmpty, IsString, IsOptional, IsArray, IsObject } from 'class-validator';

export interface ChatMessageDto {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatContextDto {
  user?: {
    name?: string;
    gender?: string;
    dob?: string;
    occupation?: string;
    currentIncome?: number;
    incomeSourcesCount?: number;
  };
  /** Plain-language pay cycle from the app: how the user is paid and where they are in it. */
  payCycle?: string;
  totalBalance?: number;
  accounts?: Array<{
    bankName: string;
    accountType?: string;
    accountNumberEnding?: string;
    balance?: number;
  }>;
  savingsGoals?: Array<{
    name: string;
    target: number;
    current: number;
    targetDate?: string | number;
  }>;
  budgets?: Array<{ category: string; limit: number; spent: number }>;
  recentTransactions?: Array<{
    type: string;
    amountRange: string;
    category: string;
    merchantType: string;
    relativeDate: string;
  }>;
}

export class ChatRequestDto {
  @IsString()
  @IsNotEmpty()
  question: string;

  @IsOptional()
  @IsArray()
  history?: ChatMessageDto[];

  @IsOptional()
  @IsObject()
  context?: ChatContextDto;
}

/** Global scan only: which of the user's accounts a row was paid from or into, as printed. */
export interface ScanAccountHint {
  bankName: string | null;
  last4: string | null;
  cardLast4: string | null;
  upiId: string | null;
}

/** Global scan only: the other side of a row. `isSelf` = the screen says it went to the user's own account. */
export interface ScanCounterpartyHint {
  name: string | null;
  last4: string | null;
  upiId: string | null;
  isSelf: boolean;
}

export const SCAN_PAYMENT_MODES = ['upi', 'card', 'netbanking', 'atm', 'cash', 'cheque', 'wallet', 'unknown'] as const;
export type ScanPaymentMode = (typeof SCAN_PAYMENT_MODES)[number];
export const SCAN_SOURCE_TYPES = ['upi_app', 'bank_app', 'statement', 'receipt', 'sms', 'handwritten', 'other'] as const;
export type ScanSourceType = (typeof SCAN_SOURCE_TYPES)[number];

export interface OcrTransactionExtracted {
  date: string;
  time?: string | null;
  timestamp?: number | null;
  amount: number;
  type: 'debit' | 'credit';
  merchant: string;
  category?: string;
  balanceAfter?: number | null;
  referenceId?: string | null;
  /** The fields below are filled only by a global scan (opts.global). */
  account?: ScanAccountHint;
  counterparty?: ScanCounterpartyHint;
  paymentMode?: ScanPaymentMode;
  /** Fields the AI couldn't read confidently ("amount", "date", "merchant"). */
  uncertain?: string[];
}

/** Global scan options for parseImageOcr / parseStatementText. */
export interface ScanOptions {
  /** Ask for the account each row belongs to (the user didn't pick one bank first). */
  global?: boolean;
  /** A photo of a handwritten expense list or diary page (implies global). */
  diary?: boolean;
}

export interface OcrValidationResult {
  isValid: boolean;
  category: 'transaction_screenshot' | 'selfie_or_portrait' | 'unrelated_image' | 'blurry_or_unreadable' | 'empty_financial_screen';
  rejectionReason: string | null;
  finalDetectedBalance?: number | null;
  transactions: OcrTransactionExtracted[];
  /** Global scan only. */
  sourceType?: ScanSourceType;
  /** Global scan only: the one account a whole statement or app screen belongs to. */
  statementAccount?: { bankName: string | null; last4: string | null } | null;
}

export interface StatementValidationResult {
  isValid: boolean;
  rejectionReason: string | null;
  finalDetectedBalance?: number | null;
  transactions: OcrTransactionExtracted[];
  sourceType?: ScanSourceType;
  statementAccount?: { bankName: string | null; last4: string | null } | null;
}

/** Added to the scan instructions for a global scan (the account isn't known in advance). */
export const GLOBAL_SCAN_RULES = `
THIS SCAN COVERS ALL OF THE USER'S ACCOUNTS, so also say which account each transaction belongs to.
For EVERY transaction also return:
- "account": the USER'S OWN account the money left (debit) or arrived in (credit), only as printed:
  {"bankName": string or null (e.g. "HDFC Bank", "SBI", or the UPI app name if only that is shown), "last4": string or null (last 4 digits of the account number, e.g. from "XX4821", "A/c ••4821", "Paid from HDFC Bank 4821"), "cardLast4": string or null (last 4 digits of the card when paid by card), "upiId": string or null (the user's own UPI ID if shown)}.
  Use null for anything not visible. NEVER guess or invent digits.
- "counterparty": the OTHER side: {"name": string or null, "last4": string or null (their account's last 4 digits if shown, e.g. "To A/c XXXX1190"), "upiId": string or null, "isSelf": boolean (true ONLY when the screen says the money went to or came from the user's own account: "Self transfer", "To self", "Own account", "Transfer to my account", "Sent to self")}.
- "paymentMode": exactly one of "upi", "card", "netbanking", "atm", "cash", "cheque", "wallet", "unknown".
- "uncertain": an array of the field names you could not read confidently ("amount", "date", "merchant"), else [].
Also return at the top level of the JSON:
- "sourceType": exactly one of "upi_app" (GPay, PhonePe, Paytm, BHIM, CRED), "bank_app", "statement", "receipt", "sms", "handwritten", "other".
- "statementAccount": {"bankName": string or null, "last4": string or null} when the whole document belongs to ONE account (a statement or passbook header, a bank app screen for one account), else null.
`;

/**
 * Added to every global image scan: the app has one "Photos" button for screenshots and diary
 * pages alike, so the AI tells them apart.
 */
export const DIARY_SCAN_RULES = `
IF THE IMAGE IS A HANDWRITTEN OR NOTEBOOK PAGE OF EXPENSES (not an app screen, statement or printed receipt):
- Treat a handwritten expense list, diary or notebook page as "transaction_screenshot" (not unrelated or blurry) as long as at least one amount can be read.
- Each line with an amount is one transaction. Its type is "debit" unless the line clearly says received, got, income, salary or "+".
- "paymentMode" is "cash" unless the line names a bank, card, UPI app (GPay, PhonePe, Paytm) or ATM; put the bank or app named into account.bankName (e.g. "GPay", "SBI").
- A line saying ATM is a cash withdrawal: category "cash_withdrawals", paymentMode "atm", account.bankName = the bank written.
- A line without a date uses the nearest date written above it. If there is none, use today's date and add "date" to "uncertain".
- Add any amount, date or name you are not sure about to "uncertain". Never invent digits.
- "sourceType" must be "handwritten" for such a page (and never for an app screen or printed document).
`;

const cleanStr = (v: unknown, max = 60): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim().slice(0, max);
  return s && !/^(null|none|n\/a|unknown)$/i.test(s) ? s : null;
};
const cleanLast4 = (v: unknown): string | null => {
  const digits = String(v ?? '').replace(/[^0-9]/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
};

/**
 * Keeps only well-formed global-scan hints from what the AI sent back, so a malformed field
 * can never break the scan or reach the account matcher as something odd.
 */
export const normalizeScanHints = (t: any): Pick<OcrTransactionExtracted, 'account' | 'counterparty' | 'paymentMode' | 'uncertain'> => {
  const a = t?.account && typeof t.account === 'object' ? t.account : {};
  const c = t?.counterparty && typeof t.counterparty === 'object' ? t.counterparty : {};
  const mode = String(t?.paymentMode || '').toLowerCase().trim();
  return {
    account: {
      bankName: cleanStr(a.bankName),
      last4: cleanLast4(a.last4),
      cardLast4: cleanLast4(a.cardLast4),
      upiId: cleanStr(a.upiId, 100)?.toLowerCase() ?? null,
    },
    counterparty: {
      name: cleanStr(c.name, 100),
      last4: cleanLast4(c.last4),
      upiId: cleanStr(c.upiId, 100)?.toLowerCase() ?? null,
      isSelf: c.isSelf === true,
    },
    paymentMode: (SCAN_PAYMENT_MODES as readonly string[]).includes(mode) ? (mode as ScanPaymentMode) : 'unknown',
    uncertain: Array.isArray(t?.uncertain)
      ? t.uncertain.filter((f: unknown) => f === 'amount' || f === 'date' || f === 'merchant')
      : [],
  };
};

/** The document-level global-scan fields, cleaned the same way. */
export const normalizeScanSource = (parsed: any): Pick<OcrValidationResult, 'sourceType' | 'statementAccount'> => {
  const st = String(parsed?.sourceType || '').toLowerCase().trim();
  const sa = parsed?.statementAccount && typeof parsed.statementAccount === 'object' ? parsed.statementAccount : null;
  const statementAccount = sa ? { bankName: cleanStr(sa.bankName), last4: cleanLast4(sa.last4) } : null;
  return {
    sourceType: (SCAN_SOURCE_TYPES as readonly string[]).includes(st) ? (st as ScanSourceType) : 'other',
    statementAccount: statementAccount && (statementAccount.bankName || statementAccount.last4) ? statementAccount : null,
  };
};

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  /** Provider name -> time until which it's skipped (in memory, per server). */
  private readonly cooldownUntil = new Map<string, number>();
  /** Fallback counter used only if Redis can't be reached. */
  private readonly localQuota = new Map<string, number>();
  /** Provider name -> last good answer / last failure (in memory, for the admin AI services page). */
  private readonly lastOkAt = new Map<string, number>();
  private readonly lastFailure = new Map<string, { at: number; status: number | null }>();

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  /**
   * Counts one question against the user's daily limit (resets at midnight IST).
   * Uses Redis so the count survives restarts; if Redis is down, counts in memory instead.
   */
  async consumeDailyQuota(
    userId: string,
    kind: 'chat' | 'scan' | 'voice' = 'chat',
  ): Promise<{ allowed: boolean; used: number; limit: number }> {
    const limit =
      kind === 'voice'
        ? Math.max(1, Number(this.configService.get<string>('AI_DAILY_VOICE_LIMIT')) || DEFAULT_AI_DAILY_VOICE_LIMIT)
        : kind === 'scan'
        ? Math.max(1, Number(this.configService.get<string>('AI_DAILY_SCAN_LIMIT')) || DEFAULT_AI_DAILY_SCAN_LIMIT)
        : Math.max(1, Number(this.configService.get<string>('AI_DAILY_LIMIT')) || DEFAULT_AI_DAILY_LIMIT);
    const key = `ai:${kind === 'voice' ? 'v' : kind === 'scan' ? 's' : 'q'}:${userId}:${istDay()}`;
    let used: number | null = null;
    try {
      const n = await this.redis?.executeCommand(['INCR', key]);
      if (typeof n === 'number') {
        used = n;
        if (n === 1) await this.redis?.executeCommand(['EXPIRE', key, 2 * 24 * 60 * 60]);
      }
    } catch {
      used = null;
    }
    if (used === null) {
      used = (this.localQuota.get(key) || 0) + 1;
      this.localQuota.set(key, used);
      if (this.localQuota.size > 5000) this.localQuota.clear();
    }
    return { allowed: used <= limit, used, limit };
  }

  private inCooldown(provider: string) {
    return (this.cooldownUntil.get(provider) || 0) > Date.now();
  }

  /** How one provider is doing right now: resting (and until when), last answer, last failure. */
  providerHealth(provider: string): {
    restingUntil: number | null;
    lastOkAt: number | null;
    lastFailure: { at: number; status: number | null } | null;
  } {
    const until = this.cooldownUntil.get(provider) || 0;
    return {
      restingUntil: until > Date.now() ? until : null,
      lastOkAt: this.lastOkAt.get(provider) ?? null,
      lastFailure: this.lastFailure.get(provider) ?? null,
    };
  }

  /** Chat providers in the order chat() tries them. Only those with a key are listed. */
  chatProviderChain(): { name: string; label: string }[] {
    const get = (k: string) => this.configService.get<string>(k)?.trim();
    const list: { name: string; label: string }[] = [];
    if (get('GROQ_API_KEY')) list.push({ name: 'groq', label: 'Groq' });
    if (get('MISTRAL_API_KEY')) list.push({ name: 'mistral', label: 'Mistral' });
    if (get('GEMINI_API_KEY')) list.push({ name: 'gemini', label: 'Gemini' });
    return list;
  }

  /** Scan providers in the order scanWithFallback() tries them. */
  scanProviderChain(kind: ScanInput['kind']): { name: string; label: string }[] {
    return this.scanProviders(kind).map((p) => ({
      name: p.name,
      label: p.name === 'gemini' ? 'Gemini 1' : p.name === 'gemini-2' ? 'Gemini 2' : 'Groq',
    }));
  }

  /**
   * Calls one provider with a timeout and decides what to do with the result.
   * `send` gets an AbortSignal; `extract` pulls the answer text out of the JSON.
   */
  async callProvider(
    provider: string,
    send: (signal: AbortSignal) => Promise<Response>,
    extract: (json: any) => string | undefined,
    timeoutMs = PROVIDER_TIMEOUT_MS,
  ): Promise<ProviderOutcome> {
    if (this.inCooldown(provider)) {
      return { kind: 'next', cooldown: false };
    }
    try {
      const response = await send(AbortSignal.timeout(timeoutMs));
      if (response.ok) {
        const json = await response.json();
        const answer = extract(json)?.trim();
        if (answer) {
          this.lastOkAt.set(provider, Date.now());
          return { kind: 'ok', answer };
        }
        this.logger.warn(`[AI] ${provider} returned an empty answer. Trying the next provider.`);
        return { kind: 'next', cooldown: false, status: response.status };
      }
      const errText = await response.text().catch(() => '');
      const verdict = classifyProviderStatus(response.status);
      this.logger.warn(`[AI] ${provider} status ${response.status}: ${errText.slice(0, 300)}`);
      this.lastFailure.set(provider, { at: Date.now(), status: response.status });
      if (verdict === 'stop') return { kind: 'stop', status: response.status, body: errText };
      if (verdict === 'next-cooldown') this.cooldownUntil.set(provider, Date.now() + PROVIDER_COOLDOWN_MS);
      return { kind: 'next', cooldown: verdict === 'next-cooldown', status: response.status };
    } catch (err: any) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      this.logger.warn(
        `[AI] ${provider} ${timedOut ? `timed out after ${timeoutMs} ms` : `error: ${err?.message || err}`}`,
      );
      // A timeout or network error looks like an outage: rest the provider briefly.
      this.cooldownUntil.set(provider, Date.now() + PROVIDER_COOLDOWN_MS);
      this.lastFailure.set(provider, { at: Date.now(), status: null });
      return { kind: 'next', cooldown: true };
    }
  }

  /**
   * The AIs that read statements and screenshots, in the order they are tried:
   * Gemini (main key) → Gemini (second key) → Groq. A key that isn't set is left out.
   */
  private scanProviders(kind: ScanInput['kind']): ScanProvider[] {
    const get = (k: string) => this.configService.get<string>(k)?.trim() || undefined;
    const list: ScanProvider[] = [];

    const gemini1 = get('GEMINI_API_KEY');
    const gemini2 = get('GEMINI_API_KEY_2');
    if (gemini1) list.push({ name: 'gemini', label: 'gemini-2.5-flash', type: 'gemini', key: gemini1 });
    if (gemini2 && gemini2 !== gemini1) {
      list.push({ name: 'gemini-2', label: 'gemini-2.5-flash (key 2)', type: 'gemini', key: gemini2 });
    }

    // Scans use their own Groq key when set, otherwise the chat one
    const groqOwn = get('GROQ_API_KEY_2');
    const groqKey = groqOwn || get('GROQ_API_KEY');
    if (groqKey) {
      const model =
        kind === 'image'
          ? get('GROQ_SCAN_VISION_MODEL') || DEFAULT_GROQ_SCAN_VISION_MODEL
          : get('GROQ_SCAN_TEXT_MODEL') || DEFAULT_GROQ_SCAN_TEXT_MODEL;
      const capKey = kind === 'image' ? 'GROQ_SCAN_VISION_MAX_TOKENS' : 'GROQ_SCAN_TEXT_MAX_TOKENS';
      const cap = Number(get(capKey)) || (kind === 'image' ? DEFAULT_GROQ_SCAN_VISION_MAX_TOKENS : 0);
      list.push({
        name: groqOwn ? 'groq-2' : 'groq',
        label: `groq/${model}`,
        type: 'groq',
        key: groqKey,
        model,
        maxTokens: cap > 0 ? Math.floor(cap) : undefined,
      });
    }
    return list;
  }

  /**
   * `jsonMode: false` drops Groq's strict JSON check; used once when Groq refuses its own
   * answer with json_validate_failed, since parseJsonAnswer can still read a looser reply.
   */
  private sendScan(p: ScanProvider, input: ScanInput, signal: AbortSignal, jsonMode = true): Promise<Response> {
    if (p.type === 'gemini') {
      const parts: any[] =
        input.kind === 'image'
          ? [{ inlineData: { mimeType: input.mimeType, data: input.base64 } }, { text: input.prompt }]
          : [{ text: input.prompt }];
      return fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${p.key}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts }],
            systemInstruction: { parts: [{ text: input.system }] },
            // Thinking is off: it made scans slow enough to hit the timeout when Gemini is busy,
            // and reading a screenshot or statement into JSON doesn't need it.
            generationConfig: { responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
          }),
          signal,
        },
      );
    }
    const userContent =
      input.kind === 'image'
        ? [
            { type: 'text', text: input.prompt },
            { type: 'image_url', image_url: { url: `data:${input.mimeType};base64,${input.base64}` } },
          ]
        : input.prompt;
    return fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model: p.model,
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: userContent },
        ],
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        ...(p.maxTokens ? { max_tokens: p.maxTokens } : {}),
        // gpt-oss thinks before answering; long thinking on a big statement left no valid JSON
        ...(p.model?.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
        temperature: 0,
      }),
      signal,
    });
  }

  /**
   * Sends one statement or screenshot to each AI in turn until one returns readable JSON.
   * Every AI gets the same instructions. All of them together stay within `budgetMs`.
   * Returns null when none of them could read it.
   *
   * - Both Gemini keys run the same model, so when one times out or fails on Google's side
   *   (5xx) the other is skipped: it would only wait on the same busy servers. A 429 or a bad
   *   key is per key, so the second key is still tried then.
   * - While Gemini is tried, SCAN_GROQ_RESERVE_MS is kept back so Groq always gets a turn.
   */
  async scanWithFallback(input: ScanInput, budgetMs: number): Promise<any | null> {
    const deadline = Date.now() + budgetMs;
    const providers = this.scanProviders(input.kind);
    let geminiDown = false;
    for (const [i, p] of providers.entries()) {
      const left = deadline - Date.now();
      if (left < MIN_SCAN_STEP_MS) {
        this.logger.warn(`[AI] Scan ran out of time before trying ${providers.slice(i).map((x) => x.label).join(', ')}.`);
        break;
      }
      if (this.inCooldown(p.name)) {
        this.logger.warn(`[AI] Skipping ${p.label} for this scan: resting after a recent failure.`);
        continue;
      }
      if (p.type === 'gemini' && geminiDown) {
        this.logger.warn(`[AI] Skipping ${p.label} for this scan: Gemini is busy or down.`);
        continue;
      }
      const groqLater =
        p.type === 'gemini' && providers.slice(i + 1).some((x) => x.type === 'groq' && !this.inCooldown(x.name));
      const stepMs = Math.min(SCAN_STEP_TIMEOUT_MS, left - (groqLater ? SCAN_GROQ_RESERVE_MS : 0));
      if (stepMs < MIN_SCAN_STEP_MS) {
        this.logger.warn(`[AI] Skipping ${p.label} for this scan to leave time for Groq.`);
        continue;
      }
      const extract =
        p.type === 'gemini'
          ? (json: any) => json?.candidates?.[0]?.content?.parts?.[0]?.text
          : (json: any) => json?.choices?.[0]?.message?.content;
      let outcome = await this.callProvider(p.name, (signal) => this.sendScan(p, input, signal), extract, stepMs);

      // Groq's strict JSON mode sometimes refuses the model's own answer; ask once more without it
      if (p.type === 'groq' && outcome.kind === 'stop' && /json_validate_failed/.test(outcome.body || '')) {
        const retryMs = Math.min(SCAN_STEP_TIMEOUT_MS, deadline - Date.now());
        if (retryMs >= MIN_SCAN_STEP_MS) {
          this.logger.warn(`[AI] ${p.label} failed its JSON check. Asking once more without strict JSON mode.`);
          outcome = await this.callProvider(p.name, (signal) => this.sendScan(p, input, signal, false), extract, retryMs);
        }
      }

      if (p.type === 'gemini' && outcome.kind === 'next' && (outcome.status === undefined || outcome.status >= 500)) {
        geminiDown = true;
      }
      // Unlike chat, a request one AI refuses (for example Gemini's 400 for a bad key) may
      // still work on another, so every outcome other than an answer moves on.
      if (outcome.kind !== 'ok') continue;
      const parsed = parseJsonAnswer(outcome.answer);
      if (parsed) {
        if (i > 0) this.logger.log(`[AI] Scan read by fallback ${p.label}.`);
        return parsed;
      }
      this.logger.warn(`[AI] ${p.label} returned unreadable JSON for a scan. Trying the next one.`);
    }
    return null;
  }

  private buildSystemPrompt(context?: ChatContextDto): string {
    const user = context?.user;
    const totalBalance = Number(context?.totalBalance || 0).toLocaleString('en-IN');
    // Sent by the app; bounded and kept to one line so it can't reshape the prompt.
    const payCycle = String(context?.payCycle || '').replace(/[\r\n#]+/g, ' ').trim().slice(0, 500);

    const accountsSummary =
      context?.accounts && context.accounts.length > 0
        ? context.accounts
            .map(
              (a) =>
                `  * ${a.bankName} (${a.accountType || 'Savings'}): ₹${Number(a.balance || 0).toLocaleString('en-IN')}${a.accountNumberEnding ? ` [Account ending ${a.accountNumberEnding}]` : ''}`
            )
            .join('\n')
        : '  * No bank accounts linked yet.';

    const goalsSummary =
      context?.savingsGoals && context.savingsGoals.length > 0
        ? context.savingsGoals
            .map(
              (g) =>
                `  * ${g.name}: ₹${Number(g.current || 0).toLocaleString('en-IN')} saved of ₹${Number(g.target || 0).toLocaleString('en-IN')} (${Math.round(((g.current || 0) / (g.target || 1)) * 100)}%)`
            )
            .join('\n')
        : '  * No savings goals set.';

    const budgetsSummary =
      context?.budgets && context.budgets.length > 0
        ? context.budgets
            .map(
              (b) =>
                `  * ${b.category}: Spent ₹${Number(b.spent || 0).toLocaleString('en-IN')} of ₹${Number(b.limit || 0).toLocaleString('en-IN')}`
            )
            .join('\n')
        : '  * No category budgets configured.';

    const txsSummary =
      context?.recentTransactions && context.recentTransactions.length > 0
        ? context.recentTransactions
            .slice(0, 15)
            .map(
              (t) =>
                `  * [${t.type.toUpperCase()}] ${t.amountRange} on ${t.category} (${t.merchantType}) - ${t.relativeDate}`
            )
            .join('\n')
        : '  * No recent transactions recorded.';

    return `
You are Regent Money AI, the private personal wealth assistant and financial advisor for ${user?.name || 'the user'}.
You have direct, real-time access to the user's financial database, bank accounts, balances, goals, and profile in Regent Money.

### USER PROFILE & IDENTITY
- Name: ${user?.name || 'User'}
- Gender: ${user?.gender || 'Not specified'}
- Date of Birth: ${user?.dob || 'Not set'}
- Occupation: ${user?.occupation || 'Not specified'}
- Stated Income: ₹${user?.currentIncome ? Number(user.currentIncome).toLocaleString('en-IN') : 'Not specified'}
- Income Streams Count: ${user?.incomeSourcesCount || 1}

### PAY CYCLE
- ${payCycle || 'Not set; the app uses calendar months.'}

### CURRENT LIQUID BALANCE & ACCOUNTS
- Total Current Balance Across Banks: ₹${totalBalance}
- Bank Accounts:
${accountsSummary}

### SAVINGS GOALS
${goalsSummary}

### BUDGETS & SPENDING
${budgetsSummary}

### RECENT TRANSACTIONS
${txsSummary}

### INSTRUCTIONS:
1. When asked about balance or bank accounts, answer IMMEDIATELY and DIRECTLY with their total balance (₹${totalBalance}) and individual account breakdown. NEVER state that you don't have balance information.
2. When asked about savings goals, income, occupation, gender, or personal profile, cite the exact real-time values from the profile and goals above.
3. Tailor insights to Indian wealth practices (UPI, Emergency Funds, SIPs, ELSS, 80C/80D, Fixed Deposits).
4. Be accurate, polite, executive, and encouraging. Use clean, readable formatting.
5. When the user says "this month", "my salary month" or "till salary", mean the current pay cycle under PAY CYCLE (not the calendar month) unless they name a calendar month. Say which dates you mean.
`;
  }

  async chat(dto: ChatRequestDto): Promise<{ answer: string; model: string }> {
    const groqKey = this.configService.get<string>('GROQ_API_KEY')?.trim();
    const mistralKey = this.configService.get<string>('MISTRAL_API_KEY')?.trim();
    const geminiKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();

    const systemPrompt = this.buildSystemPrompt(dto.context);
    const history = dto.history || [];

    const cleanContent = (c: any): string => {
      if (typeof c === 'string') return c;
      if (Array.isArray(c)) return c.join('\n');
      if (c && typeof c === 'object') {
        return c.content || c.message || c.text || JSON.stringify(c);
      }
      return String(c || '');
    };

    // Only the last few messages, each cut to a sane length, and never a "system" message from
    // the phone (those could override the assistant's rules).
    const validHistory = (Array.isArray(history) ? history : [])
      .slice(-MAX_HISTORY_MESSAGES)
      .map((m) => ({
        role: m?.role === 'assistant' ? 'assistant' : 'user',
        content: cleanContent(m?.content).trim().slice(0, MAX_HISTORY_MESSAGE_CHARS),
      }))
      .filter((m) => m.content.length > 0);

    const questionText = cleanContent(dto.question).trim().slice(0, MAX_QUESTION_CHARS);

    const standardMessages = [
      { role: 'system', content: systemPrompt },
      ...validHistory,
      { role: 'user', content: questionText },
    ];

    const openAiStyle = (url: string, key: string, model: string) => (signal: AbortSignal) =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: standardMessages, temperature: 0.7, max_tokens: 600 }),
        signal,
      });
    const openAiAnswer = (json: any) => json?.choices?.[0]?.message?.content;

    // Each provider is tried once, in order. One that is rate-limited, down or slow (8 s) is
    // skipped and rested for a minute. If the request itself is rejected (400/413/422) we stop:
    // the other providers would refuse the same request and only use up their quota.
    const attempts: { label: string; run: () => Promise<ProviderOutcome> }[] = [];

    if (groqKey) {
      attempts.push({
        label: 'groq/gpt-oss-120b',
        run: () =>
          this.callProvider(
            'groq',
            openAiStyle('https://api.groq.com/openai/v1/chat/completions', groqKey, 'openai/gpt-oss-120b'),
            openAiAnswer,
          ),
      });
    }
    if (mistralKey) {
      attempts.push({
        label: 'mistral/ministral-8b',
        run: () =>
          this.callProvider(
            'mistral',
            openAiStyle('https://api.mistral.ai/v1/chat/completions', mistralKey, 'ministral-8b-latest'),
            openAiAnswer,
          ),
      });
    }
    if (geminiKey) {
      const contents = [
        ...validHistory.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        { role: 'user', parts: [{ text: questionText }] },
      ];
      attempts.push({
        label: 'gemini-2.5-flash',
        run: () =>
          this.callProvider(
            'gemini',
            (signal) =>
              fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ contents, systemInstruction: { parts: [{ text: systemPrompt }] } }),
                  signal,
                },
              ),
            (json) => json?.candidates?.[0]?.content?.parts?.[0]?.text,
          ),
      });
    }

    for (const attempt of attempts) {
      const outcome = await attempt.run();
      if (outcome.kind === 'ok') return { answer: outcome.answer, model: attempt.label };
      if (outcome.kind === 'stop') {
        return {
          answer: "I couldn't process that question. Try asking it in a shorter or simpler way.",
          model: 'system/request-rejected',
        };
      }
    }

    // 4. Safe offline fallback if all 3 providers are unreachable
    const userName = dto.context?.user?.name || 'there';
    return {
      answer: `Hello ${userName}! I see your live total balance is ₹${Number(dto.context?.totalBalance || 0).toLocaleString('en-IN')}. All external AI services are currently experiencing high traffic. Please check back in a few moments.`,
      model: 'system/offline-fallback',
    };
  }

  /**
   * EPFO passbook rows the fixed rules couldn't read (docs/plans/pf-account.md, Phase 3 fallback).
   * The caller sends only the rows, with the header and every long number already removed; this
   * redacts again. Returns the AI's JSON (checked against the passbook's own totals by the
   * caller), or null.
   */
  async parsePassbookText(rows: string): Promise<any | null> {
    if (!rows?.trim()) return null;
    const system = `
You read the transaction rows of an Indian EPFO member passbook (text from a PDF, personal details removed).
Columns, left to right: wage month (e.g. Nov-2026), posting date (DD-MM-YYYY), type (CR = contribution,
DR = withdrawal, other codes such as transfers), EPF wages, EPS wages, then Employee, Employer and Pension
amounts. A contribution's "Due-Month" is a YYYYMM number on the row or the line after it.
"OB" is the opening balance, "Int. Updated upto 31/03/YYYY" (not OB) is interest credited for the year,
"Closing Balance" closes the year. "Financial Year - 2026-2027" starts a year (startYear 2026).
A transfer-in from an earlier job counts like a contribution for its month (Employee and Employer amounts).

Return ONLY JSON:
{"years":[{"startYear":2026,
  "opening":{"you":0,"company":0,"pension":0},
  "months":[{"dueMonth":"YYYY-MM","date":"YYYY-MM-DD","salary":0,"you":0,"company":0,"pension":0}],
  "withdrawals":[{"date":"YYYY-MM-DD","amount":0}],
  "interest":{"you":0,"company":0},
  "closing":{"you":0,"company":0,"pension":0}}]}
"you" = Employee column, "company" = Employer column, "pension" = Pension column, "salary" = EPF wages.
Use plain numbers without commas. Copy figures exactly; never estimate or fill in missing ones.`;
    const prompt = `Passbook rows:\n${redactFinancialPii(rows).slice(0, 20000)}\n\nReturn the JSON:`;
    try {
      return await this.scanWithFallback({ kind: 'text', system, prompt }, SCAN_STATEMENT_BUDGET_MS);
    } catch (e: any) {
      this.logger.warn(`[AiService] parsePassbookText failed: ${e?.message || e}`);
      return null;
    }
  }

  /**
   * A salary slip the label reader couldn't read: PDF text (personal lines already removed by
   * the caller, redacted again here) or a photo. Only the month and PF figures are asked for;
   * the caller keeps them only if they check out (PF = 12% of Basic + DA).
   */
  async parseSalarySlip(input: { text: string } | { imageBase64: string; mimeType: string }): Promise<any | null> {
    const system = `
You read an Indian salary slip (pay slip). Return ONLY JSON with the month the salary is for and its PF figures:
{"month":"YYYY-MM" or null,"basic":number or null,"da":number or null,"pfSalary":number or null,"you":number or null,"companyTotal":number or null}
basic = Basic pay; da = Dearness Allowance (null if none); pfSalary = the wage PF is worked out on if the slip states it
(else null); you = the employee's PF / EPF / Provident Fund deduction (not VPF, not arrears, not year-to-date);
companyTotal = the employer's PF contribution if shown (else null). Use plain numbers without commas.
Copy figures exactly; never estimate. Do not return names, IDs, account numbers or anything else.`;
    try {
      if ('text' in input) {
        if (!input.text?.trim()) return null;
        const prompt = `Salary slip text (personal details removed):\n${redactFinancialPii(input.text).slice(0, 12000)}\n\nReturn the JSON:`;
        return await this.scanWithFallback({ kind: 'text', system, prompt }, SCAN_IMAGE_BUDGET_MS);
      }
      return await this.scanWithFallback(
        { kind: 'image', system, prompt: 'Return the JSON for this salary slip:', base64: input.imageBase64, mimeType: input.mimeType },
        SCAN_IMAGE_BUDGET_MS,
      );
    } catch (e: any) {
      this.logger.warn(`[AiService] parseSalarySlip failed: ${e?.message || e}`);
      return null;
    }
  }

  async parseStatementText(text: string, opts: ScanOptions = {}): Promise<StatementValidationResult> {
    if (!text || text.trim().length === 0) {
      return {
        isValid: false,
        rejectionReason: 'The statement document appears to be empty or unreadable.',
        transactions: [],
      };
    }

    const systemInstruction = `
You are an expert financial document parser for Regent Money.
Your job is to analyze the extracted text from a bank statement or financial PDF.

First, determine if the text contains valid financial bank transactions:
- If the text is NOT a bank statement (e.g. personal document, letter, invoice, resume, random notes, or contains no debit/credit transactions):
  Set isValid to false, provide a clear explanation in rejectionReason, and return empty transactions [].
- If the text contains bank transactions:
  Set isValid to true, rejectionReason to null, and extract all transactions.

Each transaction in the array must have:
- date: string in 'YYYY-MM-DD' format (CRITICAL: extract the exact transaction date from the statement. Do NOT default to today's date).
- time: string or null in 24-hour 'HH:mm' or 'HH:mm:ss' format (extract the exact transaction time if present; otherwise return null).
- amount: number (positive value, no commas)
- type: 'debit' or 'credit' (debit for withdrawal/spend/DR/Paid; credit for deposit/salary/CR/Received)
- merchant: string (clean merchant/payee/payer name or transaction details, remove generic bank noise if possible)
- category: string, exactly one of: 'food', 'groceries', 'shopping', 'transport', 'fuel', 'travel', 'entertainment', 'subscriptions', 'bills', 'recharge', 'utilities', 'rent', 'medical', 'education', 'fitness', 'personal', 'services', 'emi_loans', 'insurance', 'investment', 'tax', 'card_bill', 'cash_withdrawals', 'salary', 'interest', 'cashback', 'refund', 'money_received', 'money_transfer', 'self_transfer', 'miscellaneous' (use 'money_transfer' for a payment to a person, 'miscellaneous' if unsure)
- balanceAfter: number or null (CRITICAL: if the statement has a "Balance" column or indicates the account balance after this transaction, extract that exact numeric balance here!)
- referenceId: string or null (CRITICAL: Look in the transaction description/narration/details for 12-digit UPI reference numbers / UTRs, IMPS reference numbers, NEFT numbers, Cheque numbers, or transaction IDs, e.g. 'UPI/CR/629349184814' -> '629349184814', or 'TRANSFER TO.../629349830131' -> '629349830131'. If present, extract the exact numeric or alphanumeric reference string; otherwise return null).

Also determine:
- finalDetectedBalance: number or null (the latest/closing account balance visible in the statement)

Return ONLY a valid JSON object matching:
{
  "isValid": boolean,
  "rejectionReason": string or null,
  "finalDetectedBalance": number or null,
  "transactions": [
    {
      "date": "YYYY-MM-DD",
      "time": "HH:mm" or null,
      "amount": 0.00,
      "type": "debit" | "credit",
      "merchant": "Name",
      "category": "food",
      "balanceAfter": 0.00,
      "referenceId": "629349184814" or null
    }
  ]
}
`;

    const global = !!opts.global;
    const sanitizedText = redactFinancialPii(text, { keepAccountLast4: global });
    const prompt = `Sanitized Statement Text (PII Redacted):\n${sanitizedText.slice(0, 30000)}\n\nAnalyze and extract transactions:`;

    // Gemini (main key) → Gemini (second key) → Groq, all with the same instructions
    const parsed = await this.scanWithFallback(
      { kind: 'text', system: global ? systemInstruction + GLOBAL_SCAN_RULES : systemInstruction, prompt },
      SCAN_STATEMENT_BUDGET_MS,
    );

    if (parsed) {
      try {
        const rawList = Array.isArray(parsed.transactions)
          ? parsed.transactions
          : Array.isArray(parsed)
          ? parsed
          : [];
        const txs: OcrTransactionExtracted[] = rawList.map((t: any) => ({
          ...t,
          referenceId: t.referenceId ? String(t.referenceId).trim() : null,
          balanceAfter: typeof t.balanceAfter === 'number' && !isNaN(t.balanceAfter) ? t.balanceAfter : null,
          ...(global ? normalizeScanHints(t) : {}),
        }));

        let finalBal = parsed.finalDetectedBalance;
        if (finalBal === undefined || finalBal === null) {
          // Try to find the latest transaction that has balanceAfter
          for (let i = txs.length - 1; i >= 0; i--) {
            const b = txs[i].balanceAfter;
            if (typeof b === 'number' && !isNaN(b)) {
              finalBal = b;
              break;
            }
          }
        }

        const isValid = (parsed.isValid ?? txs.length > 0) && txs.length > 0;
        return {
          isValid,
          rejectionReason: isValid ? null : (parsed.rejectionReason || 'No recognizable bank transaction entries found in this statement.'),
          finalDetectedBalance: typeof finalBal === 'number' ? finalBal : null,
          transactions: txs,
          ...(global ? normalizeScanSource({ sourceType: 'statement', ...parsed }) : {}),
        };
      } catch (err: any) {
        this.logger.warn(`[AiService] parseStatementText error: ${err?.message || err}`);
      }
    }

    return {
      isValid: false,
      rejectionReason: parsed ? 'Unable to parse statement text.' : SCAN_BUSY_STATEMENT_MESSAGE,
      finalDetectedBalance: null,
      transactions: [],
    };
  }

  async parseImageOcr(imageBuffer: Buffer, mimeType: string = 'image/jpeg', opts: ScanOptions = {}): Promise<OcrValidationResult> {
    const global = !!(opts.global || opts.diary);
    if (this.scanProviders('image').length === 0) {
      throw new Error('No AI key (GEMINI_API_KEY, GEMINI_API_KEY_2 or GROQ_API_KEY) is configured on the backend.');
    }

    const now = new Date();
    const currentYear = now.getFullYear();
    const todayIso = now.toISOString().split('T')[0];

    const base64Data = imageBuffer.toString('base64');
    const systemInstruction = `
You are an expert AI financial document validator and transaction extractor for Regent Money.
Your first and most critical duty is to inspect and validate the uploaded image.

Today's reference date is ${todayIso} (Current Year: ${currentYear}).

Carefully evaluate the image and classify it into ONE of these categories:
1. "selfie_or_portrait": The image contains a human face, selfie, person, portrait, or group photo.
   - rejectionReason: "The uploaded image appears to be a personal photo or selfie. Please upload a clear screenshot of your bank transactions, UPI payment receipt, or bank statement."
   - isValid: false
   - transactions: []

2. "blurry_or_unreadable": The image is blurry, out of focus, shaky, low resolution, or too degraded to reliably read transaction dates, amounts, or merchant names.
   - rejectionReason: "The image is too blurry or low quality to read transaction details clearly. Please upload a sharper, clear screenshot."
   - isValid: false
   - transactions: []

3. "unrelated_image": The image does NOT contain banking, UPI, payment, or financial records (e.g. food, nature, animals, vehicles, memes, non-financial screenshots, wallpaper, generic documents).
   - rejectionReason: "The uploaded image does not contain any bank transactions or payment details. Please upload a screenshot of your bank passbook, UPI receipt, or transaction history."
   - isValid: false
   - transactions: []

4. "empty_financial_screen": The image is a banking or payment app screen, but contains NO transaction records (e.g., login screen, app settings, empty account dashboard, credit card ad).
   - rejectionReason: "No transaction records were found on this screen. Please open your transaction history or mini-statement and upload a screenshot."
   - isValid: false
   - transactions: []

5. "transaction_screenshot": The image contains valid financial transactions (e.g. bank statement table, GPay, PhonePe, Paytm, CRED, BHIM, bank app transaction list, payment receipt, SMS transaction screenshot, passbook page).
   - isValid: true
   - rejectionReason: null
   - transactions: Extract all visible transactions into an array.
     Each transaction must have:
     * date: string in 'YYYY-MM-DD' format (CRITICAL: extract the exact transaction date shown on the screen or receipt. If the year is not explicitly printed on the screen or receipt, such as '18 Oct' or '17 Oct', you MUST use ${currentYear} as the year, e.g. '${currentYear}-10-18'. Never output past years like 2023 or 2024 for receipts lacking an explicit year).
     * time: string or null (CRITICAL: extract the exact transaction time/timestamp in 24-hour 'HH:mm' or 'HH:mm:ss' format, e.g. '14:32' for 2:32 PM, '09:15', '21:04:12'. Look for timestamps on UPI payment receipts like GPay/PhonePe/Paytm, bank SMS receipts, and app screens. If no time is shown, return null).
     * amount: number (positive value, no commas or currency symbols)
     * type: 'debit' or 'credit' (debit for withdrawal/spend/DR/Paid; credit for deposit/salary/CR/Received)
     * merchant: string (clean merchant/payee/payer name or description, remove generic noise)
     * category: string, exactly one of: 'food', 'groceries', 'shopping', 'transport', 'fuel', 'travel', 'entertainment', 'subscriptions', 'bills', 'recharge', 'utilities', 'rent', 'medical', 'education', 'fitness', 'personal', 'services', 'emi_loans', 'insurance', 'investment', 'tax', 'card_bill', 'cash_withdrawals', 'salary', 'interest', 'cashback', 'refund', 'money_received', 'money_transfer', 'self_transfer', 'miscellaneous' (use 'money_transfer' for a payment to a person, 'miscellaneous' if unsure)
     * balanceAfter: number or null (CRITICAL: if the table or screenshot has a "Balance" column or indicates the running account balance after that transaction, extract that exact numeric balance here!)
     * referenceId: string or null (CRITICAL: Look for 12-digit UPI reference numbers / UTRs, IMPS reference numbers, NEFT numbers, Cheque numbers, or transaction IDs in the narration, description, or payment receipt screen, e.g. 'UPI/CR/629349184814' -> '629349184814', or 'TRANSFER TO.../629349830131' -> '629349830131'. If present, extract the exact numeric or alphanumeric reference string; otherwise return null).

Also determine:
- finalDetectedBalance: number or null (the latest/closing account balance visible in the statement or screenshot)

Return ONLY a valid JSON object matching this schema:
{
  "isValid": boolean,
  "category": "transaction_screenshot" | "selfie_or_portrait" | "unrelated_image" | "blurry_or_unreadable" | "empty_financial_screen",
  "rejectionReason": string or null,
  "finalDetectedBalance": number or null,
  "transactions": [
    {
      "date": "YYYY-MM-DD",
      "time": "HH:mm" or null,
      "amount": 0.00,
      "type": "debit" | "credit",
      "merchant": "Name",
      "category": "food",
      "balanceAfter": 0.00,
      "referenceId": "629349184814" or null
    }
  ]
}
`;

    const prompt = `Today is ${todayIso}. Validate this image and extract any financial transactions and balance details according to the instructions (assume year ${currentYear} if no year is written on screen):`;

    // Gemini (main key) → Gemini (second key) → Groq vision, all with the same instructions
    // A global scan may be a screenshot or a diary page (one "Photos" button), so it always
    // carries the diary rules; they only apply when the AI sees handwriting.
    const system = systemInstruction + (global ? GLOBAL_SCAN_RULES + DIARY_SCAN_RULES : '');
    const parsed = await this.scanWithFallback(
      { kind: 'image', system, prompt, base64: base64Data, mimeType: mimeType || 'image/jpeg' },
      SCAN_IMAGE_BUDGET_MS,
    );

    if (!parsed) {
      this.logger.error('[AiService] No AI could read this image.');
      return {
        isValid: false,
        category: 'blurry_or_unreadable',
        rejectionReason: SCAN_BUSY_IMAGE_MESSAGE,
        finalDetectedBalance: null,
        transactions: [],
      };
    }

    try {
      if (typeof parsed === 'object') {
        const category = parsed.category || (parsed.isValid ? 'transaction_screenshot' : 'unrelated_image');
        const transactions: OcrTransactionExtracted[] = Array.isArray(parsed.transactions) ? parsed.transactions : [];

        // Safety Net: Sanitize dates so missing years or AI hallucinated past years (like 2023) are clamped to currentYear
        const MONTH_MAP: Record<string, number> = {
          jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
          jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
        };

        const sanitizedTransactions: OcrTransactionExtracted[] = transactions.map((t) => {
          let dateStr = (t.date || '').trim();
          let fixedDate = dateStr;

          const isoMatch = dateStr.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
          if (isoMatch) {
            let yr = parseInt(isoMatch[1], 10);
            const mo = parseInt(isoMatch[2], 10);
            const da = parseInt(isoMatch[3], 10);
            if (yr < currentYear - 1 || yr > currentYear + 1) {
              yr = currentYear;
            }
            fixedDate = `${yr}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
          } else {
            const textMatch = dateStr.match(/^(\d{1,2})\s*[-/.\s]?\s*([a-zA-Z]+)(?:\s*[-/.\s]?\s*(\d{2,4}))?$/);
            if (textMatch) {
              const da = parseInt(textMatch[1], 10);
              const mName = textMatch[2].toLowerCase().slice(0, 3);
              const mo = MONTH_MAP[mName] || (now.getMonth() + 1);
              let yr = textMatch[3] ? parseInt(textMatch[3], 10) : currentYear;
              if (yr < 100) yr += 2000;
              if (yr < currentYear - 1 || yr > currentYear + 1) yr = currentYear;
              fixedDate = `${yr}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
            } else {
              const d = new Date(dateStr);
              if (!isNaN(d.getTime())) {
                let yr = d.getFullYear();
                if (yr < currentYear - 1 || yr > currentYear + 1) yr = currentYear;
                fixedDate = `${yr}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              } else {
                fixedDate = todayIso;
              }
            }
          }

          return {
            ...t,
            date: fixedDate,
            referenceId: t.referenceId ? String(t.referenceId).trim() : null,
            balanceAfter: typeof t.balanceAfter === 'number' && !isNaN(t.balanceAfter) ? t.balanceAfter : null,
            ...(global ? normalizeScanHints(t) : {}),
          };
        });

        let rejectionReason = parsed.rejectionReason;
        if (!parsed.isValid || sanitizedTransactions.length === 0) {
          if (!rejectionReason) {
            if (category === 'selfie_or_portrait') {
              rejectionReason = 'The uploaded image appears to be a personal photo or selfie. Please upload a clear screenshot of your bank transactions or UPI receipt.';
            } else if (category === 'blurry_or_unreadable') {
              rejectionReason = 'The image is too blurry or low quality to read transaction details clearly. Please upload a sharper, clear screenshot.';
            } else if (category === 'empty_financial_screen') {
              rejectionReason = 'No transaction records were found on this screen. Please open your transaction history and upload a screenshot.';
            } else {
              rejectionReason = 'The uploaded image does not contain recognizable bank transactions. Please upload a valid bank or payment app screenshot.';
            }
          }
        }

        let finalBal = parsed.finalDetectedBalance;
        if (finalBal === undefined || finalBal === null) {
          // If statement table has balanceAfter, find the latest row with a balance
          for (let i = sanitizedTransactions.length - 1; i >= 0; i--) {
            const b = sanitizedTransactions[i].balanceAfter;
            if (typeof b === 'number' && !isNaN(b)) {
              finalBal = b;
              break;
            }
          }
        }

        return {
          isValid: !!parsed.isValid && sanitizedTransactions.length > 0,
          category,
          rejectionReason: (parsed.isValid && sanitizedTransactions.length > 0) ? null : rejectionReason,
          finalDetectedBalance: typeof finalBal === 'number' ? finalBal : null,
          transactions: sanitizedTransactions,
          ...(global ? normalizeScanSource(opts.diary ? { ...parsed, sourceType: 'handwritten' } : parsed) : {}),
        };
      }
    } catch (err: any) {
      this.logger.error(`[AiService] Vision OCR parsing exception: ${err?.message || err}`);
    }

    return {
      isValid: false,
      category: 'unrelated_image',
      rejectionReason: 'Could not process this image. Please upload a clear screenshot of your bank transaction history.',
      finalDetectedBalance: null,
      transactions: [],
    };
  }
}

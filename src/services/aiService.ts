import { BACKEND_URL } from '../config/api';
import { tokenStore } from './tokenStore';
import type { SanitizedTransaction } from './sanitizer';
import { aiStatus, AiUnavailableError } from './aiStatusService';

// Chatbot interface
export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp?: number;
  isEdited?: boolean;
}

export interface ChatContext {
  user?: {
    name?: string | null;
    email?: string | null;
    gender?: string | null;
    dob?: string | null;
    occupation?: string | null;
    currentIncome?: number | null;
    incomeSourcesCount?: number | null;
  };
  /** Plain-language pay cycle (see utils/cycleLabels cycleSummaryForAI). */
  payCycle?: string;
  totalBalance?: number;
  accounts?: Array<{
    bankName: string;
    accountType: string;
    balance: number;
    accountNumberEnding?: string;
  }>;
  savingsGoals?: Array<{
    name: string;
    target: number;
    current: number;
    targetDate?: string | number;
  }>;
  budgets?: Array<{ category: string; limit: number; spent: number }>;
  recentTransactions?: SanitizedTransaction[];
}

export const askChatbot = async (
  question: string,
  history: ChatMessage[],
  currentContext: ChatContext
): Promise<string> => {
  const token = tokenStore.getAccessToken();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    const res = await fetch(`${BACKEND_URL}/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        question,
        history: history.map((m) => ({
          role: m.role,
          content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
        })),
        context: currentContext,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data && typeof data.answer === 'string') {
        return data.answer;
      } else if (data && typeof data.answer === 'object') {
        return JSON.stringify(data.answer);
      } else if (data && data.answer) {
        return String(data.answer);
      }
    }

    const errJson = await res.json().catch(() => ({}));
    console.warn('[AI Service] Backend AI Chat returned non-OK status:', res.status, errJson);

    // Busy (free AI limits hit) or paused by an admin: the chat screen swaps its input for the notice
    if (res.status === 503 && aiStatus.report(errJson)) {
      throw new AiUnavailableError('chat', errJson?.message);
    }

    if (res.status === 401 || res.status === 403) {
      return "Your session may have expired. Please sign in again to chat with Regent AI.";
    }

    if (res.status === 429) {
      if (errJson?.code === 'AI_DAILY_LIMIT' && typeof errJson.message === 'string') {
        return errJson.message;
      }
      return "Regent AI is currently receiving a high volume of requests. Please wait a moment and try again.";
    }

    return "I'm temporarily having trouble connecting to my financial intelligence service. Please check your connection and try again in a moment.";
  } catch (backendErr: any) {
    if (backendErr instanceof AiUnavailableError) throw backendErr;
    console.error('[AI Service] Backend AI Chat error:', backendErr);
    return "I couldn't reach the financial intelligence service right now. Please check your network connection and try again.";
  }
};

// 3. Statement Parsing
export const parseStatementTextWithAI = async (text: string): Promise<any[]> => {
  const token = tokenStore.getAccessToken();

  try {
    const response = await fetch(`${BACKEND_URL}/ai/parse-statement`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ text }),
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      if (response.status === 503 && aiStatus.report(errJson)) throw new AiUnavailableError('statement', errJson.message);
      throw new Error(errJson.message || 'Backend AI statement parsing failed.');
    }

    const data = await response.json();
    return data.transactions || [];
  } catch (error: any) {
    console.error('[AI Service] Backend parse-statement error:', error);
    throw new Error(error.message || 'Failed to parse statement using backend AI.');
  }
};

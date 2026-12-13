/** Server side of email reading (backend/src/sync/email/mailbox.controller.ts). */
import { apiFetch } from '../apiClient';
import { mmkvStorage } from '../../db/mmkv';
import type { EmailSender } from './mailCore';

const SENDERS_KEY = 'mail_senders_v1';

export interface Mailbox {
  id: string;
  provider: 'gmail' | 'outlook' | 'forward';
  address: string | null;
  forwardAddress: string | null;
  forwardVerified: boolean;
  historyDays: number;
  connectedAt: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  status: 'active' | 'paused';
  bankProfileIds: string[];
}

export interface EmailAvailability {
  available: boolean;
  providers: ('gmail' | 'outlook')[];
}

export interface EmailIngestItem {
  emailId: string;
  senderDomain: string;
  dkimPass: boolean;
  type: 'debit' | 'credit';
  amount: number;
  merchant: string;
  timestamp: number;
  timeApprox: boolean;
  accountSuffix?: string;
  referenceId?: string;
  counterpartyKey?: string;
  kind?: string;
  confidence?: number;
  templateKey?: string;
  availableBalance?: number;
}

export interface IngestResult {
  success: boolean;
  added?: number;
  needsReview?: number;
  attached?: number;
  merged?: number;
  alreadyRecorded?: number;
  review?: number;
  unassigned?: number;
  ignored?: number;
  rejected?: number;
  reason?: string;
}

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.message || `Request failed (${res.status})`);
  return body as T;
}

export const mailApi = {
  /** The bank sender list; the last copy is kept for when the server can't be reached. */
  async senders(): Promise<EmailSender[]> {
    try {
      const data = await json<{ version: number; senders: EmailSender[] }>(await apiFetch('/mail/senders'));
      if (Array.isArray(data.senders) && data.senders.length > 0) {
        mmkvStorage.setObject(SENDERS_KEY, data.senders);
        return data.senders;
      }
    } catch {}
    return mmkvStorage.getObject<EmailSender[]>(SENDERS_KEY) || [];
  },

  /** Whether this account may use Bank emails yet (server rollout, email-rollout.ts). */
  async availability(): Promise<EmailAvailability> {
    return json<EmailAvailability>(await apiFetch('/mail/availability'));
  },

  async list(): Promise<Mailbox[]> {
    return json<Mailbox[]>(await apiFetch('/mail/connections'));
  },

  async connect(body: { provider: 'gmail' | 'outlook'; address: string; bankProfileIds: string[]; historyDays: number }): Promise<Mailbox> {
    return json<Mailbox>(
      await apiFetch('/mail/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  },

  async update(id: string, body: { bankProfileIds?: string[]; status?: 'active' | 'paused'; lastError?: string }): Promise<Mailbox> {
    return json<Mailbox>(
      await apiFetch(`/mail/connections/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  },

  async disconnect(id: string): Promise<void> {
    await json(await apiFetch(`/mail/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }));
  },

  /** "Which account?": puts a row an email saved without an account on the chosen one. */
  async assignAccount(body: {
    ledger: 'transactions' | 'income';
    id: string;
    bankProfileId: string;
    notificationId?: string;
    resolve?: boolean;
  }): Promise<{ success: boolean; already: boolean }> {
    return json(
      await apiFetch('/mail/assign-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  },

  async ingest(mailboxId: string, items: EmailIngestItem[]): Promise<IngestResult> {
    return json<IngestResult>(
      await apiFetch('/mail/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mailboxId, items }),
      }),
    );
  },
};

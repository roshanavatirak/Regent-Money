/** What the Gmail and Outlook readers share, so checks and screens treat both the same way. */
import type { EmailBody, EmailHeaders, EmailSender } from './mailCore';

export type MailReadErrorCode = 'unavailable' | 'cancelled' | 'scope_denied' | 'signed_out' | 'account_changed' | 'network' | 'api';

export class MailReadError extends Error {
  constructor(
    public code: MailReadErrorCode,
    message?: string
  ) {
    super(message || code);
  }
}

export type PhoneMailProvider = 'gmail' | 'outlook';

export interface MailReader {
  isSupported(): boolean;
  /** Provider sign-in and consent screens; returns the mailbox address. */
  connect(): Promise<string>;
  /** Access token for `address` without any screen (also in the background). */
  accessToken(address: string): Promise<string>;
  forgetToken(token: string): Promise<void>;
  revoke(address: string): Promise<void>;
  /** The provider's search for mail from these senders since `afterMs`. */
  query(senders: EmailSender[], afterMs: number): string;
  listIds(token: string, query: string): Promise<string[]>;
  /** Sender, identity, time and authentication results only: never the content. */
  readHeaders(token: string, id: string): Promise<EmailHeaders>;
  /** The content. Only called once readHeaders showed a bank sender that passed DKIM. */
  readBody(token: string, id: string): Promise<EmailBody>;
}

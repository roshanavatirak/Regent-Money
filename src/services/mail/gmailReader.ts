/**
 * Gmail on the phone (docs/plans/email-reading.md). Read-only access with the same Google
 * sign-in the app uses for login; Google Play services keeps the token fresh, so no refresh
 * token is stored. Only mail from bank senders is ever listed or opened.
 */
import { Platform } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import { getGoogleWebClientId } from '../../config/auth';
import { decodeGmailMessage, gmailQuery, type EmailBody, type EmailHeaders, type GmailMessage } from './mailCore';
import { MailReadError, type MailReader } from './mailReaderTypes';

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
/** Most messages read in one check (a 90-day first read can hold many alerts). */
const MAX_MESSAGES = 500;

function signinModule(): any | null {
  if (Platform.OS !== 'android' || isRunningInExpoGo()) return null;
  try {
    return require('@react-native-google-signin/google-signin').GoogleSignin;
  } catch {
    return null;
  }
}

function configured(): any {
  const GoogleSignin = signinModule();
  if (!GoogleSignin) throw new MailReadError('unavailable');
  GoogleSignin.configure({ webClientId: getGoogleWebClientId(), offlineAccess: false, scopes: [GMAIL_SCOPE] });
  return GoogleSignin;
}

export const gmailReader: MailReader = {
  query: gmailQuery,

  isSupported(): boolean {
    return !!signinModule();
  },

  /**
   * Shows Google's account list and consent screen for read-only Gmail access. Returns the
   * chosen address. The user may untick Gmail on Google's screen: that is `scope_denied`.
   */
  async connect(): Promise<string> {
    const GoogleSignin = configured();
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Let the user pick any account on the phone, not only the one they log in with
    try {
      await GoogleSignin.signOut();
    } catch {}
    const res = await GoogleSignin.signIn();
    if (res?.type !== 'success' || !res.data) throw new MailReadError('cancelled');
    if (!(res.data.scopes || []).includes(GMAIL_SCOPE)) throw new MailReadError('scope_denied');
    return String(res.data.user?.email || '').toLowerCase();
  },

  /** A fresh access token for `address`, without any screen. Works in the background. */
  async accessToken(address: string): Promise<string> {
    const GoogleSignin = configured();
    let user = GoogleSignin.getCurrentUser();
    if (!user) {
      const silent = await GoogleSignin.signInSilently().catch(() => null);
      user = silent?.type === 'success' ? silent.data : null;
    }
    if (!user) throw new MailReadError('signed_out');
    if (String(user.user?.email || '').toLowerCase() !== address.toLowerCase()) throw new MailReadError('account_changed');
    if (!(user.scopes || []).includes(GMAIL_SCOPE)) throw new MailReadError('scope_denied');
    const tokens = await GoogleSignin.getTokens();
    if (!tokens?.accessToken) throw new MailReadError('signed_out');
    return tokens.accessToken;
  },

  /** Ends Gmail access for Regent (Google revokes the app's whole grant on this account). */
  async revoke(_address: string): Promise<void> {
    const GoogleSignin = signinModule();
    if (!GoogleSignin) return;
    try {
      await GoogleSignin.revokeAccess();
    } catch {}
    try {
      await GoogleSignin.signOut();
    } catch {}
  },

  /** Message ids matching `query` (bank senders only), Trash and Spam included. */
  async listIds(token: string, query: string): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({ q: query, maxResults: '100', includeSpamTrash: 'true' });
      if (pageToken) params.set('pageToken', pageToken);
      const data = await gmailGet(token, `${API}/messages?${params.toString()}`);
      for (const m of data.messages || []) ids.push(m.id);
      pageToken = data.nextPageToken;
    } while (pageToken && ids.length < MAX_MESSAGES);
    return ids.slice(0, MAX_MESSAGES);
  },

  /** Headers only (format=metadata): the content is not downloaded. */
  async readHeaders(token: string, id: string): Promise<EmailHeaders> {
    const params = new URLSearchParams({ format: 'metadata' });
    for (const h of ['From', 'Message-ID', 'Authentication-Results']) params.append('metadataHeaders', h);
    const msg: GmailMessage = await gmailGet(token, `${API}/messages/${encodeURIComponent(id)}?${params.toString()}`);
    const { from, messageId, authenticationResults, receivedAt } = decodeGmailMessage(msg);
    return { from, messageId, authenticationResults, receivedAt };
  },

  async readBody(token: string, id: string): Promise<EmailBody> {
    const msg: GmailMessage = await gmailGet(token, `${API}/messages/${encodeURIComponent(id)}?format=full`);
    const { html, text } = decodeGmailMessage(msg);
    return { html, text };
  },

  /** Drops a token Gmail refused, so the next accessToken() fetches a new one. */
  async forgetToken(token: string): Promise<void> {
    try {
      await signinModule()?.clearCachedAccessToken(token);
    } catch {}
  },
};

async function gmailGet(token: string, url: string): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new MailReadError('network');
  }
  if (res.status === 401) throw new MailReadError('signed_out', 'token_rejected');
  if (res.status === 403) throw new MailReadError('scope_denied');
  if (!res.ok) throw new MailReadError('api', `gmail_${res.status}`);
  return res.json();
}

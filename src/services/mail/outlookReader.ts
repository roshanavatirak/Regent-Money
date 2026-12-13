/**
 * Outlook / Hotmail / Microsoft 365 on the phone (docs/plans/email-reading.md, Phase 3).
 * Microsoft sign-in in the browser with PKCE (no client secret), read-only `Mail.Read`.
 * Microsoft has no on-phone token service like Google Play services, so the refresh token is
 * kept in the Android Keystore through react-native-keychain, one entry per mailbox address.
 * Only mail matching the bank senders is ever searched or opened.
 */
import { Platform } from 'react-native';
import * as Keychain from 'react-native-keychain';
import { decodeGraphMessage, outlookSearch, type EmailBody, type EmailHeaders, type GraphMessage } from './mailCore';
import { MailReadError, type MailReader } from './mailReaderTypes';

const AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const DISCOVERY = {
  authorizationEndpoint: `${AUTHORITY}/authorize`,
  tokenEndpoint: `${AUTHORITY}/token`,
};
const GRAPH = 'https://graph.microsoft.com/v1.0/me';
/** offline_access gives the refresh token; User.Read gives the signed-in address. */
const SCOPES = ['openid', 'offline_access', 'User.Read', 'Mail.Read'];
const KEY_PREFIX = 'regent_mail_outlook_';
const MAX_MESSAGES = 500;
/** Headers first; the body only for a bank sender that passed DKIM. */
const SELECT_HEADERS = 'id,from,internetMessageId,receivedDateTime,internetMessageHeaders';
const SELECT_BODY = 'id,body';

const clientId = (): string => process.env.EXPO_PUBLIC_MS_CLIENT_ID || '';

/** Access tokens in memory only (about an hour each). */
const cache = new Map<string, { token: string; expiresAt: number }>();

function authModules(): { AuthSession: any; WebBrowser: any } | null {
  if (Platform.OS !== 'android' || !clientId()) return null;
  try {
    return { AuthSession: require('expo-auth-session'), WebBrowser: require('expo-web-browser') };
  } catch {
    return null;
  }
}

const keyFor = (address: string) => KEY_PREFIX + address.toLowerCase().replace(/[^a-z0-9]/g, '_');

async function saveRefresh(address: string, refreshToken: string): Promise<void> {
  await Keychain.setGenericPassword('outlook', refreshToken, {
    service: keyFor(address),
    accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

async function loadRefresh(address: string): Promise<string | null> {
  try {
    const c = await Keychain.getGenericPassword({ service: keyFor(address) });
    return c ? c.password : null;
  } catch {
    return null;
  }
}

/** Swaps a refresh token for an access token. Microsoft sends a new refresh token each time. */
async function redeem(params: Record<string, string>): Promise<{ accessToken: string; refreshToken?: string; expiresIn: number }> {
  let res: Response;
  try {
    res = await fetch(DISCOVERY.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId(), scope: SCOPES.join(' '), ...params }).toString(),
    });
  } catch {
    throw new MailReadError('network');
  }
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    // invalid_grant: password changed, access removed, or the token expired after 90 days unused
    throw new MailReadError(body?.error === 'invalid_grant' || body?.error === 'interaction_required' ? 'signed_out' : 'api', body?.error);
  }
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresIn: Number(body.expires_in) || 3600 };
}

async function graphGet(token: string, url: string, extra?: Record<string, string>): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, ...(extra || {}) } });
  } catch {
    throw new MailReadError('network');
  }
  if (res.status === 401) throw new MailReadError('signed_out', 'token_rejected');
  if (res.status === 403) throw new MailReadError('scope_denied');
  if (!res.ok) throw new MailReadError('api', `graph_${res.status}`);
  return res.json();
}

export const outlookReader: MailReader = {
  query: outlookSearch,

  /** False when the build has no Microsoft app id (EXPO_PUBLIC_MS_CLIENT_ID) or isn't Android. */
  isSupported(): boolean {
    return !!authModules();
  },

  /** Microsoft's sign-in page in the browser. Returns the signed-in address. */
  async connect(): Promise<string> {
    const m = authModules();
    if (!m) throw new MailReadError('unavailable');
    const { AuthSession } = m;
    const redirectUri = AuthSession.makeRedirectUri({ scheme: 'regentmoney', path: 'auth/outlook' });
    const request = new AuthSession.AuthRequest({
      clientId: clientId(),
      scopes: SCOPES,
      redirectUri,
      usePKCE: true,
      prompt: AuthSession.Prompt.SelectAccount,
    });
    const result = await request.promptAsync(DISCOVERY);
    if (result.type !== 'success') {
      if (result.type === 'error') {
        const err = String(result.params?.error || '');
        throw new MailReadError(err === 'access_denied' ? 'scope_denied' : 'api', err);
      }
      throw new MailReadError('cancelled');
    }
    const tokens = await redeem({
      grant_type: 'authorization_code',
      code: String(result.params.code),
      redirect_uri: redirectUri,
      code_verifier: String(request.codeVerifier || ''),
    });
    if (!tokens.refreshToken) throw new MailReadError('api', 'no_refresh_token');
    const me = await graphGet(tokens.accessToken, `${GRAPH}?$select=mail,userPrincipalName`);
    const address = String(me.mail || me.userPrincipalName || '').toLowerCase();
    if (!address) throw new MailReadError('api', 'no_address');
    await saveRefresh(address, tokens.refreshToken);
    cache.set(address, { token: tokens.accessToken, expiresAt: Date.now() + (tokens.expiresIn - 120) * 1000 });
    return address;
  },

  /** A fresh access token for `address`, without any screen. Works in the background. */
  async accessToken(address: string): Promise<string> {
    const key = address.toLowerCase();
    const hit = cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.token;
    if (!clientId()) throw new MailReadError('unavailable');
    const refresh = await loadRefresh(key);
    if (!refresh) throw new MailReadError('signed_out');
    const t = await redeem({ grant_type: 'refresh_token', refresh_token: refresh });
    if (t.refreshToken && t.refreshToken !== refresh) await saveRefresh(key, t.refreshToken).catch(() => undefined);
    cache.set(key, { token: t.accessToken, expiresAt: Date.now() + (t.expiresIn - 120) * 1000 });
    return t.accessToken;
  },

  async forgetToken(token: string): Promise<void> {
    for (const [k, v] of cache) if (v.token === token) cache.delete(k);
  },

  /**
   * Forgets this phone's access. Microsoft has no token-revoke call for personal accounts: the
   * user can remove Regent at account.microsoft.com → Privacy → Apps and services.
   */
  async revoke(address: string): Promise<void> {
    cache.delete(address.toLowerCase());
    try {
      await Keychain.resetGenericPassword({ service: keyFor(address) });
    } catch {}
  },

  /** Ids of messages matching the KQL `search` (bank senders only), all folders. */
  async listIds(token: string, search: string): Promise<string[]> {
    const ids: string[] = [];
    let url: string | undefined = `${GRAPH}/messages?$search=${encodeURIComponent(`"${search}"`)}&$select=id&$top=50`;
    while (url && ids.length < MAX_MESSAGES) {
      const data: any = await graphGet(token, url);
      for (const m of data.value || []) ids.push(m.id);
      url = data['@odata.nextLink'];
    }
    return ids.slice(0, MAX_MESSAGES);
  },

  async readHeaders(token: string, id: string): Promise<EmailHeaders> {
    const msg: GraphMessage = await graphGet(token, `${GRAPH}/messages/${encodeURIComponent(id)}?$select=${SELECT_HEADERS}`);
    const { from, messageId, authenticationResults, receivedAt } = decodeGraphMessage(msg);
    return { from, messageId, authenticationResults, receivedAt };
  },

  async readBody(token: string, id: string): Promise<EmailBody> {
    const msg: GraphMessage = await graphGet(token, `${GRAPH}/messages/${encodeURIComponent(id)}?$select=${SELECT_BODY}`);
    const { html, text } = decodeGraphMessage(msg);
    return { html, text };
  },
};

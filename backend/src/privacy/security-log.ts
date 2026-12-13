/**
 * Which requests go into the one-year security log (DPDP Rules 2025, Rule 6), and under what name.
 * Pure functions so they can be tested without a server.
 */

export interface RouteRule {
  method: string;
  /** Path after the API prefix, without query string, e.g. "auth/login". ":id" matches one segment. */
  path: string;
  event: string;
}

export const LOGGED_ROUTES: RouteRule[] = [
  { method: 'POST', path: 'auth/signup', event: 'signup' },
  { method: 'POST', path: 'auth/login', event: 'login' },
  { method: 'POST', path: 'auth/google', event: 'login_google' },
  { method: 'POST', path: 'auth/google/complete', event: 'signup_google' },
  { method: 'POST', path: 'auth/forgot-password', event: 'password_reset_request' },
  { method: 'POST', path: 'auth/reset-password', event: 'password_reset' },
  { method: 'POST', path: 'auth/password/code', event: 'password_code_request' },
  { method: 'POST', path: 'auth/password/code/verify', event: 'password_code_check' },
  { method: 'POST', path: 'auth/password', event: 'password_set' },
  { method: 'PATCH', path: 'auth/accept-terms', event: 'consent_given' },
  { method: 'PATCH', path: 'auth/profile', event: 'profile_change' },
  { method: 'POST', path: 'auth/logout-all', event: 'logout_all' },
  { method: 'POST', path: 'auth/account/request-deletion', event: 'deletion_request' },
  { method: 'GET', path: 'privacy/summary', event: 'data_summary_viewed' },
  { method: 'POST', path: 'privacy/requests', event: 'rights_request' },
  { method: 'PUT', path: 'privacy/nominee', event: 'nominee_set' },
  { method: 'DELETE', path: 'privacy/nominee', event: 'nominee_removed' },
  // Bank emails: consent to read a mailbox, changes to it, and withdrawal (the address isn't logged)
  { method: 'POST', path: 'mail/connections', event: 'mailbox_connected' },
  { method: 'PATCH', path: 'mail/connections/:id', event: 'mailbox_changed' },
  { method: 'DELETE', path: 'mail/connections/:id', event: 'mailbox_disconnected' },
  { method: 'POST', path: 'admin/privacy/breaches', event: 'admin_breach_notice' },
  { method: 'PATCH', path: 'admin/privacy/requests/:id', event: 'admin_rights_request_update' },
];

/** "/api/v1/auth/login?x=1" → "auth/login" style path, lower case, no slashes at the ends. */
export function normalisePath(url: string): string {
  const noQuery = (url || '').split('?')[0].split('#')[0];
  return noQuery.replace(/^\/+|\/+$/g, '').toLowerCase();
}

function matches(rulePath: string, path: string): boolean {
  const want = rulePath.split('/');
  const got = path.split('/');
  // The rule may sit under a prefix (e.g. "api/"): compare from the end
  if (got.length < want.length) return false;
  const tail = got.slice(got.length - want.length);
  return want.every((seg, i) => seg === ':id' ? !!tail[i] : seg === tail[i]);
}

/** The event name for a request, or null when it isn't logged. Every other admin write is logged too. */
export function eventFor(method: string, url: string): string | null {
  const m = (method || '').toUpperCase();
  const path = normalisePath(url);
  for (const rule of LOGGED_ROUTES) {
    if (rule.method === m && matches(rule.path, path)) return rule.event;
  }
  if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS' && /(^|\/)admin\//.test(path + '/')) return 'admin_action';
  return null;
}

/** Email or phone a sign-in or sign-up names, so failed attempts against an account can be traced. */
export function identifierOf(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const raw = b.email ?? b.emailOrMobile;
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  return v ? v.slice(0, 254) : null;
}

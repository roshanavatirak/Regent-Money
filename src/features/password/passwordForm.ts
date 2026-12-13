// Plain helpers for the Set / Change password screen (src/navigation/PasswordScreen.tsx).
// The server checks the same rules (backend/src/auth/password-code.ts); these only give quick feedback.

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const CODE_LENGTH = 6;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Why a new password can't be saved, or null when it's fine. */
export function passwordProblem(password: string, email?: string | null): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (!password.trim()) return 'Your password can’t be only spaces.';
  if (email && password.trim().toLowerCase() === email.trim().toLowerCase()) {
    return 'Your password can’t be your email address.';
  }
  return null;
}

/** True when the password is fine and the confirm box matches it. */
export function canSavePassword(password: string, confirm: string, email?: string | null): boolean {
  return !passwordProblem(password, email) && password === confirm;
}

/** Keeps only digits, at most 6. Pasting "849 084" or "Code: 849084" gives "849084". */
export function cleanCode(text: string): string {
  return text.replace(/\D/g, '').slice(0, CODE_LENGTH);
}

/** 42 -> "0:42", 75 -> "1:15". */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Long waits (the daily limit) read better in hours. */
export function formatWait(seconds: number): string {
  if (seconds >= 3600) {
    const hours = Math.ceil(seconds / 3600);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  return formatCountdown(seconds);
}

/** Title and subtitle of the Password row in Settings. */
export function passwordRowCopy(
  user: { hasPassword?: boolean; passwordChangedAt?: number | null; authProvider?: string } | null,
  now: number = Date.now(),
): { title: string; subtitle: string; isNew: boolean } {
  if (!user?.hasPassword) {
    return { title: 'Set a password', subtitle: 'Also log in with email and password', isNew: true };
  }
  const parts: string[] = [];
  if (user.passwordChangedAt) parts.push(`Last changed ${shortDate(user.passwordChangedAt, now)}`);
  if (user.authProvider === 'google') parts.push('Google sign-in still works');
  return { title: 'Change password', subtitle: parts.join(' · ') || 'Email and password', isNew: false };
}

/** "12 Nov", or "12 Nov 2025" when it isn't this year. */
export function shortDate(at: number, now: number = Date.now()): string {
  const d = new Date(at);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date(now).getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "rohan.k@gmail.com" -> "r•••••k@gmail.com" (same as the server's). */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••••';
  const local = email.slice(0, at);
  const domain = email.slice(at);
  if (local.length <= 2) return `${local[0]}•••••${domain}`;
  return `${local[0]}•••••${local[local.length - 1]}${domain}`;
}

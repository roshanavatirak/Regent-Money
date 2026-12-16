// src/services/consentVersions.ts
//
// Whether someone who agreed before must agree again (DPDP Act 2023: fresh consent for a
// material change to the notice, and the 18+ confirmation for every account).

// No imports, so node --test can run consentVersions.test.ts directly.

/** -1, 0 or 1 for dotted version numbers ("2.4" < "2.10"). Unreadable parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number(n) || 0);
  const pb = b.split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

interface ConsentFields {
  termsVersion?: string | null;
  privacyVersion?: string | null;
  ageConfirmedAt?: number | null;
}

/**
 * True when the server says the person last agreed to versions older than the ones this app
 * shows, or never confirmed they are 18 or older.
 *
 * Fields the server didn't send (an older server, or a profile cached before this update) never
 * trigger it, so nobody is asked in a loop. A newer version agreed on another phone doesn't
 * either: only older ones do.
 */
export function consentIsOutdated(user: ConsentFields, current: { terms: string; privacy: string }): boolean {
  if (user.termsVersion === undefined && user.privacyVersion === undefined && user.ageConfirmedAt === undefined) return false;
  if (!user.ageConfirmedAt) return true;
  if (!user.termsVersion || compareVersions(user.termsVersion, current.terms) < 0) return true;
  if (!user.privacyVersion || compareVersions(user.privacyVersion, current.privacy) < 0) return true;
  return false;
}

/** A profile without its agreement fields, so merging it keeps the agreement already on the phone. */
export function withoutConsent<T extends object>(profile: T): T {
  const copy = { ...profile } as Record<string, unknown>;
  for (const key of ['termsAccepted', 'termsAcceptedAt', 'termsVersion', 'privacyVersion', 'ageConfirmedAt']) delete copy[key];
  return copy as T;
}

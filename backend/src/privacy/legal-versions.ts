/**
 * Versions of the Terms of service and Privacy policy the app shows today.
 *
 * Keep in step with src/constants/legalContent.ts in the app. The app records the versions it
 * actually displayed when the person agreed, so a mismatch never blocks anyone: it only means
 * the record says which text they saw.
 */
export const CURRENT_TERMS_VERSION = '2.5';
export const CURRENT_PRIVACY_VERSION = '2.10';

/**
 * Languages a notice may be shown in: English and the 22 of the Eighth Schedule (DPDP Act s.5(3)).
 * ISO 639 codes; the app offers a subset of these.
 */
export const NOTICE_LANGUAGES = [
  'en', 'as', 'bn', 'brx', 'doi', 'gu', 'hi', 'kn', 'ks', 'kok', 'mai', 'ml',
  'mni', 'mr', 'ne', 'or', 'pa', 'sa', 'sat', 'sd', 'ta', 'te', 'ur',
] as const;

/** A notice language code as sent by the app, or null when it isn't one of NOTICE_LANGUAGES. */
export function cleanLanguage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return (NOTICE_LANGUAGES as readonly string[]).includes(v) ? v : null;
}

const VERSION_RE = /^\d{1,3}(\.\d{1,3}){0,2}$/;

/** A version string as sent by the app, or null when it is missing or malformed. */
export function cleanVersion(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return VERSION_RE.test(v) ? v : null;
}

/** Short free-text field (app version, source), trimmed and bounded. */
export function cleanShort(value: unknown, max = 40): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().slice(0, max);
  return v || null;
}

/**
 * Age in whole years for a date of birth written DD/MM/YYYY (or with - or .), as the app stores it.
 * Null when the date can't be read or is in the future.
 */
export function ageFromDob(dob: string, now: Date = new Date()): number | null {
  const m = dob.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const birth = new Date(Date.UTC(year, month - 1, day));
  if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month - 1 || birth.getUTCDate() !== day) return null;
  if (birth.getTime() > now.getTime()) return null;
  let age = now.getUTCFullYear() - year;
  const beforeBirthday =
    now.getUTCMonth() < month - 1 || (now.getUTCMonth() === month - 1 && now.getUTCDate() < day);
  if (beforeBirthday) age -= 1;
  return age;
}

export const MINIMUM_AGE = 18;

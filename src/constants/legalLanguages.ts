// src/constants/legalLanguages.ts
//
// Languages the privacy notice and consent screens are available in. The DPDP Act 2023
// (s.5(3), s.6(3)) lets a person read the notice in English or any of the 22 languages in the
// Eighth Schedule. To add one: add it here, add its text in src/constants/legal/<code>.ts, and
// add it to the switch in legalContent.ts. Codes are ISO 639-1 where one exists.

export type LegalLanguage = 'en' | 'hi';

export const LEGAL_LANGUAGES: { code: LegalLanguage; label: string; english: string }[] = [
  { code: 'en', label: 'English', english: 'English' },
  { code: 'hi', label: 'हिंदी', english: 'Hindi' },
];

export const DEFAULT_LEGAL_LANGUAGE: LegalLanguage = 'en';

export function isLegalLanguage(v: unknown): v is LegalLanguage {
  return typeof v === 'string' && LEGAL_LANGUAGES.some((l) => l.code === v);
}

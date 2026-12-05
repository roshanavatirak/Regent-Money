// src/constants/legal/contact.ts
//
// The contact blocks at the end of the Privacy policy and the Terms of service, drawn as cards
// (Grievance Officer, emails, where to complain). Built from the live contact details, so they
// follow what the admin console sets.

import type { ContactInfo } from '../contactInfo';
import type { LegalLanguage } from '../legalLanguages';
import type { LegalContact, LegalContactRow } from '../legalContent';

interface ContactWords {
  officerRole: string;
  privacyAndComplaints: string;
  privacyQuestions: string;
  complaints: string;
  reply: string;
  inAppLabel: string;
  inAppValue: string;
  boardLabel: string;
  boardValue: string;
  fullPolicy: string;
  termsQuestions: string;
  privacyData: string;
  fullTerms: string;
}

const WORDS: Record<LegalLanguage, ContactWords> = {
  en: {
    officerRole: 'Grievance Officer',
    privacyAndComplaints: 'Privacy questions, requests and complaints',
    privacyQuestions: 'Privacy questions and requests',
    complaints: 'Complaints',
    reply: 'We reply within 24–48 hours',
    inAppLabel: 'Raise a complaint in the app',
    inAppValue: 'Privacy, then Your data rights',
    boardLabel: 'Not satisfied with our answer?',
    boardValue: 'You can complain to the Data Protection Board of India',
    fullPolicy: 'Full policy',
    termsQuestions: 'Questions about these terms',
    privacyData: 'Privacy, data and complaints',
    fullTerms: 'Full terms',
  },
  hi: {
    officerRole: 'शिकायत अधिकारी',
    privacyAndComplaints: 'प्राइवेसी से जुड़े सवाल, अनुरोध और शिकायतें',
    privacyQuestions: 'प्राइवेसी से जुड़े सवाल और अनुरोध',
    complaints: 'शिकायतें',
    reply: 'हम 24 से 48 घंटों में जवाब देते हैं',
    inAppLabel: 'ऐप में शिकायत करें',
    inAppValue: 'Privacy में "आपके डेटा अधिकार"',
    boardLabel: 'हमारे जवाब से संतुष्ट नहीं हैं?',
    boardValue: 'आप भारत के डेटा संरक्षण बोर्ड में शिकायत कर सकते हैं',
    fullPolicy: 'पूरी पॉलिसी',
    termsQuestions: 'इन शर्तों के बारे में सवाल',
    privacyData: 'प्राइवेसी, डेटा और शिकायतें',
    fullTerms: 'पूरी शर्तें',
  },
};

const words = (lang: LegalLanguage): ContactWords => WORDS[lang] ?? WORDS.en;

/** "Roshan Avatirak, RAO DEV STUDIOS" → name and organisation; no comma → name only. */
export function splitOfficer(officer: string): { name: string; org?: string } {
  const at = officer.indexOf(',');
  if (at < 0) return { name: officer.trim() };
  const name = officer.slice(0, at).trim();
  const org = officer.slice(at + 1).trim();
  return org ? { name, org } : { name };
}

const email = (icon: LegalContactRow['icon'], label: string, to: string): LegalContactRow => ({
  icon,
  label,
  value: to,
  action: { kind: 'email', to },
});

/** Privacy policy: Grievance Officer card, then complaint routes and the full policy. */
export function privacyContact(c: ContactInfo, lang: LegalLanguage): LegalContact {
  const w = words(lang);
  const officer = splitOfficer(c.grievanceOfficer);
  const sameInbox = c.privacy.trim().toLowerCase() === c.grievance.trim().toLowerCase();
  return {
    officer: { role: w.officerRole, ...officer },
    primary: sameInbox
      ? [email('mail', w.privacyAndComplaints, c.privacy)]
      : [email('mail', w.privacyQuestions, c.privacy), email('mail', w.complaints, c.grievance)],
    reply: w.reply,
    more: [
      { icon: 'complaint', label: w.inAppLabel, value: w.inAppValue, action: { kind: 'dataRights' } },
      { icon: 'board', label: w.boardLabel, value: w.boardValue },
      { icon: 'link', label: w.fullPolicy, value: c.privacyUrl.replace(/^https?:\/\//i, ''), action: { kind: 'url', url: c.privacyUrl } },
    ],
  };
}

/** Terms of service: the support address, where privacy questions go, and the full terms online. */
export function termsContact(c: ContactInfo, lang: LegalLanguage): LegalContact {
  const w = words(lang);
  return {
    primary: [email('mail', w.termsQuestions, c.support), email('privacy', w.privacyData, c.privacy)],
    more: [{ icon: 'link', label: w.fullTerms, value: c.termsUrl.replace(/^https?:\/\//i, ''), action: { kind: 'url', url: c.termsUrl } }],
  };
}

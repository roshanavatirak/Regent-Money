// src/constants/legalContent.ts
//
// All Terms of service and Privacy policy wording lives here.
// Edit this file to change the documents; the screens only display it.
//
// IMPORTANT: have this wording reviewed by a lawyer before release, and keep it
// true to how the app actually works. Translations (src/constants/legal/<code>.ts) must say the
// same thing: change them together.

import { DEFAULT_CONTACT_INFO } from './contactInfo';
import type { ContactInfo } from './contactInfo';
import type { LegalLanguage } from './legalLanguages';
import { buildPrivacyHi, buildTermsHi, LEGAL_CHANGES_HI } from './legal/hi';
import { privacyContact, termsContact } from './legal/contact';

export interface LegalPoint {
  title: string;
  text: string;
}

/** What a contact row does when tapped. */
export type LegalContactAction = { kind: 'email'; to: string } | { kind: 'url'; url: string } | { kind: 'dataRights' };

export interface LegalContactRow {
  icon: 'mail' | 'complaint' | 'board' | 'link' | 'privacy';
  label: string;
  value: string;
  action?: LegalContactAction;
}

/** The contact block at the end of a document, drawn as cards instead of paragraphs. */
export interface LegalContact {
  /** The Grievance Officer card (Privacy policy only) */
  officer?: { role: string; name: string; org?: string };
  /** Rows inside the officer card, or the main card when there's no officer */
  primary: LegalContactRow[];
  /** "We reply within…" badge under the officer card */
  reply?: string;
  /** Further rows in a separate card */
  more?: LegalContactRow[];
}

export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  points?: LegalPoint[];
  /** A list drawn as rows: name on top, what it's for under it (e.g. service providers) */
  list?: LegalPoint[];
  /** A small note under the list */
  note?: string;
  /** Drawn as contact cards in place of the paragraphs, which stay as the plain-text version */
  contact?: LegalContact;
}

export interface LegalDocument {
  title: string;
  version: string;
  effective: string;
  /** Three or four plain lines shown first, in the "In short" card. */
  summary: string[];
  sections: LegalSection[];
}

export const LEGAL_PUBLISHER = 'Regent Money by RAO DEV STUDIOS';
export const PRIVACY_POLICY_URL = 'https://raodevstudios.in/privacy';
export const TERMS_URL = 'https://raodevstudios.in/terms';
export const DELETE_ACCOUNT_URL = DEFAULT_CONTACT_INFO.deleteAccountUrl;

/**
 * Versions of the documents below. The app sends them when the person agrees, and asks again
 * when the server says they last agreed to an older one. Keep in step with
 * backend/src/privacy/legal-versions.ts. Raise a version only for a material change.
 */
export const TERMS_VERSION = '2.5';
export const PRIVACY_VERSION = '2.10';

/** What changed in the current versions, shown when someone who agreed to older ones is asked again. */
export function legalChanges(lang: LegalLanguage = 'en'): string[] {
  return lang === 'hi' ? LEGAL_CHANGES_HI : LEGAL_CHANGES;
}

export const LEGAL_CHANGES: string[] = [
  'You can now connect Gmail or Outlook so Regent adds payments from your bank’s emails. Only your bank’s emails are read, on your phone.',
  'We now list every service that handles your data, including where our database is (India) and our nightly encrypted backups.',
  'We explain what we collect at sign-up (including your phone number and date of birth), your Google profile photo, Regent chat history and bug-report screenshots, and how long we keep them.',
  'Payment detection can now also read other UPI apps found on your phone. That check happens on your phone.',
  'We explain the emails and notifications we send, and which ones you can turn off.',
  'The terms now cover fair use, planned maintenance, when we may suspend an account, our liability and Indian law.',
];

/**
 * The Terms, with the current contact addresses filled in (see useContactInfo).
 * TERMS is the same document with the built-in addresses.
 */
export function buildTerms(c: ContactInfo = DEFAULT_CONTACT_INFO, lang: LegalLanguage = 'en'): LegalDocument {
  if (lang === 'hi') return buildTermsHi(c, TERMS_VERSION);
  return {
  title: 'Terms of service',
  version: TERMS_VERSION,
  effective: 'December 2026',
  summary: [
    'Regent tracks your money. It can’t move it.',
    'Insights are for information, not financial advice.',
    'You keep your login safe; we keep your data private.',
  ],
  sections: [
    {
      heading: 'Using Regent',
      paragraphs: [
        'By creating an account or using Regent Money, you agree to these terms and to our privacy policy. If you don’t agree, please don’t use Regent.',
        'Regent is for people aged 18 and over. When you create an account, you confirm you are at least 18. We may close an account we learn belongs to someone younger, and delete its data.',
      ],
    },
    {
      heading: 'What Regent does',
      paragraphs: [
        'Regent reads bank transaction messages from the senders you add and turns them into a record of your spending, income and balances.',
      ],
      points: [
        { title: 'Not a bank', text: 'Regent is not a bank, broker or payment app. It never moves, holds or withdraws your money.' },
        { title: 'Bank messages only', text: 'Regent reads only transaction alerts from bank senders you add. It does not read personal messages or OTPs.' },
        { title: 'Your imports', text: 'Statements and screenshots you choose to import are processed to find transactions.' },
        {
          title: 'Microphone (optional)',
          text: 'Voice entry and the mic in Regent chat need microphone permission. The mic is on only while you are using it. Without this permission, you can still type everything.',
        },
      ],
    },
    {
      heading: 'Your account and security',
      paragraphs: [
        'Keep your login details and phone passcode safe. You are responsible for activity on your account.',
        'If you turn on fingerprint or face unlock, it is checked by your phone. Regent never receives your biometric data.',
      ],
    },
    {
      heading: 'Not financial advice',
      paragraphs: [
        'Balances, categories, budgets, insights and Regent chat answers are for your information only. They are not financial, tax, legal or investment advice. Talk to a qualified professional before big money decisions.',
        'Automatic tracking can miss or misread a transaction. Check important figures with your bank.',
      ],
    },
    {
      heading: 'Fair use',
      paragraphs: ['Use Regent only for your own money and within the law. Please don’t:'],
      list: [
        { title: 'Break or copy Regent', text: 'Reverse engineer, scrape, overload or attack the app or our servers, or get around its limits or security.' },
        { title: 'Misuse it', text: 'Use Regent for fraud or any illegal financial activity.' },
        { title: 'Pretend to be someone else', text: 'Create an account for another person, or use someone else’s details or messages.' },
      ],
    },
    {
      heading: 'Availability',
      paragraphs: [
        'We work to keep Regent running, but we can’t promise it will always be available or free of errors. We may pause it for maintenance or updates, and we tell you in the app when we do. We may change or remove features over time.',
      ],
    },
    {
      heading: 'Suspending or closing accounts',
      paragraphs: [
        'We may suspend or close an account that breaks these terms, puts other people or Regent at risk, or is used for fraud. Where we can, we tell you why. You can close your account at any time.',
      ],
    },
    {
      heading: 'Liability',
      paragraphs: [
        'Regent is provided as it is. As far as the law allows, we are not responsible for indirect losses, for a transaction that was missed or misread, or for decisions you make based on Regent’s balances, insights or chat answers.',
        'Where we are responsible, our total liability is limited to what you paid us for Regent in the 12 months before the claim. Regent is currently free. Nothing in these terms limits rights you have under Indian law that can’t be limited.',
      ],
    },
    {
      heading: 'Your data',
      paragraphs: [
        `How we collect, use and protect your data is explained in our privacy policy (${c.privacyUrl}).`,
        `To delete your account and its data, go to Settings, then Delete account, or email ${c.privacy} from your registered email address. Full steps: ${c.deleteAccountUrl}.`,
        'To see a summary of your data, correct it, name a nominee or raise a complaint, go to Privacy, then Your data rights.',
      ],
    },
    {
      heading: 'Changes to these terms',
      paragraphs: [
        'We may update these terms as Regent changes. When a change matters, we show you what changed in the app and ask you to agree again before you carry on. If you don’t agree, you can delete your account. Small fixes, like wording or contact details, apply when we publish them.',
      ],
    },
    {
      heading: 'Governing law',
      paragraphs: ['These terms are governed by the laws of India. Any dispute goes to the courts in India.'],
    },
    {
      heading: 'Contact',
      paragraphs: [`Questions about these terms: ${c.support}`],
      contact: termsContact(c, 'en'),
    },
  ],
  };
}

export const TERMS = buildTerms();

/** The Privacy policy, with the current contact addresses filled in. */
export function buildPrivacy(c: ContactInfo = DEFAULT_CONTACT_INFO, lang: LegalLanguage = 'en'): LegalDocument {
  if (lang === 'hi') return buildPrivacyHi(c, PRIVACY_VERSION);
  return {
  title: 'Privacy policy',
  version: PRIVACY_VERSION,
  effective: 'December 2026',
  summary: [
    'We read only bank messages and, if you turn them on, payment app notifications and bank emails, on your phone. Their text never leaves it.',
    'Your accounts and transactions sync to your Regent account.',
    'We never sell your data or show ads.',
  ],
  sections: [
    {
      heading: 'What we collect',
      points: [
        {
          title: 'Account details',
          text: 'Your name, email, phone number and date of birth, which you give when you create your account. We use your date of birth to confirm you are 18 or older, and keep it with your consent record. Regent never reads your phone number or SIM details from your device.',
        },
        {
          title: 'Bank messages',
          text: 'With your permission, Regent reads SMS from known bank senders and any you add, including in the background as they arrive. Each message is read on your phone; only the amount, type, merchant, date, last digits of the account, available balance and bank reference number are sent to your account. The message text never leaves your phone. Personal messages and OTPs are skipped.',
        },
        {
          title: 'Payment app notifications (optional)',
          text: 'If you turn on payment detection, Regent reads notifications from the payment and bank apps you switch on in the app: ones we list, such as Google Pay, PhonePe, Paytm and your bank’s app, and other UPI apps found on your phone. To find them, Regent checks on your phone which installed apps can make UPI payments; that list isn’t sent to us. Notifications are read in the background, including while your phone is locked. Each notification is read on your phone; only the amount, whether money was paid or received, who it was with, the app’s name, the time, the last digits of the account when shown, and the UPI reference number are sent to your account. The notification text never leaves your phone. Notifications from any other app are never read, including WhatsApp and other chat apps, email, and OTP messages. A list of recently detected payments is kept on your phone so you can see what was found.',
        },
        {
          title: 'Bank emails (optional)',
          text: 'If you connect Gmail or Outlook, Regent reads emails only from your bank’s known addresses, for the accounts you choose. It checks when you open the app and in the background, a few times an hour at most. Each email is read on your phone; only the amount, whether money was paid or received, who it was with, the time, the last digits of the account and the reference number are sent to your account, together with the mailbox address, which is kept encrypted. The email itself never leaves your phone, and no other email is ever opened. Regent never sends, deletes or changes your email. Your Gmail or Outlook sign-in stays on your phone. Regent’s use of information received from Google APIs follows the Google API Services User Data Policy, including the Limited Use requirements: Gmail data is used only to add your bank transactions, never for ads, never sold, never read by a person and never used to train AI.',
        },
        { title: 'Files you import', text: 'Statements and screenshots you choose to upload, to find the transactions in them. If a statement PDF is password protected, the password you enter is sent with it only to open that file; on your phone it is kept in the device’s secure keystore.' },
        {
          title: 'Your voice (optional)',
          text: 'With microphone permission, you can speak to Regent chat and to voice entry. The mic is on only while you are using it. In Regent chat, your speech is turned into text on your phone; the audio never leaves it, and the text is sent like any chat message. Voice entry also tries your phone first. If the phone can’t recognise speech, or you ask to speak again, your recording is sent once to a speech service to turn it into text. It is not stored and is deleted from your phone right after. The text may be sent to our AI providers to read the transaction.',
        },
        { title: 'Profile photo', text: 'A photo you add, or your Google profile photo if you sign in with Google.' },
        { title: 'Profile details', text: 'Things you add yourself, like gender, occupation and income.' },
        {
          title: 'Regent chat',
          text: 'Your conversations are saved to your account so you can come back to them. A chat is deleted 30 days after its last message, or 90 days after if you pin it.',
        },
        {
          title: 'Device and security',
          text: 'A push notification token so we can send you notifications, the device details and any screenshots in bug reports you choose to send, and a bot-protection check when you sign in.',
        },
        {
          title: 'How you found Regent',
          text: 'Once, after you sign in, the app records how it was installed: from a friend’s invite link, a promotion link, an ad, or the Play Store directly. This comes from Google Play’s install referrer. For invite and promotion links, Google Play Integrity also confirms the request came from the genuine app on a genuine device. We do not store your IP address, advertising ID or any device identifier for this. If a friend invited you, they see only a total number of friends who joined, never your name. There is no reward for inviting.',
        },
      ],
    },
    {
      heading: 'How we use it',
      paragraphs: [
        'To track your spending, income and balances; to answer your questions in Regent chat, which uses your balances, budgets and recent transactions; and to send the alerts you turn on.',
        'When a payment app, a bank email and your bank SMS tell us about the same payment, we match them so it is counted once. Your bank SMS or bank email, not the payment app, sets your account balance.',
        'We also email you about your account and Regent: a welcome email, service and policy notices, which go to every user, and product updates and security tips, which you can unsubscribe from with the link in each email. Notices about Regent, such as planned maintenance, are also sent as push notifications to everyone who allows notifications.',
      ],
    },
    {
      heading: 'Where it’s stored',
      paragraphs: [
        'Your data is kept on your phone and in your Regent account on our servers, so it’s there if you change phones. It travels over encrypted connections, and data on your phone is encrypted with keys held in the Android Keystore.',
        'We keep your data while your account is active. Transactions you delete are permanently erased from our servers after 30 days. Ones that came from a bank message, bank email or payment app notification may be kept for up to 60 days, so the same message isn’t added again. Screenshots in bug reports are deleted 30 days after the report is closed.',
        'Our database is backed up every night. Each backup is encrypted so only we can open it, and is deleted after 14 days, so data you delete can stay in a backup for up to 14 days more.',
        'We keep a security log of sign-ins, consent and account changes for one year, as the law asks, to detect and investigate misuse. It holds no email or IP address, only coded versions of them that can’t be turned back into the originals, and it is not deleted with your account.',
        'We also keep a record of when you agreed to these terms and this policy, and which versions, for as long as your account is open.',
      ],
    },
    {
      heading: 'Who we share it with',
      paragraphs: [
        'We never sell your data or share it with advertisers. We use these service providers only to run Regent for you:',
      ],
      list: [
        { title: 'Render', text: 'Our servers' },
        { title: 'Supabase', text: 'Our database, in India (Mumbai)' },
        { title: 'Upstash', text: 'Short-lived data for sign-in security, usage limits and sending emails' },
        { title: 'GitHub', text: 'Nightly encrypted database backups, deleted after 14 days' },
        { title: 'Google Gemini, Groq and Mistral', text: 'AI processing of Regent chat messages, voice entries, and statements and screenshots you import, together with the balances and transactions needed to answer' },
        { title: 'Sarvam AI, Groq and Google Gemini', text: 'Turning voice entry recordings into text, only when your phone can’t' },
        { title: 'Cloudinary', text: 'Profile photos and screenshots in bug reports' },
        { title: 'Brevo and Gmail', text: 'Emails: verification, password reset, notices and updates' },
        { title: 'Expo and Firebase Cloud Messaging', text: 'Push notifications' },
        { title: 'Google Sign-In', text: 'If you choose to sign in with Google' },
        { title: 'Gmail and Outlook', text: 'If you connect a mailbox: your phone reads your bank’s emails from it' },
        { title: 'Google Play', text: 'The install referrer and the Play Integrity check described above' },
        { title: 'Cloudflare Turnstile', text: 'Bot protection at sign-in' },
      ],
      note: 'Some of these providers may process data outside India.',
    },
    {
      heading: 'Your choices',
      points: [
        { title: 'SMS access', text: 'Turn off auto-tracking for a bank in the app, or revoke SMS access any time in your phone’s settings.' },
        {
          title: 'Payment app notifications',
          text: 'Off unless you turn it on. Turn it off, switch off single apps, or clear the list kept on your phone in Settings, then Payment apps. You can also remove Notification access in your phone’s settings. Transactions already added stay in your account until you delete them.',
        },
        {
          title: 'Bank emails',
          text: 'Off unless you connect a mailbox. Pause or disconnect it in Settings, then Bank emails. Disconnecting removes Regent’s access on your phone; you can also remove Regent in your Google or Microsoft account settings. Transactions already added stay in your account until you delete them.',
        },
        { title: 'Microphone', text: 'Allow it only if you want to speak instead of type. Revoke it any time in your phone’s settings; everything still works by typing.' },
        { title: 'Regent chat', text: 'Clear your conversation from Privacy in the app.' },
        {
          title: 'Emails and notifications',
          text: 'Unsubscribe from product updates and security tips with the link in the email. Service and policy notices can’t be turned off while you have an account. Turn off push notifications in your phone’s settings.',
        },
        { title: 'Delete your account', text: `Go to Settings, then Delete account, or email ${c.privacy} from your registered email address. Your account and its data are permanently deleted after 7 days; signing back in before then cancels it.` },
        {
          title: 'Your rights',
          text: 'Under India’s Digital Personal Data Protection Act, 2023, you can get a summary of your data and who processes it, correct or update it, have it erased, withdraw your consent, and nominate someone to act for you if you die or can’t act yourself. Do this in the app from Privacy, then Your data rights, or email us. We reply within 24–48 hours.',
        },
        {
          title: 'Withdrawing consent',
          text: 'Withdrawing is as easy as agreeing: turn off SMS or notification access, disconnect a mailbox, or delete your account. Withdrawing doesn’t affect what was done before, and some features stop working without the data they need.',
        },
      ],
    },
    {
      heading: 'Age',
      paragraphs: ['Regent is for people aged 18 and over. We don’t knowingly collect data from anyone younger; if you think a minor has an account, contact us and we will delete it.'],
    },
    {
      heading: 'Security incidents',
      paragraphs: [
        'If a security incident affects your personal data, we will tell you without delay, in the app and by email: what happened, what data was involved, what it could mean for you, what we have done, and what you can do. We also report it to the Data Protection Board of India.',
      ],
    },
    {
      heading: 'Changes to this policy',
      paragraphs: [
        'When a change matters, we show you what changed in the app and ask you to agree again before you carry on.',
      ],
    },
    {
      heading: 'Contact and grievances',
      paragraphs: [
        `Privacy questions and requests: ${c.privacy}. Complaints: ${c.grievance}, or from Privacy, then Your data rights, in the app. Grievance Officer: ${c.grievanceOfficer}. We reply within 24–48 hours.`,
        'If you’re not satisfied with our answer, you can complain to the Data Protection Board of India.',
        `Full policy: ${c.privacyUrl}`,
      ],
      contact: privacyContact(c, 'en'),
    },
  ],
  };
}

export const PRIVACY = buildPrivacy();
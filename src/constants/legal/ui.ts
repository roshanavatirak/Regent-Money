// src/constants/legal/ui.ts
//
// Words on the legal and consent screens (buttons, checkboxes, the sign-up consent step), in
// each language the notice is offered in. The documents themselves are in legalContent.ts
// (English) and legal/<code>.ts.

import type { LegalLanguage } from '../legalLanguages';

export interface LegalUi {
  inShort: string;
  /** Small label above the title */
  privacyEyebrow: string;
  termsEyebrow: string;
  onThisPage: string;
  versionPill: (version: string) => string;
  effectiveLine: (effective: string) => string;
  whatsChanged: string;
  versionLine: (version: string, effective: string) => string;
  footerLine: (title: string, version: string, effective: string) => string;
  beforeYouStart: string;
  updatedTitle: string;
  updatedSubtitle: string;
  ageConfirm: string;
  agreePrefix: string;
  agreeLink: string;
  agreeSuffix: string;
  acceptAndContinue: string;
  agreeAndContinue: string;
  readToEnd: string;
  done: string;
  saveFailed: string;
  dontAgree: string;
  signOut: string;
  deleteAccount: string;
  acceptedOn: (date: string) => string;
  accepted: string;
  /** Sign-up step 4 */
  signup: {
    title: string;
    sub: string;
    dataHead: string;
    dataBody: string;
    useHead: string;
    useBody: string;
    controlHead: string;
    controlBodyPrefix: string;
    termsLink: string;
    and: string;
    privacyLink: string;
    controlBodySuffix: string;
    ageError: string;
  };
}

const en: LegalUi = {
  inShort: 'In short',
  privacyEyebrow: 'Privacy',
  termsEyebrow: 'Terms',
  onThisPage: 'On this page',
  versionPill: (v) => `Version ${v}`,
  effectiveLine: (e) => `Effective ${e}`,
  whatsChanged: 'What’s changed',
  versionLine: (v, e) => `Version ${v}, effective ${e}`,
  footerLine: (t, v, e) => `${t}, version ${v}, effective ${e}`,
  beforeYouStart: 'Before you start',
  updatedTitle: 'We’ve updated our terms',
  updatedSubtitle: 'Please read and agree again to keep using Regent',
  ageConfirm: 'I am 18 or older',
  agreePrefix: 'I agree to the Terms of service and ',
  agreeLink: 'Privacy policy',
  agreeSuffix: '',
  acceptAndContinue: 'Accept and continue',
  agreeAndContinue: 'Agree and continue',
  readToEnd: 'Read to the end to continue',
  done: 'Done',
  saveFailed: 'Couldn’t save your agreement. Check your connection and try again.',
  dontAgree: 'Don’t agree?',
  signOut: 'Sign out',
  deleteAccount: 'Delete my account',
  acceptedOn: (d) => `You accepted these terms on ${d}`,
  accepted: 'You’ve accepted these terms',
  signup: {
    title: 'Privacy and Terms',
    sub: 'To create your account, review how Regent Money handles your data.',
    dataHead: 'Data we read',
    dataBody: 'Bank SMS and, if you turn them on, payment app notifications. Their text stays on your phone.',
    useHead: 'How we use it',
    useBody:
      'To track your money, answer you in Regent chat and send the alerts you turn on. Some of it is processed by trusted AI providers. We never sell your data.',
    controlHead: 'You’re in control',
    controlBodyPrefix: 'Turn off SMS or notification access any time, or delete your account from Settings. Read the full ',
    termsLink: 'Terms of Use',
    and: ' and ',
    privacyLink: 'Privacy Policy',
    controlBodySuffix: '.',
    ageError: 'Confirm that you are 18 or older to create an account.',
  },
};

const hi: LegalUi = {
  inShort: 'संक्षेप में',
  privacyEyebrow: 'प्राइवेसी',
  termsEyebrow: 'शर्तें',
  onThisPage: 'इस पेज पर',
  versionPill: (v) => `वर्शन ${v}`,
  effectiveLine: (e) => `${e} से लागू`,
  whatsChanged: 'क्या बदला है',
  versionLine: (v, e) => `वर्शन ${v}, ${e} से लागू`,
  footerLine: (t, v, e) => `${t}, वर्शन ${v}, ${e} से लागू`,
  beforeYouStart: 'शुरू करने से पहले',
  updatedTitle: 'हमने अपनी शर्तें बदली हैं',
  updatedSubtitle: 'Regent का उपयोग जारी रखने के लिए कृपया पढ़ें और दोबारा सहमति दें',
  ageConfirm: 'मेरी उम्र 18 साल या उससे ज़्यादा है',
  agreePrefix: 'मैं सेवा की शर्तों और ',
  agreeLink: 'प्राइवेसी पॉलिसी',
  agreeSuffix: ' से सहमत हूं',
  acceptAndContinue: 'स्वीकार करें और आगे बढ़ें',
  agreeAndContinue: 'सहमत हूं, आगे बढ़ें',
  readToEnd: 'आगे बढ़ने के लिए अंत तक पढ़ें',
  done: 'हो गया',
  saveFailed: 'आपकी सहमति सेव नहीं हो सकी। अपना कनेक्शन जांचें और फिर से कोशिश करें।',
  dontAgree: 'सहमत नहीं हैं?',
  signOut: 'साइन आउट',
  deleteAccount: 'मेरा अकाउंट मिटाएं',
  acceptedOn: (d) => `आपने ये शर्तें ${d} को स्वीकार कीं`,
  accepted: 'आपने ये शर्तें स्वीकार की हैं',
  signup: {
    title: 'प्राइवेसी और शर्तें',
    sub: 'अकाउंट बनाने के लिए देखें कि Regent Money आपका डेटा कैसे संभालता है।',
    dataHead: 'हम कौन-सा डेटा पढ़ते हैं',
    dataBody: 'बैंक SMS और, अगर आप चालू करें, पेमेंट ऐप की नोटिफ़िकेशन। उनका टेक्स्ट आपके फ़ोन पर ही रहता है।',
    useHead: 'हम इसका उपयोग कैसे करते हैं',
    useBody:
      'आपके पैसों का हिसाब रखने, Regent चैट में जवाब देने और आपके चालू किए अलर्ट भेजने के लिए। इसका कुछ हिस्सा भरोसेमंद AI प्रदाता प्रोसेस करते हैं। हम आपका डेटा कभी नहीं बेचते।',
    controlHead: 'नियंत्रण आपके हाथ में',
    controlBodyPrefix: 'कभी भी SMS या नोटिफ़िकेशन एक्सेस बंद करें, या Settings से अपना अकाउंट मिटाएं। पूरी ',
    termsLink: 'उपयोग की शर्तें',
    and: ' और ',
    privacyLink: 'प्राइवेसी पॉलिसी',
    controlBodySuffix: ' पढ़ें।',
    ageError: 'अकाउंट बनाने के लिए पुष्टि करें कि आपकी उम्र 18 साल या उससे ज़्यादा है।',
  },
};

const UI: Record<LegalLanguage, LegalUi> = { en, hi };

export function legalUi(lang: LegalLanguage): LegalUi {
  return UI[lang] ?? en;
}

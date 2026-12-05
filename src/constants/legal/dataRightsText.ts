// src/constants/legal/dataRightsText.ts
//
// Words on the Your data rights screen, in each language the privacy notice is offered in.
// The server sends some labels in English (record names, providers, how long data is kept);
// `server` gives their translation, matched on the English text, so a label the server adds
// later still shows (in English) until it's translated here.

import type { LegalLanguage } from '../legalLanguages';
import type { RequestStatus, RightsKind } from '../../services/privacyRightsService';

export interface RequestForm {
  title: string;
  intro: string;
  placeholder: string;
  required: boolean;
}

export interface DataRightsText {
  screenTitle: string;
  back: string;
  heroTitle: string;
  heroSub: string;
  whatWeHold: string;
  loadFailed: string;
  tryAgain: string;
  account: string;
  noName: string;
  memberSince: (date: string) => string;
  inYourAccount: string;
  nothingSaved: string;
  profile: (items: string) => string;
  showEverything: string;
  showLess: string;
  onlyOnPhone: string;
  whoProcesses: string;
  neverSell: string;
  howLong: string;
  yourConsent: string;
  agreedOn: (terms: string, privacy: string, date: string) => string;
  useRights: string;
  correctTitle: string;
  correctDetail: string;
  nomineeTitle: string;
  nomineeDetail: string;
  added: string;
  copyTitle: string;
  copyDetail: string;
  withdrawTitle: string;
  withdrawDetail: string;
  eraseTitle: string;
  eraseDetail: string;
  complaints: string;
  complaintTitle: string;
  complaintDetail: (officer: string) => string;
  otherTitle: string;
  otherDetail: string;
  boardNote: string;
  yourRequests: string;
  sent: (date: string) => string;
  answered: (date: string) => string;
  replyBy: (date: string) => string;
  status: Record<RequestStatus, string>;
  kind: Record<RightsKind, string>;
  withdrawConfirm: { title: string; message: string; confirm: string; cancel: string };
  requestSent: string;
  requestSentBody: (date: string) => string;
  forms: Partial<Record<RightsKind, RequestForm>>;
  openEditProfile: string;
  details: string;
  sendRequest: string;
  replyNote: string;
  needDetails: string;
  sendFailed: string;
  close: string;
  nominee: {
    titleNew: string;
    titleCurrent: string;
    intro: string;
    fullName: string;
    fullNamePh: string;
    contact: string;
    contactPh: string;
    relation: string;
    relationPh: string;
    save: string;
    saveChanges: string;
    remove: string;
    needBoth: string;
    loadFailed: string;
    saveFailed: string;
    saved: string;
    savedBody: (name: string) => string;
    removeConfirm: { title: string; message: string; confirm: string; cancel: string };
    removeFailed: string;
    tryAgain: string;
  };
  /** English server text → this language. Empty for English. */
  server: Record<string, string>;
}

const en: DataRightsText = {
  screenTitle: 'Your data rights',
  back: 'Back',
  heroTitle: 'Your data, your call',
  heroSub: 'See what we hold, fix it, erase it, or name someone to act for you. We reply to every request within 24–48 hours.',
  whatWeHold: 'What we hold',
  loadFailed: 'Couldn’t load your data. Check your connection and try again.',
  tryAgain: 'Try again',
  account: 'Account',
  noName: 'No name',
  memberSince: (d) => `Member since ${d}`,
  inYourAccount: 'In your account',
  nothingSaved: 'Nothing saved yet.',
  profile: (items) => `Profile: ${items}`,
  showEverything: 'Show everything',
  showLess: 'Show less',
  onlyOnPhone: 'Only on this phone',
  whoProcesses: 'Who processes it for us',
  neverSell: 'We never sell your data or share it with advertisers.',
  howLong: 'How long we keep it',
  yourConsent: 'Your consent',
  agreedOn: (t, p, d) => `You agreed to the Terms ${t} and Privacy policy ${p} on ${d}.`,
  useRights: 'Use your rights',
  correctTitle: 'Correct my data',
  correctDetail: 'Fix something that’s wrong or out of date.',
  nomineeTitle: 'Name a nominee',
  nomineeDetail: 'Someone to act for you if you die or can’t act yourself.',
  added: 'Added',
  copyTitle: 'Ask for a full copy',
  copyDetail: 'More detail than the summary above.',
  withdrawTitle: 'Withdraw consent',
  withdrawDetail: 'Stop SMS or notification reading, or leave Regent.',
  eraseTitle: 'Erase my data',
  eraseDetail: 'Delete your account and everything in it after 7 days.',
  complaints: 'Complaints',
  complaintTitle: 'Raise a complaint',
  complaintDetail: (o) => `Goes to our Grievance Officer, ${o}.`,
  otherTitle: 'Something else',
  otherDetail: 'Any other question about your data.',
  boardNote: 'Not happy with our answer? You can complain to the Data Protection Board of India once you’ve raised it with us.',
  yourRequests: 'Your requests',
  sent: (d) => `Sent ${d}`,
  answered: (d) => ` · answered ${d}`,
  replyBy: (d) => ` · reply by ${d}`,
  status: { open: 'Received', in_progress: 'In progress', done: 'Answered', rejected: 'Closed' },
  kind: {
    summary: 'A summary of my data',
    correction: 'Correct my data',
    erasure: 'Erase my data',
    nominee: 'About my nominee',
    grievance: 'A complaint',
    withdraw_consent: 'Withdraw my consent',
    other: 'Something else',
  },
  withdrawConfirm: {
    title: 'Withdraw your consent',
    message:
      'You can stop Regent reading bank SMS or payment app notifications from Privacy at any time; what’s already in your account stays until you delete it. To withdraw consent for everything, delete your account: it and its data are erased after 7 days.',
    confirm: 'Delete my account',
    cancel: 'Not now',
  },
  requestSent: 'Request sent',
  requestSentBody: (d) => `We’ve emailed you a confirmation and will reply by ${d}.`,
  forms: {
    correction: {
      title: 'Correct my data',
      intro: 'Your name, phone and photo can be changed in Edit profile. For anything else, tell us what’s wrong and what it should be.',
      placeholder: 'For example: a transaction from March shows the wrong bank',
      required: true,
    },
    grievance: {
      title: 'Raise a complaint',
      intro: 'Tell us what went wrong with how we handled your data. Our Grievance Officer replies within 24–48 hours.',
      placeholder: 'What happened, and when',
      required: true,
    },
    summary: {
      title: 'Ask for a full copy',
      intro: 'The summary on this page is ready now. Ask here if you want more detail about your data or how it was used.',
      placeholder: 'Anything specific you’d like (optional)',
      required: false,
    },
    other: {
      title: 'Something else',
      intro: 'Any other question or request about your personal data.',
      placeholder: 'Your question',
      required: true,
    },
  },
  openEditProfile: 'Open Edit profile',
  details: 'Details',
  sendRequest: 'Send request',
  replyNote: 'We reply within 24–48 hours, here and by email.',
  needDetails: 'Tell us a little about your request.',
  sendFailed: 'Couldn’t send your request. Check your connection and try again.',
  close: 'Close',
  nominee: {
    titleNew: 'Name a nominee',
    titleCurrent: 'Your nominee',
    intro: 'If you die or can’t act yourself, this person can use your data rights for you. Their details are encrypted.',
    fullName: 'Full name',
    fullNamePh: 'Their full name',
    contact: 'Email or phone',
    contactPh: 'name@example.com or +91…',
    relation: 'Relationship (optional)',
    relationPh: 'Spouse, parent, sibling…',
    save: 'Save nominee',
    saveChanges: 'Save changes',
    remove: 'Remove nominee',
    needBoth: 'Enter their full name and an email or phone number.',
    loadFailed: 'Couldn’t load your nominee.',
    saveFailed: 'Couldn’t save your nominee. Try again.',
    saved: 'Nominee saved',
    savedBody: (n) => `${n} can act for you if you die or can’t act yourself.`,
    removeConfirm: {
      title: 'Remove your nominee?',
      message: 'No one will be able to act for you on your data.',
      confirm: 'Remove',
      cancel: 'Keep',
    },
    removeFailed: 'Couldn’t remove',
    tryAgain: 'Try again.',
  },
  server: {},
};

const hi: DataRightsText = {
  screenTitle: 'आपके डेटा अधिकार',
  back: 'वापस',
  heroTitle: 'आपका डेटा, आपका फ़ैसला',
  heroSub: 'देखें कि हमारे पास क्या है, उसे सुधारें, मिटाएं, या किसी को अपनी ओर से कार्य करने के लिए चुनें। हम हर अनुरोध का जवाब 24 से 48 घंटों में देते हैं।',
  whatWeHold: 'हमारे पास क्या है',
  loadFailed: 'आपका डेटा लोड नहीं हो सका। अपना कनेक्शन जांचें और फिर से कोशिश करें।',
  tryAgain: 'फिर से कोशिश करें',
  account: 'अकाउंट',
  noName: 'कोई नाम नहीं',
  memberSince: (d) => `${d} से सदस्य`,
  inYourAccount: 'आपके अकाउंट में',
  nothingSaved: 'अभी कुछ सेव नहीं है।',
  profile: (items) => `प्रोफ़ाइल: ${items}`,
  showEverything: 'सब दिखाएं',
  showLess: 'कम दिखाएं',
  onlyOnPhone: 'सिर्फ़ इस फ़ोन पर',
  whoProcesses: 'हमारे लिए इसे कौन प्रोसेस करता है',
  neverSell: 'हम आपका डेटा कभी नहीं बेचते और न ही विज्ञापनदाताओं के साथ साझा करते हैं।',
  howLong: 'हम इसे कब तक रखते हैं',
  yourConsent: 'आपकी सहमति',
  agreedOn: (t, p, d) => `आपने ${d} को सेवा की शर्तें ${t} और प्राइवेसी पॉलिसी ${p} पर सहमति दी।`,
  useRights: 'अपने अधिकारों का उपयोग करें',
  correctTitle: 'मेरा डेटा सुधारें',
  correctDetail: 'जो गलत या पुराना है, उसे ठीक करें।',
  nomineeTitle: 'नॉमिनी चुनें',
  nomineeDetail: 'कोई व्यक्ति जो आपकी मृत्यु होने या आपके खुद कार्य न कर पाने पर आपकी ओर से कार्य करे।',
  added: 'जोड़ा गया',
  copyTitle: 'पूरी कॉपी मांगें',
  copyDetail: 'ऊपर दिए सारांश से ज़्यादा विवरण।',
  withdrawTitle: 'सहमति वापस लें',
  withdrawDetail: 'SMS या नोटिफ़िकेशन पढ़ना बंद करें, या Regent छोड़ दें।',
  eraseTitle: 'मेरा डेटा मिटाएं',
  eraseDetail: '7 दिन बाद आपका अकाउंट और उसमें सब कुछ मिटा दिया जाएगा।',
  complaints: 'शिकायतें',
  complaintTitle: 'शिकायत करें',
  complaintDetail: (o) => `यह हमारे शिकायत अधिकारी, ${o}, को जाती है।`,
  otherTitle: 'कुछ और',
  otherDetail: 'आपके डेटा के बारे में कोई और सवाल।',
  boardNote: 'हमारे जवाब से संतुष्ट नहीं हैं? हमसे शिकायत करने के बाद आप भारत के डेटा संरक्षण बोर्ड (Data Protection Board of India) में शिकायत कर सकते हैं।',
  yourRequests: 'आपके अनुरोध',
  sent: (d) => `${d} को भेजा`,
  answered: (d) => ` · ${d} को जवाब मिला`,
  replyBy: (d) => ` · ${d} तक जवाब`,
  status: { open: 'मिल गया', in_progress: 'जारी है', done: 'जवाब दिया', rejected: 'बंद' },
  kind: {
    summary: 'मेरे डेटा का सारांश',
    correction: 'मेरा डेटा सुधारें',
    erasure: 'मेरा डेटा मिटाएं',
    nominee: 'मेरे नॉमिनी के बारे में',
    grievance: 'एक शिकायत',
    withdraw_consent: 'मेरी सहमति वापस लें',
    other: 'कुछ और',
  },
  withdrawConfirm: {
    title: 'अपनी सहमति वापस लें',
    message:
      'आप कभी भी Privacy से Regent का बैंक SMS या पेमेंट ऐप नोटिफ़िकेशन पढ़ना बंद कर सकते हैं; जो पहले से आपके अकाउंट में है, वह तब तक रहता है जब तक आप उसे न मिटाएं। हर चीज़ के लिए सहमति वापस लेने के लिए अपना अकाउंट मिटाएं: अकाउंट और उसका डेटा 7 दिन बाद मिटा दिया जाता है।',
    confirm: 'मेरा अकाउंट मिटाएं',
    cancel: 'अभी नहीं',
  },
  requestSent: 'अनुरोध भेजा गया',
  requestSentBody: (d) => `हमने आपको पुष्टि का ईमेल भेजा है और ${d} तक जवाब देंगे।`,
  forms: {
    correction: {
      title: 'मेरा डेटा सुधारें',
      intro: 'आपका नाम, फ़ोन और फ़ोटो Edit profile में बदले जा सकते हैं। किसी और चीज़ के लिए, हमें बताएं कि क्या गलत है और सही क्या होना चाहिए।',
      placeholder: 'जैसे: मार्च का एक लेन-देन गलत बैंक दिखा रहा है',
      required: true,
    },
    grievance: {
      title: 'शिकायत करें',
      intro: 'हमें बताएं कि हमने आपका डेटा संभालने में क्या गलती की। हमारे शिकायत अधिकारी 24 से 48 घंटों में जवाब देते हैं।',
      placeholder: 'क्या हुआ, और कब',
      required: true,
    },
    summary: {
      title: 'पूरी कॉपी मांगें',
      intro: 'इस पेज पर सारांश अभी तैयार है। अगर आपको अपने डेटा या उसके उपयोग के बारे में ज़्यादा विवरण चाहिए, तो यहां मांगें।',
      placeholder: 'कुछ खास चाहिए तो लिखें (वैकल्पिक)',
      required: false,
    },
    other: {
      title: 'कुछ और',
      intro: 'आपके व्यक्तिगत डेटा के बारे में कोई और सवाल या अनुरोध।',
      placeholder: 'आपका सवाल',
      required: true,
    },
  },
  openEditProfile: 'Edit profile खोलें',
  details: 'विवरण',
  sendRequest: 'अनुरोध भेजें',
  replyNote: 'हम 24 से 48 घंटों में यहां और ईमेल से जवाब देते हैं।',
  needDetails: 'अपने अनुरोध के बारे में थोड़ा बताएं।',
  sendFailed: 'आपका अनुरोध नहीं भेजा जा सका। अपना कनेक्शन जांचें और फिर से कोशिश करें।',
  close: 'बंद करें',
  nominee: {
    titleNew: 'नॉमिनी चुनें',
    titleCurrent: 'आपका नॉमिनी',
    intro: 'आपकी मृत्यु होने या आपके खुद कार्य न कर पाने पर, यह व्यक्ति आपकी ओर से आपके डेटा अधिकारों का उपयोग कर सकता है। इनका विवरण एन्क्रिप्ट किया जाता है।',
    fullName: 'पूरा नाम',
    fullNamePh: 'उनका पूरा नाम',
    contact: 'ईमेल या फ़ोन',
    contactPh: 'name@example.com या +91…',
    relation: 'रिश्ता (वैकल्पिक)',
    relationPh: 'पति/पत्नी, माता-पिता, भाई-बहन…',
    save: 'नॉमिनी सेव करें',
    saveChanges: 'बदलाव सेव करें',
    remove: 'नॉमिनी हटाएं',
    needBoth: 'उनका पूरा नाम और ईमेल या फ़ोन नंबर डालें।',
    loadFailed: 'आपका नॉमिनी लोड नहीं हो सका।',
    saveFailed: 'आपका नॉमिनी सेव नहीं हो सका। फिर से कोशिश करें।',
    saved: 'नॉमिनी सेव हो गया',
    savedBody: (n) => `आपकी मृत्यु होने या आपके खुद कार्य न कर पाने पर ${n} आपकी ओर से कार्य कर सकते हैं।`,
    removeConfirm: {
      title: 'अपना नॉमिनी हटाएं?',
      message: 'आपके डेटा पर आपकी ओर से कोई कार्य नहीं कर पाएगा।',
      confirm: 'हटाएं',
      cancel: 'रखें',
    },
    removeFailed: 'हटाया नहीं जा सका',
    tryAgain: 'फिर से कोशिश करें।',
  },
  server: {
    // Sign-in method
    Google: 'Google',
    'Email and password': 'ईमेल और पासवर्ड',
    // Records
    Transactions: 'लेन-देन',
    'Income records': 'आय के रिकॉर्ड',
    'Bank accounts': 'बैंक अकाउंट',
    Budgets: 'बजट',
    'Savings goals': 'बचत के लक्ष्य',
    Assets: 'संपत्तियां',
    'Loans and liabilities': 'लोन और देनदारियां',
    'Regent chat conversations': 'Regent चैट की बातचीत',
    'People you split with': 'जिनके साथ आप खर्च बांटते हैं',
    Notifications: 'नोटिफ़िकेशन',
    'Feedback and bug reports': 'फ़ीडबैक और बग रिपोर्ट',
    // Profile
    'Date of birth': 'जन्म तिथि',
    Gender: 'लिंग',
    Occupation: 'पेशा',
    Income: 'आय',
    'Profile photo': 'प्रोफ़ाइल फ़ोटो',
    // Only on this phone
    'The text of your bank SMS and payment app notifications': 'आपके बैंक SMS और पेमेंट ऐप नोटिफ़िकेशन का टेक्स्ट',
    'Your Regent chat voice recordings': 'Regent चैट की आपकी वॉइस रिकॉर्डिंग',
    'The list of recently detected payments': 'हाल में पहचाने गए पेमेंट की सूची',
    // Processor purposes
    'Servers and database hosting': 'सर्वर और डेटाबेस होस्टिंग',
    'Our servers': 'हमारे सर्वर',
    'Our database, in India (Mumbai)': 'हमारा डेटाबेस, भारत (मुंबई) में',
    'Short-lived data for sign-in security, usage limits and sending emails':
      'साइन-इन सुरक्षा, इस्तेमाल की सीमा और ईमेल भेजने के लिए थोड़े समय का डेटा',
    'Nightly encrypted database backups, deleted after 14 days': 'हर रात डेटाबेस का एन्क्रिप्टेड बैकअप, 14 दिन बाद मिटा दिया जाता है',
    'Profile photos and screenshots in bug reports': 'प्रोफ़ाइल फ़ोटो और बग रिपोर्ट के स्क्रीनशॉट',
    'Emails: verification, password reset, notices and updates': 'ईमेल: वेरिफ़िकेशन, पासवर्ड रीसेट, सूचनाएं और अपडेट',
    'AI for Regent chat, voice entries and imported statements': 'Regent चैट, वॉइस एंट्री और इंपोर्ट किए स्टेटमेंट के लिए AI',
    'Turning a voice entry into text when your phone can’t': 'जब आपका फ़ोन न कर पाए, तब वॉइस एंट्री को टेक्स्ट में बदलना',
    'Profile photos': 'प्रोफ़ाइल फ़ोटो',
    'Account emails': 'अकाउंट ईमेल',
    'Push notifications': 'पुश नोटिफ़िकेशन',
    'Sign-in, install source and app integrity': 'साइन-इन, इंस्टॉल का स्रोत और ऐप की सत्यता जांच',
    'Bot protection at sign-in': 'साइन-इन पर बॉट सुरक्षा',
    // Retention
    'Your data is kept while your account is open.': 'जब तक आपका अकाउंट खुला है, आपका डेटा रखा जाता है।',
    'Transactions you delete are erased from our servers after 30 days, or within 60 days if they came from a bank SMS or payment app notification.': 'आपके मिटाए गए लेन-देन 30 दिन बाद हमारे सर्वर से मिटा दिए जाते हैं। बैंक SMS या पेमेंट ऐप नोटिफ़िकेशन से आए लेन-देन को मिटने में 60 दिन तक लग सकते हैं।',
    'When you delete your account, it and its data are erased after 7 days.': 'अकाउंट मिटाने पर, अकाउंट और उसका डेटा 7 दिन बाद मिटा दिया जाता है।',
    'Security logs (sign-ins and account changes) are kept for one year, without your email or IP address.':
      'सुरक्षा लॉग (साइन-इन और अकाउंट बदलाव) एक साल तक रखे जाते हैं, आपके ईमेल या IP पते के बिना।',
  },
};

const TEXT: Record<LegalLanguage, DataRightsText> = { en, hi };

export function dataRightsText(lang: LegalLanguage): DataRightsText {
  return TEXT[lang] ?? en;
}

/** A label the server sent in English, in the chosen language when we have it. */
export function translateServer(t: DataRightsText, english: string): string {
  return t.server[english] ?? english;
}

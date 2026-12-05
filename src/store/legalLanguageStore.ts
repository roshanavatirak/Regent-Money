// src/store/legalLanguageStore.ts
//
// The language the person chose for the Terms, Privacy policy and consent screens. Saved on the
// phone, and sent with "I agree" so the consent record shows which language they read.

import { create } from 'zustand';
import { mmkvStorage } from '../db/mmkv';
import { DEFAULT_LEGAL_LANGUAGE, isLegalLanguage, LegalLanguage } from '../constants/legalLanguages';

const KEY = 'legal_language_v1';

function initial(): LegalLanguage {
  try {
    const v = mmkvStorage.getString(KEY);
    return isLegalLanguage(v) ? v : DEFAULT_LEGAL_LANGUAGE;
  } catch {
    return DEFAULT_LEGAL_LANGUAGE;
  }
}

interface LegalLanguageState {
  language: LegalLanguage;
  setLanguage: (lang: LegalLanguage) => void;
}

export const useLegalLanguageStore = create<LegalLanguageState>((set) => ({
  language: initial(),
  setLanguage: (language) => {
    try {
      mmkvStorage.setString(KEY, language);
    } catch {
      // still switch for this session
    }
    set({ language });
  },
}));

// Voice entry settings kept on this phone.

import { mmkvStorage } from '../../db/mmkv';

const NAMES_AS_SAID_KEY = 'voice_names_as_said';

/**
 * Settings -> Voice -> Show names as said. Off (the default): a payee said in Hindi shows in
 * English ("स्विग्गी" -> "Swiggy"). On: it stays as it was said.
 */
export const voiceNamesAsSaid = (): boolean => {
  try {
    return mmkvStorage.getBoolean(NAMES_AS_SAID_KEY) === true;
  } catch {
    return false;
  }
};

export const setVoiceNamesAsSaid = (on: boolean) => {
  try {
    mmkvStorage.setBoolean(NAMES_AS_SAID_KEY, on);
  } catch {
    // Storage unavailable: the default (English names) stays
  }
};

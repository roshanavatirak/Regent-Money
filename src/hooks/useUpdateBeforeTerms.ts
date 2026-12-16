// src/hooks/useUpdateBeforeTerms.ts
//
// True while the app looks for a newer version, before the Terms screen asks for agreement
// (see services/updateBeforeTerms.ts). Runs once per app start. On a slow connection the Terms
// screen shows anyway; if the update then finishes before the person agrees, the app restarts
// into it, so they only agree once.

import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { mmkvStorage } from '../db/mmkv';
import { updateBeforeTerms } from '../services/updateBeforeTerms';

const TRIED_KEY = 'terms_update_tried';
/** Longest wait for "is there an update?", and then for its download. */
const CHECK_MS = 4_000;
const DOWNLOAD_MS = 15_000;

const CAN_UPDATE = Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;

export function useUpdateBeforeTerms(termsNeeded: boolean): boolean {
  const [settled, setSettled] = useState(!CAN_UPDATE);
  const started = useRef(false);
  const needed = useRef(termsNeeded);

  useEffect(() => {
    needed.current = termsNeeded;
    if (!termsNeeded || started.current || !CAN_UPDATE) return;
    started.current = true;

    const show = () => setSettled(true);
    let timer = setTimeout(show, CHECK_MS);

    updateBeforeTerms(
      {
        check: async () => {
          const found = await Updates.checkForUpdateAsync();
          return found.isAvailable ? (found.manifest.id ?? null) : null;
        },
        download: async () => (await Updates.fetchUpdateAsync()).isNew,
        restart: () => Updates.reloadAsync(),
        lastTried: () => mmkvStorage.getString(TRIED_KEY) ?? null,
        markTried: (id) => mmkvStorage.setString(TRIED_KEY, id),
        stillNeeded: () => needed.current,
      },
      () => {
        clearTimeout(timer);
        timer = setTimeout(show, DOWNLOAD_MS);
      },
    ).then((result) => {
      // When restarting, keep the loading screen up until the app closes
      if (result === 'restarting') return;
      clearTimeout(timer);
      show();
    });
  }, [termsNeeded]);

  return termsNeeded && !settled;
}

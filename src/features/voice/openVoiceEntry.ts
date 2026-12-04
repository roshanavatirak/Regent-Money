import { Alert } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { aiStatus, noticeCopy } from '../../services/aiStatusService';

/** Voice is busy or turned off by an admin: say so, with when it's back. */
export function showVoiceUnavailable() {
  const { title, line } = noticeCopy('voice', aiStatus.get('voice'), { alt: 'Type it instead' });
  Alert.alert(title, line);
}

/**
 * Opens voice entry, the one way in for every button and shortcut (the "Say it" option,
 * holding the Regent tab, the mic on the add screen). Refuses while voice is busy or paused,
 * and explains the update needed on a build without a recorder.
 */
export function openVoiceEntry(navigation: { navigate: (name: never) => void }) {
  // An app installed before voice entry existed has no recorder built in
  if (!requireOptionalNativeModule('ExpoAudio') || !requireOptionalNativeModule('ExpoHaptics')) {
    Alert.alert('Update Regent Money', 'Voice entry needs the latest version of the app. Update it from the Play Store to add transactions by speaking.');
    return;
  }
  if (aiStatus.get('voice').state !== 'live') {
    showVoiceUnavailable();
    // It may have come back since we last checked: the next try uses the fresh answer
    aiStatus.refresh(true);
    return;
  }
  navigation.navigate('VoiceEntry' as never);
  // The status we had may be old; the voice screen closes itself if voice turns out to be off
  aiStatus.refresh();
}

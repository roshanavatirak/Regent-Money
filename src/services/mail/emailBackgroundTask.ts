/**
 * Background email checks (Expo BackgroundTask on Android WorkManager, every 15 min at the
 * earliest; Android decides when). The task itself decides whether a check is due
 * (mailCore.isCheckDue), so the backed-off interval and night pause live in one place.
 *
 * Imported once from index.ts: TaskManager.defineTask must run at the top level of the bundle,
 * also when Android starts the app only to run the task.
 *
 * The native modules arrived with the build that added email reading. An older build that got
 * this code over the air has none: everything here then does nothing instead of crashing.
 */
import { Platform } from 'react-native';

export const EMAIL_TASK = 'regent-email-check';
const MINIMUM_INTERVAL_MINUTES = 15;

function modules(): { TaskManager: any; BackgroundTask: any } | null {
  if (Platform.OS !== 'android') return null;
  try {
    return {
      TaskManager: require('expo-task-manager'),
      BackgroundTask: require('expo-background-task'),
    };
  } catch {
    return null;
  }
}

const m = modules();
if (m) {
  try {
    m.TaskManager.defineTask(EMAIL_TASK, async () => {
      try {
        const { emailSyncService } = require('./emailSyncService');
        const res = await emailSyncService.check('background');
        return res.error && res.error !== 'network'
          ? m.BackgroundTask.BackgroundTaskResult.Failed
          : m.BackgroundTask.BackgroundTaskResult.Success;
      } catch {
        return m.BackgroundTask.BackgroundTaskResult.Failed;
      }
    });
  } catch (e) {
    console.warn('[EmailTask] could not define the task:', e);
  }
}

export const emailBackgroundTask = {
  isAvailable(): boolean {
    return !!m;
  },

  async register(): Promise<void> {
    if (!m) return;
    try {
      const status = await m.BackgroundTask.getStatusAsync();
      if (status !== m.BackgroundTask.BackgroundTaskStatus.Available) return;
      await m.BackgroundTask.registerTaskAsync(EMAIL_TASK, { minimumInterval: MINIMUM_INTERVAL_MINUTES });
    } catch (e) {
      console.warn('[EmailTask] register failed:', e);
    }
  },

  async unregister(): Promise<void> {
    if (!m) return;
    try {
      if (await m.TaskManager.isTaskRegisteredAsync(EMAIL_TASK)) await m.BackgroundTask.unregisterTaskAsync(EMAIL_TASK);
    } catch {}
  },
};

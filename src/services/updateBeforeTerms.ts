// src/services/updateBeforeTerms.ts
//
// Installs a waiting app update before the Terms screen asks for agreement.
//
// Live updates download in the background and only start on the next open. Without this, someone
// agreed to the old Terms, the update arrived, and the next open asked again for the new ones.

// No imports, so node --test can run updateBeforeTerms.test.ts directly.

export interface UpdateSteps {
  /** The id of a newer update on the server, or null when there is none. */
  check: () => Promise<string | null>;
  /** Downloads it. False when there was nothing new to download. */
  download: () => Promise<boolean>;
  /** Restarts the app into it. */
  restart: () => Promise<void>;
  /** The last update this phone restarted for, so a faulty one can't restart the app in a loop. */
  lastTried: () => string | null;
  markTried: (id: string) => void;
  /** Whether the Terms screen still needs an answer (the person may have agreed meanwhile). */
  stillNeeded: () => boolean;
}

/**
 * Restarts into a waiting update and resolves 'restarting', or 'none' when the Terms screen should
 * just show. `onFound` fires once an update is known to exist, before it downloads. Never throws.
 */
export async function updateBeforeTerms(steps: UpdateSteps, onFound?: () => void): Promise<'restarting' | 'none'> {
  try {
    const id = await steps.check();
    if (!id || id === steps.lastTried() || !steps.stillNeeded()) return 'none';
    onFound?.();
    if (!(await steps.download()) || !steps.stillNeeded()) return 'none';
    steps.markTried(id);
    await steps.restart();
    return 'restarting';
  } catch {
    return 'none'; // offline, or updates are off in this build
  }
}

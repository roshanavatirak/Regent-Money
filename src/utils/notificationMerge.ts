// src/utils/notificationMerge.ts
//
// Folds the server's notifications into the ones kept on this phone.

type Item = { id: string; userId?: string | null; agentId?: string | null; payload?: any };

/** The server's progress messages about a savings goal. */
const isServerGoalMessage = (n: Item) => n.agentId === 'regent_signal' && n.payload?.deepLink === 'goals';

/**
 * The server's list plus alerts made on this phone. A goal message the server no longer sends is
 * dropped: its goal was deleted.
 */
export function mergeNotifications<T extends Item>(fromServer: T[], onPhone: T[]): T[] {
  const kept = onPhone.filter(
    (n) => (n.userId === 'local' || !n.userId || n.id.startsWith('notif_')) && !isServerGoalMessage(n),
  );
  return [...fromServer, ...kept];
}

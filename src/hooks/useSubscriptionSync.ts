import { useEffect, useRef } from 'react';
import { useAuthStore } from '../store';
import { useSubscriptionStore } from '../store/subscriptionStore';
import { authService } from '../services/authService';

/**
 * Keeps subscriptions in step with the profile on the server: takes the server copy when it
 * is newer (another phone, a reinstall), and sends this phone's copy after it changes.
 * Mount once while signed in (Home does).
 */
export function useSubscriptionSync(): void {
  const serverData = useAuthStore((s) => s.user?.subscriptionsData);
  const signedIn = useAuthStore((s) => !!s.user);
  const updatedAt = useSubscriptionStore((s) => s.updatedAt);
  const sentAt = useRef(0);

  useEffect(() => {
    if (serverData) useSubscriptionStore.getState().hydrate(serverData);
  }, [serverData]);

  useEffect(() => {
    if (!signedIn || !updatedAt) return;
    // undefined = the full profile hasn't loaded yet: sending now could replace a saved list
    // with this phone's (often empty) one. null = loaded, nothing saved.
    if (serverData === undefined) return;
    if (serverData && serverData.updatedAt >= updatedAt) return;
    if (sentAt.current === updatedAt) return;
    const id = setTimeout(() => {
      const { subscriptions, dismissed, updatedAt: at } = useSubscriptionStore.getState();
      sentAt.current = at;
      authService.updateProfile({ subscriptionsData: { subscriptions, dismissed, updatedAt: at } }).catch(() => {
        sentAt.current = 0; // try again on the next change or launch
      });
    }, 1500);
    return () => clearTimeout(id);
  }, [signedIn, updatedAt, serverData]);
}

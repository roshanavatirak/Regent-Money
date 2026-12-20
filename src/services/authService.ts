import { Platform, NativeModules } from 'react-native';
import { saveSession, syncNativeAuthCredentials, setSessionEndedHandler, refreshSession } from './sessionRefresh';
import { isRunningInExpoGo } from 'expo';
import { mmkvStorage } from '../db/mmkv';
import { TRACKING_SETUP_KEY } from '../constants/trackingSetup';
import { PUSH_TOKEN_KEY } from '../constants/pushToken';
import {
  useAuthStore,
  UserProfile,
  useSecurityStore,
  AutoLockTimeout,
  showGlobalAlert,
  useTransactionStore,
  useIncomeStore,
  useBankStore,
  useBudgetStore,
  useGoalsStore,
  useAnalyticsStore,
  useNotificationStore,
} from '../store';
import { getGoogleWebClientId } from '../config/auth';
import { BACKEND_URL, getBackendUrl } from '../config/api';
import { tokenStore } from './tokenStore';
import Constants from 'expo-constants';
import { PRIVACY_VERSION, TERMS_VERSION } from '../constants/legalContent';
import { withoutConsent } from './consentVersions';
import { useLegalLanguageStore } from '../store/legalLanguageStore';
import { useMoneyCycleStore } from '../store/moneyCycleStore';
import { useSubscriptionStore } from '../store/subscriptionStore';

// Lazy loader to eliminate require cycle: syncService -> apiClient -> authService -> syncService
const triggerSync = () => {
  try {
    const { syncService } = require('./syncService');
    syncService?.sync()?.catch((e: any) => console.warn('[Auth] Initial sync failed:', e));
  } catch (err) {
    console.warn('[Auth] Failed to load syncService:', err);
  }
};

/** Longest the login button waits for the account's data (a starting server can take ~60 s). */
const FIRST_LOAD_MAX_MS = 60000;

/**
 * Downloads the account's data while the login button still shows its spinner, so the
 * dashboard opens already filled in. Gives up after 12 s; the sync then finishes in the
 * background and the dashboard fills in when it arrives.
 */
const loadAccountData = async (profile: { id: string; role?: string | null }) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { syncService } = require('./syncService');
    await Promise.race([
      syncService.loadForLogin(profile),
      new Promise((resolve) => {
        timer = setTimeout(resolve, FIRST_LOAD_MAX_MS);
      }),
    ]);
  } catch (err) {
    console.warn('[Auth] Initial data load failed:', err);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/**
 * The sign-in response is a short profile without the user's settings (monthly income, salary
 * plan, yearly costs). Fetch the full one before the app opens, so the phone starts from what is
 * saved on the server instead of an empty plan it would then save over the real one.
 */
const withFullProfile = async <T extends { id: string }>(profile: T): Promise<T> => {
  const token = tokenStore.getAccessToken();
  if (!token) return profile;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), 10_000);
  try {
    const res = await fetch(`${BACKEND_URL}/auth/profile`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller?.signal,
    });
    if (!res.ok) return profile;
    const full = await res.json();
    return full && full.id === profile.id ? { ...profile, ...full } : profile;
  } catch {
    return profile;
  } finally {
    clearTimeout(timer);
  }
};

const SESSION_KEY = 'auth_user_id';
const USER_PROFILE_KEY = 'auth_user_profile';
const LAST_GOOGLE_USER_KEY = 'last_google_user';

export interface LastGoogleUser {
  email: string;
  name: string;
  photo?: string;
}

function formatPhoneNumber(phone: string): string {
  const clean = phone.replace(/\s+/g, '');
  if (!clean) return '';
  if (clean.startsWith('+')) {
    return clean;
  }
  // If it's a 10-digit Indian number, prepend +91
  if (clean.length === 10 && /^\d+$/.test(clean)) {
    return '+91' + clean;
  }
  return '+' + clean;
}

/** Headers that ask the server for a 15-minute access token + refresh token. */
const SESSION_HEADERS = {
  'X-Supports-Refresh': '1',
  'X-Device-Name': `${Platform.OS} app`,
};

/**
 * Marks a 429 from the auth API so screens can show a countdown.
 * Wait time comes from the body (retryAfterSeconds), then the Retry-After header, else 60s.
 */
function applyRateLimit(err: any, response: Response, errData: any) {
  if (response.status !== 429) return;
  const fromHeader = Number(response.headers?.get?.('Retry-After'));
  const seconds = Number(errData?.retryAfterSeconds) || (fromHeader > 0 ? fromHeader : 60);
  err.rateLimited = true;
  err.retryAfterSeconds = Math.ceil(seconds);
  err.message = `Too many attempts. Try again in ${Math.ceil(seconds)}s.`;
}

/** An error from the Set / Change password steps, with what the screen needs to show. */
export type PasswordStepError = Error & { code?: string; triesLeft?: number; retryAfterSeconds?: number; offline?: boolean };

/** POSTs one Set / Change password step. Throws a PasswordStepError the screen can show as is. */
async function passwordRequest(path: string, body: object): Promise<any> {
  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenStore.getAccessToken() ?? ''}` },
      body: JSON.stringify(body),
    });
  } catch {
    const err: PasswordStepError = new Error('No connection. Check your internet and try again.');
    err.offline = true;
    throw err;
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;

  const message = Array.isArray(data?.message) ? data.message[0] : data?.message;
  const err: PasswordStepError = new Error(
    typeof message === 'string' && message ? message : 'Something went wrong. Please try again.',
  );
  err.code = data?.code;
  if (typeof data?.triesLeft === 'number') err.triesLeft = data.triesLeft;
  if (Number(data?.retryAfterSeconds) > 0) err.retryAfterSeconds = Math.ceil(Number(data.retryAfterSeconds));
  if (response.status === 429 && !data?.code) {
    // the per-minute throttle, not one of the code limits
    const fromHeader = Number(response.headers?.get?.('Retry-After'));
    err.retryAfterSeconds = fromHeader > 0 ? Math.ceil(fromHeader) : 60;
    err.message = 'Too many tries. Please wait a minute.';
  }
  throw err;
}

/**
 * What the app sends with "I agree": the versions of the Terms and Privacy policy it showed,
 * the language it showed them in, the 18+ confirmation, and the app version (proof of consent,
 * DPDP Act s.6(10)).
 */
/** A new Google sign-in: no account yet. Finish with completeGoogleSignup (mobile, date of birth, consent). */
export interface PendingGoogleSignup {
  needsSignup: true;
  signupToken: string;
  email: string;
  name: string;
  photo: string;
}

function consentPayload(ageConfirmed: boolean, dob?: string) {
  return {
    termsVersion: TERMS_VERSION,
    privacyVersion: PRIVACY_VERSION,
    ageConfirmed,
    // Date of birth (DD/MM/YYYY): the server checks the person is 18 or older
    ...(dob ? { dob } : {}),
    language: useLegalLanguageStore.getState().language,
    appVersion: Constants.expoConfig?.version ?? null,
  };
}

/** Signed in with Google: remember the account for "Continue as", save the session and open the app. */
async function finishGoogleSession(data: any, googleUser: { email?: string; name?: string; photo?: string } | null | undefined): Promise<UserProfile> {
  const profile: UserProfile = data.user || data.profile;

  // Remember Google user details for LinkedIn-style 1-tap display
  const gEmail = googleUser?.email || profile.email;
  const gName = googleUser?.name || profile.name;
  const gPhoto = googleUser?.photo || profile.avatarUrl;
  if (gEmail) {
    mmkvStorage.setObject(LAST_GOOGLE_USER_KEY, {
      email: gEmail,
      name: gName || gEmail.split('@')[0],
      photo: gPhoto || '',
    });
  }

  // Save profile cache and token locally
  mmkvStorage.setString(SESSION_KEY, profile.id);
  mmkvStorage.setObject(USER_PROFILE_KEY, profile);
  saveSession(data, profile?.id);
  await loadAccountData(profile);
  useAuthStore.getState().setUser(await withFullProfile(profile));

  // An older Google account that never accepted the Terms sees the Terms screen by itself while
  // profile.termsAccepted is false. Until then the server refuses the account's requests.

  if (data.accountRestored) {
    showGlobalAlert(
      'Account Restored! 🎉',
      'Welcome back! Your scheduled account deletion has been cancelled and your data has been fully restored..'
    );
  }
  return profile;
}

export const authService = {
  /**
   * Retrieves the saved access token from local MMKV storage
   */
  getAccessToken(): string | null {
    return tokenStore.getAccessToken();
  },

  /**
   * Returns remembered last used Google Account for LinkedIn-style 1-tap display
   */
  getLastGoogleUser(): LastGoogleUser | null {
    const direct = mmkvStorage.getObject<LastGoogleUser>(LAST_GOOGLE_USER_KEY);
    if (direct && direct.email) return direct;

    // Fallback: Check cached user profile if previously authenticated with Google
    const cached =
      mmkvStorage.getObject<UserProfile>(USER_PROFILE_KEY) ||
      mmkvStorage.getObject<UserProfile>('user_profile');
    if (cached?.email && (cached.email.toLowerCase().includes('@gmail.com') || cached.avatarUrl?.includes('google'))) {
      return {
        email: cached.email,
        name: cached.name || cached.email.split('@')[0],
        photo: cached.avatarUrl || undefined,
      };
    }
    return null;
  },

  /**
   * Clears remembered last Google user
   */
  clearLastGoogleUser(): void {
    mmkvStorage.delete(LAST_GOOGLE_USER_KEY);
    // Also forget the phone's Google choice, so the next Google sign-in shows the account list.
    try {
      const { GoogleSignin } = require('@react-native-google-signin/google-signin');
      GoogleSignin?.signOut?.().catch?.(() => {});
    } catch {}
  },

  /**
   * Loads the cached session profile from MMKV, boots the UI,
   * and triggers a background database sync with the NestJS backend in the background.
   */
  async checkSession(): Promise<UserProfile | null> {
    const cachedProfile =
      mmkvStorage.getObject<UserProfile>(USER_PROFILE_KEY) ||
      mmkvStorage.getObject<UserProfile>('user_profile');
    const token = tokenStore.getAccessToken();

    if (!cachedProfile || !token) {
      useAuthStore.getState().setUser(null);
      useAuthStore.getState().setLoading(false);
      return null;
    }

    // Keep cached user immediately so avatar and profile are displayed instantly
    useAuthStore.getState().setUser(cachedProfile);
    useAuthStore.getState().setLoading(false);

    // Sync in background if token exists
    if (token) {
      syncNativeAuthCredentials(tokenStore.getIngestToken() || token, cachedProfile?.id);
      if (!tokenStore.getRefreshToken()) {
        // Signed in before refresh tokens existed: swap the old 30-day token once, silently
        this.upgradeSession(cachedProfile?.id).catch(() => { });
      }
      this.fetchProfile().catch(() => { });
      triggerSync();
    }

    // Sync security settings from backend
    this.fetchSecuritySettings().then((settings) => {
      if (settings) {
        useSecurityStore.getState().setBiometricsEnabled(settings.biometricsEnabled);
        if ([1, 5, 10].includes(settings.autoLockTimeout)) {
          useSecurityStore.getState().setAutoLockTimeout(settings.autoLockTimeout as AutoLockTimeout);
        }
      }
    }).catch(() => { });

    return cachedProfile;
  },

  /**
   * Exchanges an old 30-day token for a 15-minute access token + refresh token, without asking
   * the user to log in again. If it can't (offline), the old token keeps working until it expires.
   */
  async upgradeSession(userId?: string | null): Promise<boolean> {
    const legacy = tokenStore.getAccessToken();
    if (!legacy || tokenStore.getRefreshToken()) return false;
    const rememberMe = mmkvStorage.getBoolean?.('auth_remember_me') ?? true;
    const res = await fetch(`${BACKEND_URL}/auth/upgrade`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${legacy}`, ...SESSION_HEADERS },
      body: JSON.stringify({ rememberMe }),
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    if (!data?.accessToken || !data?.refreshToken) return false;
    // Logged out while this was in flight: don't bring the session back
    if (tokenStore.getAccessToken() !== legacy) return false;
    saveSession(data, userId);
    return true;
  },

  /**
   * Sign-up step check: the error for this email or phone number (already registered,
   * invalid), or null when it's fine. Never throws: offline, rate-limited or an older server
   * all give null, and the final sign-up still checks.
   */
  async checkSignupField(field: 'email' | 'phone', value: string): Promise<string | null> {
    const body = field === 'email' ? { email: value.trim().toLowerCase() } : { phone: formatPhoneNumber(value.trim()) };
    try {
      const response = await fetch(`${BACKEND_URL}/auth/signup/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...SESSION_HEADERS },
        body: JSON.stringify(body),
      });
      if (!response.ok) return null;
      const data = await response.json().catch(() => null);
      return data && data.ok === false && typeof data.message === 'string' ? data.message : null;
    } catch {
      return null;
    }
  },

  async signUp(
    name: string,
    email: string,
    phone: string,
    password?: string,
    turnstileToken?: string,
    ageConfirmed = false,
    dob?: string,
  ): Promise<{ profile: UserProfile; sessionConfirmed: boolean }> {
    const sanitizedEmail = email.trim().toLowerCase();
    const sanitizedPhone = formatPhoneNumber(phone.trim());

    const response = await fetch(`${BACKEND_URL}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...SESSION_HEADERS },
      body: JSON.stringify({
        name,
        email: sanitizedEmail,
        phone: sanitizedPhone,
        password,
        turnstileToken,
        ...consentPayload(ageConfirmed, dob),
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const err: any = new Error(errData.message || 'Failed to sign up.');
      err.status = response.status;
      applyRateLimit(err, response, errData);
      throw err;
    }

    const data = await response.json();
    const profile: UserProfile = data.profile;
    const sessionConfirmed = data.sessionConfirmed;

    if (sessionConfirmed && data.accessToken) {
      // Save profile cache and tokens locally
      mmkvStorage.setString(SESSION_KEY, profile.id);
      mmkvStorage.setObject(USER_PROFILE_KEY, profile);
      saveSession(data, profile?.id);
      mmkvStorage.setBoolean('auth_remember_me', true); // Sign up auto-remembers
      await loadAccountData(profile);
      useAuthStore.getState().setUser(await withFullProfile(profile));

      // Auto-accept terms locally and on backend since user agreed inline during signup
      this.acceptTerms(ageConfirmed).catch(() => {});

    }

    return { profile, sessionConfirmed };
  },

  /**
   * Log in online using NestJS Authentication.
   */
  async logIn(emailOrMobile: string, password?: string, rememberMe: boolean = true, turnstileToken?: string): Promise<UserProfile> {
    const input = emailOrMobile.trim();
    const isMail = input.includes('@');
    const emailOrMobileFormatted = isMail ? input.toLowerCase() : formatPhoneNumber(input);

    const response = await fetch(`${BACKEND_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...SESSION_HEADERS },
      body: JSON.stringify({
        emailOrMobile: emailOrMobileFormatted,
        password,
        turnstileToken,
        rememberMe,
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const err: any = new Error(errData.message || 'Invalid credentials.');
      err.status = response.status;
      err.locked = Boolean(errData.locked || response.status === 423);
      err.lockedUntil = errData.lockedUntil;
      err.remainingSeconds = errData.remainingSeconds;
      err.remainingMinutes = errData.remainingMinutes;
      err.remainingAttempts = errData.attemptsLeft;
      err.tier = errData.tier;
      // Right password, email not confirmed yet: the screen offers "Send a new link".
      err.code = errData.code;
      err.email = errData.email;
      err.linkExpired = errData.linkExpired;
      applyRateLimit(err, response, errData);
      throw err;
    }

    const data = await response.json();
    const profile: UserProfile = data.profile;

    // Save profile cache and token locally
    mmkvStorage.setString(SESSION_KEY, profile.id);
    mmkvStorage.setObject(USER_PROFILE_KEY, profile);
    saveSession(data, profile?.id);
    mmkvStorage.setBoolean('auth_remember_me', rememberMe);
    // Load the account's data while the login button still spins, then open the dashboard
    await loadAccountData(profile);
    useAuthStore.getState().setUser(await withFullProfile(profile));

    if (data.accountRestored) {
      showGlobalAlert(
        'Account Restored! 🎉',
        'Welcome back! Your scheduled account deletion has been cancelled and your data has been fully restored..'
      );
    }


    return profile;
  },

  /**
   * Resends verification email with a fresh secure token.
   * `retryAfterSeconds`: how long the server will refuse another resend (60 s between emails, 5 a day).
   */
  async resendVerificationEmail(email: string): Promise<{ message: string; retryAfterSeconds?: number; sent?: boolean }> {
    const response = await fetch(`${BACKEND_URL}/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Failed to resend verification link.');
    }
    return data;
  },

  /**
   * Dispatches a password reset link to user's registered email
   */
  async requestPasswordReset(email: string): Promise<{ message: string }> {
    const response = await fetch(`${BACKEND_URL}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Failed to request password reset.');
    }
    return data;
  },

  /**
   * Resets password with token and immediately unlocks account
   */
  async resetPassword(token: string, newPassword: string): Promise<{ message: string; success: boolean }> {
    const response = await fetch(`${BACKEND_URL}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token.trim(), newPassword }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Failed to reset password.');
    }
    return data;
  },

  /**
   * Native Google Login flow (stub or bridged verification via ID token)
   */
  async signInWithGoogleNative(forceAccountPicker: boolean = false): Promise<UserProfile | PendingGoogleSignup> {
    if (isRunningInExpoGo()) {
      throw new Error(
        'Google Sign-In uses native Google Play Services, which is not supported in Expo Go. Please sign in with Email & Password in Expo Go, or test Google Sign-In in a standalone APK.'
      );
    }

    const webClientId = getGoogleWebClientId();
    if (!webClientId) {
      throw new Error('Google Web Client ID is not configured.');
    }

    try {
      const { GoogleSignin } = require('@react-native-google-signin/google-signin');

      GoogleSignin.configure({
        webClientId,
        offlineAccess: false,
      });

      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

      // "Use another account": forget the phone's Google choice so the account list shows.
      if (forceAccountPicker) {
        try {
          await GoogleSignin.signOut();
        } catch (_) {}
      }

      // "Continue as <name>": sign in with the same Google account without showing the account
      // list. Only if it's the account the button shows; otherwise, or if Google has nothing saved,
      // fall back to the normal sign-in with the list.
      let signInResult: any = null;
      if (!forceAccountPicker && typeof GoogleSignin.signInSilently === 'function') {
        try {
          const shown = (this.getLastGoogleUser()?.email || '').toLowerCase();
          const silent = await GoogleSignin.signInSilently();
          const silentEmail = (silent?.data?.user?.email || '').toLowerCase();
          if (silent?.type === 'success' && silent?.data?.idToken && shown && silentEmail === shown) {
            signInResult = silent;
          }
        } catch (_) {
          // nothing saved on this phone, or Google couldn't do it quietly: show the list
        }
      }
      if (!signInResult) signInResult = await GoogleSignin.signIn();
      const idToken = signInResult?.data?.idToken || signInResult?.idToken;

      if (!idToken) {
        throw new Error('No ID token returned from Google Sign-In.');
      }

      // Send idToken to backend for cryptographic verification and account linking
      const response = await fetch(`${BACKEND_URL}/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...SESSION_HEADERS },
        // deferSignup: a new person gets a sign-up token, not an account, until they finish
        // the Google sign-up screens (mobile, date of birth, Privacy and Terms)
        body: JSON.stringify({ idToken, deferSignup: true }),
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.message || 'Google Auth verification failed on backend.');
      }

      const data = await response.json();
      const googleUser = signInResult?.data?.user || signInResult?.user;

      if (data?.needsSignup && data?.signupToken) {
        return {
          needsSignup: true,
          signupToken: String(data.signupToken),
          email: String(data.email || googleUser?.email || ''),
          name: String(googleUser?.name || data.name || ''),
          photo: String(googleUser?.photo || data.avatarUrl || ''),
        };
      }
      return await finishGoogleSession(data, googleUser);
    } catch (e: any) {
      console.error('[Auth] Native Google Sign-In failed:', e);
      throw e;
    }
  },

  /**
   * Last step of a Google sign-up: the mobile number, date of birth (DD/MM/YYYY) and "I agree".
   * The server creates the account here, with the Terms accepted, and signs the person in.
   */
  async completeGoogleSignup(pending: PendingGoogleSignup, phone: string, dob: string): Promise<UserProfile> {
    const response = await fetch(`${BACKEND_URL}/auth/google/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...SESSION_HEADERS },
      body: JSON.stringify({
        signupToken: pending.signupToken,
        phone: formatPhoneNumber(phone.trim()),
        name: pending.name,
        ...consentPayload(true, dob),
      }),
    });
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const err: any = new Error(errData.message || 'Couldn’t finish signing up. Try again.');
      err.status = response.status;
      applyRateLimit(err, response, errData);
      throw err;
    }
    const data = await response.json();
    return finishGoogleSession(data, { email: pending.email, name: pending.name, photo: pending.photo });
  },


  /**
   * Sync security settings (biometricsEnabled, autoLockTimeout) with backend
   */
  async updateSecuritySettings(settings: { biometricsEnabled?: boolean; autoLockTimeout?: number }): Promise<void> {
    const token = this.getAccessToken();
    if (!token) return;

    try {
      await fetch(`${BACKEND_URL}/auth/security-settings`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(settings),
      });
    } catch (err) {
      console.warn('[AuthService] Failed to sync security settings with backend:', err);
    }
  },

  /**
   * Fetch saved security settings from backend
   */
  async fetchSecuritySettings(): Promise<{ biometricsEnabled: boolean; autoLockTimeout: number } | null> {
    const token = this.getAccessToken();
    if (!token) return null;

    try {
      const res = await fetch(`${BACKEND_URL}/auth/security-settings`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('[AuthService] Failed to fetch security settings:', err);
    }
    return null;
  },

  /**
   * Fetch complete user profile from backend
   */
  async fetchProfile(): Promise<UserProfile | null> {
    const token = this.getAccessToken();
    if (!token) return null;
    const agreedAtStart = useAuthStore.getState().user?.termsAcceptedAt ?? null;

    try {
      const res = await fetch(`${BACKEND_URL}/auth/profile`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        let profile = await res.json();
        // Agreed to the Terms while this was loading: the reply may be from before that
        if ((useAuthStore.getState().user?.termsAcceptedAt ?? null) !== agreedAtStart) profile = withoutConsent(profile);
        useAuthStore.getState().updateUser(profile);
        return profile;
      } else if (res.status === 403 || res.status === 401) {
        const data = await res.json().catch(() => ({}));
        if (data.code === 'USER_BANNED' || data.code === 'ACCOUNT_DELETED') {
          await this.logOut();
          showGlobalAlert(
            data.code === 'USER_BANNED' ? 'Account Suspended' : 'Account Removed',
            data.message || 'Your account has been suspended by an administrator.',
          );
        }
      }
    } catch (err) {
      console.warn('[AuthService] Failed to fetch profile:', err);
    }
    return null;
  },

  /**
   * Set or change the password from Settings, step 1: emails a 6-digit code to the account.
   * Throws an Error with `code` and `retryAfterSeconds` when a limit is hit.
   */
  async sendPasswordCode(): Promise<{ sentTo: string; expiresInSeconds: number; retryAfterSeconds: number }> {
    return passwordRequest('/auth/password/code', {});
  },

  /** Step 2: checks the code. Gives a one-time ticket, or throws with `code` and `triesLeft`. */
  async verifyPasswordCode(code: string): Promise<{ ticket: string; expiresInSeconds: number }> {
    return passwordRequest('/auth/password/code/verify', { code });
  },

  /**
   * Step 3: saves the new password. The server signs out other devices and sends this phone a
   * fresh session, which is saved here so it stays signed in.
   */
  async savePassword(ticket: string, newPassword: string): Promise<{ changed: boolean }> {
    const rememberMe = mmkvStorage.getBoolean?.('auth_remember_me') ?? true;
    const data = await passwordRequest('/auth/password', { ticket, newPassword, rememberMe });
    const userId = useAuthStore.getState().user?.id ?? mmkvStorage.getString(SESSION_KEY);
    if (data.accessToken) saveSession(data, userId);
    // updateUser also saves the cached profile
    useAuthStore.getState().updateUser({ hasPassword: true, passwordChangedAt: data.passwordChangedAt ?? Date.now() });
    return { changed: !!data.changed };
  },

  /**
   * Update user personal/financial profile
   */
  async updateProfile(fields: {
    name?: string;
    avatarUrl?: string;
    dob?: string;
    gender?: string;
    occupation?: string;
    currentIncome?: number;
    incomeSourcesCount?: number;
    salaryDay?: number | null;
    paySchedule?: UserProfile['paySchedule'];
    moneyCycleData?: UserProfile['moneyCycleData'];
    subscriptionsData?: UserProfile['subscriptionsData'];
  }): Promise<UserProfile | null> {
    const token = this.getAccessToken();
    // Update local state immediately for snappy response
    useAuthStore.getState().updateUser(fields);

    if (!token) return null;

    try {
      const res = await fetch(`${BACKEND_URL}/auth/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(fields),
      });
      if (res.ok) {
        const updated = await res.json();
        useAuthStore.getState().updateUser(updated);
        return updated;
      }
    } catch (err) {
      console.warn('[AuthService] Failed to sync profile with backend:', err);
    }
    return null;
  },

  /**
   * Upload avatar to Cloudinary via backend
   */
  async uploadAvatar(fileData: string): Promise<string | null> {
    const token = this.getAccessToken();
    if (!token) {
      useAuthStore.getState().updateUser({ avatarUrl: fileData });
      return fileData;
    }

    try {
      const res = await fetch(`${BACKEND_URL}/auth/upload-avatar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ fileData }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.avatarUrl) {
          useAuthStore.getState().updateUser({ avatarUrl: data.avatarUrl });
          return data.avatarUrl;
        }
      }
    } catch (err) {
      console.warn('[AuthService] Upload avatar failed:', err);
    }

    // Fallback: save locally
    useAuthStore.getState().updateUser({ avatarUrl: fileData });
    return fileData;
  },

  /**
   * Accept Terms & Conditions and persist status locally and in database
   */
  async acceptTerms(ageConfirmed = false, dob?: string): Promise<boolean> {
    // 1. Record it on the server first: the account stays locked on every device until the
    //    server has it. Throws (and the Terms screen shows an error) if it can't be saved.
    const token = this.getAccessToken();
    if (!token) throw new Error('Not signed in.');
    const res = await fetch(`${BACKEND_URL}/auth/accept-terms`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ agreed: true, ...consentPayload(ageConfirmed, dob) }),
    });
    if (!res.ok) {
      console.warn('[AuthService] Backend accept-terms responded with status:', res.status);
      throw new Error('Couldn’t save your agreement.');
    }
    const data = await res.json().catch(() => ({}));
    const acceptedAt = Number(data?.termsAcceptedAt) || Date.now();

    // 2. New tokens without the "terms pending" mark, so the app's requests are allowed again
    if (tokenStore.getRefreshToken()) await refreshSession().catch(() => undefined);

    // 3. Then close the Terms screen and remember it locally
    // The versions just agreed to: the server's answer, or what this app showed if it's an older server
    const consent = {
      termsVersion: typeof data?.termsVersion === 'string' ? data.termsVersion : TERMS_VERSION,
      privacyVersion: typeof data?.privacyVersion === 'string' ? data.privacyVersion : PRIVACY_VERSION,
      ageConfirmedAt: Number(data?.ageConfirmedAt) || (ageConfirmed ? acceptedAt : useAuthStore.getState().user?.ageConfirmedAt ?? null),
    };
    useAuthStore.getState().updateUser({ termsAccepted: true, termsAcceptedAt: acceptedAt, ...consent, ...(dob ? { dob } : {}) });
    const currentProfile = mmkvStorage.getObject<UserProfile>(USER_PROFILE_KEY);
    if (currentProfile) {
      mmkvStorage.setObject(USER_PROFILE_KEY, { ...currentProfile, termsAccepted: true, termsAcceptedAt: acceptedAt, ...consent });
    }
    return true;
  },

  /**
   * Log out session.
   */
  async logOut(): Promise<void> {
    // Forget the "data version" for this account, so the next login downloads everything
    // (the local stores are wiped below, so a "nothing changed" reply would leave them empty).
    const uid = useAuthStore.getState().user?.id;
    if (uid) {
      // Forget the saved sync version and cursor, so the next login downloads everything
      for (const key of ['sync_etag_v1_', 'sync_cursor_v1_', 'sync_full_at_v1_', 'sync_delta_miss_v1_', 'sync_delta_paused_until_v1_']) {
        mmkvStorage.delete(`${key}${uid}`);
      }
    }

    // Revoke the session on the server first, so the token stops working even if a copy exists.
    // Best effort with a short timeout: sign-out must still finish offline.
    const currentToken = tokenStore.getAccessToken();
    const refreshToken = tokenStore.getRefreshToken();
    // Forget the tokens first, so nothing tries to refresh this session while logging out
    tokenStore.clearAccessToken();
    if (currentToken) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        await fetch(`${BACKEND_URL}/auth/logout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentToken}` },
          // The refresh token lets the server cancel this device's session even if the access token expired.
          // The push token lets it stop this account's pushes to this phone.
          body: JSON.stringify({ refreshToken, pushToken: mmkvStorage.getString(PUSH_TOKEN_KEY) || undefined }),
          signal: controller.signal,
        });
      } catch {
        // Offline or server unreachable; the local wipe below still runs
      } finally {
        clearTimeout(timer);
      }
    }

    try {
      const { GoogleSignin } = require('@react-native-google-signin/google-signin');
      if (GoogleSignin) {
        const hasSignedIn = typeof GoogleSignin.hasPreviousSignIn === 'function'
          ? GoogleSignin.hasPreviousSignIn()
          : typeof GoogleSignin.isSignedIn === 'function'
            ? await GoogleSignin.isSignedIn()
            : false;
        // Keep the phone's Google choice (we don't call GoogleSignin.signOut here), so "Continue
        // as <name>" on the sign-in screen works in one tap. "Use another account" clears it.
        if (hasSignedIn) console.log('[Auth] Left the Google account selected for one-tap sign-in.');
      }
    } catch (e: any) {
      console.log('[Auth] Google Native signout failed or not initialized:', e.message);
    }

    try {
      // 1. Wipe Authentication & Session Tokens
      mmkvStorage.delete(SESSION_KEY);
      mmkvStorage.delete(USER_PROFILE_KEY);
      // "Auto-tracking set up" belongs to the account, not the phone: the next account signed in
      // here gets the setup screen (an account with banks skips it again after its first sync)
      mmkvStorage.delete(TRACKING_SETUP_KEY);
      mmkvStorage.delete('user_profile');
      tokenStore.clearAccessToken();
      mmkvStorage.delete('auth_remember_me');
      mmkvStorage.delete('auth_user_profile');

      // 2. Wipe All Local Financial Records to prevent cross-user data leakage
      const financialKeys = [
        'cache_transactions',
        'cache_income_records',
        'cache_bank_profiles',
        'cache_budgets',
        'cache_budget_custom_categories',
        'cache_budget_excluded_tx_ids',
        'cache_goals',
        'cache_monthly_income',
        'cache_net_worth_snapshots',
        'cache_notifications',
        'cache_peer_allocations',
        'cache_peer_contacts',
        'cache_peer_entries',
        'cache_peer_pending_settlements',
        'cache_peer_tombstones',
        'peer_ledger_version',
        'security_last_bg_time',
      ];
      for (const k of financialKeys) {
        mmkvStorage.delete(k);
      }
      // Salary plan, yearly costs and salary marks belong to this account (saved on its profile)
      useMoneyCycleStore.getState().reset();
      // Subscriptions too; their reminders are cancelled as the list empties
      useSubscriptionStore.getState().reset();

      // Wipe dynamic outbox items and sharded transaction/income partitions
      const allKeys = mmkvStorage.getAllKeys();
      for (const k of allKeys) {
        if (k.startsWith('outbox') || k.startsWith('tx:') || k.startsWith('inc:')) {
          mmkvStorage.delete(k);
        }
      }
    } catch (e: any) {
      console.error('[Auth] Failed to delete MMKV session keys:', e.message);
    }

    syncNativeAuthCredentials(null);

    // 3. Reset In-Memory Zustand Stores
    try {
      useTransactionStore.getState().setTransactions([]);
      useIncomeStore.getState().setIncomeRecords([]);
      useBankStore.getState().setBankProfiles([]);
      // Loaded here, not at the top: pfService uses apiClient, which uses this file
      require('../features/pf/pfService').usePfStore.getState().clear();
      require('../features/creditCards/creditCardService').useCreditCardStore.getState().clear();
      useBudgetStore.getState().setBudgets([]);
      useGoalsStore.getState().setGoals([]);
      useAnalyticsStore.getState().setSnapshots([]);
      useAnalyticsStore.getState().setIncomeCurrentMonth(0);
      useNotificationStore.getState().setNotifications([]);
      useAuthStore.getState().setUser(null);

      // Lazily reset peer store if loaded
      try {
        const { usePeerStore } = require('../store/peerStore');
        usePeerStore?.setState?.({
          contacts: [],
          entries: [],
          storedAllocations: [],
          pendingSettlements: [],
        });
      } catch {
        // Peer store optional
      }
    } catch (e: any) {
      console.warn('[Auth] Error clearing in-memory stores:', e.message);
    }
  },

  /**
   * Schedules account deletion with 7-day grace period, survey reason, and optional password confirmation.
   */
  async requestAccountDeletion(
    reasonCode: string,
    customFeedback?: string,
    password?: string,
  ): Promise<{ success: boolean; message: string; deletionDeadline: number }> {
    const token = tokenStore.getAccessToken();
    if (!token) {
      throw new Error('You must be logged in to delete your account.');
    }

    const response = await fetch(`${BACKEND_URL}/auth/account/request-deletion`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        reasonCode,
        customFeedback,
        password,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.message || 'Failed to schedule account deletion.');
    }

    return data;
  },
};

// When a refresh is refused (logged out elsewhere, banned, session expired), sign out here too.
let endingSession = false;
setSessionEndedHandler(() => {
  if (endingSession) return;
  endingSession = true;
  authService
    .logOut()
    .catch(() => {})
    .finally(() => {
      endingSession = false;
      showGlobalAlert('Session ended', 'Log in again to continue.');
    });
});

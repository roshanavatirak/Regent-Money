# Set or change password (with email code)

Status: built (not released yet). Decisions: no current password needed to change it, minimum 8 characters, other devices are signed out.
Design canvas: https://claude.ai/artifact/JjoQ8mpw9G9HLP7vpwWbjB (Settings row, 3 steps, done screen, code email).

## What the user gets

- People who signed up with Google have no password today, so they can only log in with Google.
- New row in **Settings → Privacy**: **Password**.
  - No password yet: "Set a password" · "Also log in with email and password".
  - Has a password: "Change password" · "Last changed 12 Nov" (or "Signed in with Google too" for Google accounts).
  - Shown to everyone: Google accounts and email accounts.
- Flow (3 steps, one screen):
  1. **Verify it's you**: "We'll send a 6-digit code to r•••••k@gmail.com" → Send code.
  2. **Enter code**: 6 boxes, paste fills all of them (Gmail shows "Copy code"), resend after 60 s.
     No Verify button: the code is checked by itself as soon as the 6th digit is in (typed or pasted),
     with "Checking code…" while it waits. Wrong code: boxes clear, keyboard stays open, "2 tries left".
  3. **New password**: password + confirm, show/hide eye, "At least 8 characters" under the title. No strength meter.
  4. Done: "Password set. You can now log in with r•••••k@gmail.com and your password." Other devices are signed out; this phone stays signed in.
- Google sign-in keeps working. Nothing changes for people who never open this.

## Already in the app (checked, don't rebuild)

- **Forgot password** (email link, `POST /auth/forgot-password` → `reset-password`) already works for Google accounts, because it doesn't check whether a password exists. So a Google user *can* get a password today, but only from the login screen, and nobody would think to do that. This feature makes it a proper, visible option from Settings.
- Rate-limit helpers exist for both email kinds: `backend/src/auth/password-reset-limit.ts` (Redis, per account) and `verification-limit.ts` (Postgres, per account). The new code copies the Redis one.
- `revokeSessions`, the security log (`backend/src/privacy/security-log.service.ts`) and Brevo email (`backend/src/mail/mail.service.ts`) are reused.
- The password field, eye toggle and strength meter already exist in `src/navigation/authScreens.tsx` (`Field`, `EyeToggle`, meter). Move them into a shared component and use them in both places, rather than copying them.

## Backend (NestJS)

1. **Profile**: `getProfile` adds `hasPassword: !!user.passwordHash` and `passwordChangedAt`.
   Don't use `authProvider` for this: it says `google` for email accounts that later signed in with Google (`auth.service.ts:958`).
   `passwordChangedAt` is read from the security log (newest `password_set` / `password_reset` event), so **no migration or new column** is needed.
2. **`POST /auth/password/code`** (signed in). Sends a 6-digit code to the account email.
   - The code is made with `crypto.randomInt`, stored hashed (HMAC-SHA256 with JWT_SECRET) in Redis `pwd_code:{userId}` with a try counter, and lasts **10 minutes**. A new code cancels the old one.
   - Limits per account (`backend/src/auth/password-code.ts`, kept free of Nest so it is easy to test):
     at least **60 s** between codes, at most **5 codes a day**, then wait until tomorrow.
     Plus `@Throttle` 3 a minute per address. The reply says `retryAfterSeconds` so the app can show a timer.
   - Why it matters: Brevo free plan sends 300 emails a day for the whole app. Without limits, one person tapping "resend" could use them up.
   - Reply: `{ sentTo: "r•••••k@gmail.com", expiresInSeconds: 600, retryAfterSeconds: 60 }`.
   - Accounts without an email (shouldn't exist) get a clear error.
3. **`POST /auth/password/code/verify`** `{ code }`.
   - Checks the code in constant time. **5 wrong tries** burns the code ("Ask for a new code").
   - On success it deletes the code and returns a one-time `ticket` (random, Redis, 10 minutes, tied to the user).
4. **`POST /auth/password`** `{ ticket, newPassword }`.
   - The ticket must belong to this user. Using it deletes it (single use).
   - Password 8–128 characters, not the same as the email, bcrypt cost 10 (same as today).
   - Saves `password_hash`.
   - Signs out every other device (`revokeSessions`), then returns a **fresh session** for this phone so the user isn't kicked out.
   - Clears login lockouts (same as `resetPassword`).
   - Writes a security log entry ("password set" or "password changed").
   - Sends a short "Your Regent Money password was set/changed. Not you? Reset it" email (not counted in the code limit).
5. **Emails**: two new templates in `mail.service.ts` using the existing `email-layout.ts`: the code email (big code, "expires in 10 minutes", "never share this code") and the changed-password notice.
6. **Tests** (`password-code.spec.ts`): code expiry; 60 s gap; 5 a day; 5 wrong tries burns the code; ticket single use and tied to the user; other sessions revoked and this one kept; `hasPassword` flips to true; Google login still works afterwards; email+password login works afterwards.

## App (Expo, JS only, so it ships as an OTA update)

1. `src/services/authService.ts`: `sendPasswordCode()`, `verifyPasswordCode(code)`, `savePassword(ticket, password)`. Save the returned session with `saveSession` so the phone stays signed in.
2. New screen `src/navigation/PasswordScreen.tsx` (stack route `Password`), with three steps in one screen. It uses the shared form pieces from authScreens:
   - `CodeBoxes` component: 6 boxes, numeric keyboard, paste fills everything, `autoComplete="one-time-code"`.
     It calls `onComplete(code)` once all 6 digits are in, and the screen sends it straight away (inputs locked while
     it checks, so a fast double entry sends only once). On a wrong code it clears the boxes and focuses the first one.
   - The resend timer comes from the server's `retryAfterSeconds`, not a guess.
   - Errors use the existing banner styles: wrong code ("2 tries left"), expired, too many codes ("Try again tomorrow").
3. `SettingsScreen.tsx`: new `Row` under **Privacy** (icon `key`, tone `blue`), with a subtitle based on `hasPassword`.
   The row stays hidden until the profile says whether there is a password (old cached profiles trigger a profile refresh).
4. The `user` in the auth store gets `hasPassword` / `passwordChangedAt` from `/auth/profile`, so the row updates right after saving.
5. Helpers and tests: `src/features/password/passwordForm.ts` and `passwordForm.test.ts` (rules, code cleaning, countdown, row copy, masked email).

## Release order

1. Deploy the backend to Render (no migration needed). Old apps don't call the new routes, so nothing breaks.
2. Publish the app as an OTA update (`npm run update:production -- "Set or change password"`). No new APK is needed.

## Decisions (agreed 2026-12-07)

- Change password does **not** ask for the current password: the email code already proves it's you.
- Minimum length 8 here (signup and reset still allow 6; raise them later).
- Other devices are always signed out after a set or change; this phone gets a fresh session.

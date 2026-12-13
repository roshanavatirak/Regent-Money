# Launching bank email reading (Gmail and Outlook)

Launch work for reading bank alert emails. The design is in
[../plans/email-reading.md](../plans/email-reading.md). Forwarding addresses are on hold, so this
covers Gmail and Outlook on Android only.

> Policy note: this reflects Google and Microsoft rules as understood in late 2026. Before you
> submit, re-read Google's [API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)
> and the Play [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311).

## 1. Checklist (in order)

| # | Step | Where |
|---|---|---|
| 1 | Deploy the backend. Migration `1730000023000-AddEmailReading` adds `email_id` and the two mailbox tables. Set `EMAIL_READING_ROLLOUT_PERCENT=0`; leave `EMAIL_READING_PROVIDERS` unset (both). Only admins can connect. | Render |
| 2 | Publish privacy policy **v2.10** on the website, matching `src/constants/legalContent.ts`, including the Google Limited Use sentence. Link the policy from the website's home page (Google checks this). | raodevstudios.in/privacy |
| 3 | Google Cloud: enable the Gmail API. OAuth consent screen: add `gmail.readonly`, home page, privacy policy, authorised domains, and test users (100 at most until verified). Submit for verification (section 4). | Google Cloud console |
| 4 | Microsoft Entra: app registration as in the plan's Phase 3 section; start **publisher verification** (needs a Microsoft Partner Network ID). | Entra admin center |
| 5 | New native build (background task and Microsoft sign-in are native) with `EXPO_PUBLIC_MS_CLIENT_ID` set. Raise the runtime version so older installs don't get this over the air. | EAS / GitHub APK |
| 6 | Update the **Data safety** form (section 2). | Play Console › App content |
| 7 | Test with admin accounts on 3+ phones (one Xiaomi or Vivo): connect, 30-day history, Check now, a real payment, pause, disconnect. | phones |
| 8 | Roll out (section 5). | Render |

**Privacy policy version:** the app asks everyone who agreed to 2.9 to agree to 2.10 the first time
they open a build with this change, even while email reading is at 0%. Ship the version bump in
the same release as the feature, after step 2, not earlier.

## 2. Data safety form

Play counts data as **collected** only when it leaves the phone. Email text is read and dropped on
the phone, so it isn't collected.

| Data type (Play's names) | Collected | Shared | Optional | Purpose | Notes |
|---|---|---|---|---|---|
| Financial info › **Purchase history** | Yes | No | Yes | App functionality | Already declared for SMS: amount, paid or received, counterparty, time, reference. |
| Financial info › Other financial info | Yes (already declared) | No | Yes | App functionality | Account last digits. |
| Personal info › **Email address** | Yes (already declared for the account) | No | Yes | App functionality | Add: the connected mailbox address, stored encrypted. |
| Messages › **Emails** | **No** | No | – | – | Email text never leaves the phone. Don't declare it. |

Also confirm: encrypted in transit (yes); users can request deletion (yes).

## 3. In-app disclosure (already built)

Settings › Bank emails shows this before Google's or Microsoft's screens:
- what's read: only emails from your bank's known addresses, for the accounts chosen
- what leaves the phone: amount, counterparty, time, last digits, reference (never the email)
- that it checks in the background, a few times an hour at most
- how to stop: pause or disconnect
- "Agree and continue", "Not now", and a link to the privacy policy

**Record a demo video** for Google (they require one for restricted scopes):
1. Settings › Bank emails, then the disclosure, then Agree and continue.
2. Choose accounts, then Continue with Google, then Google's consent screen showing the Gmail
   read-only scope.
3. Back in the app: the mailbox card, then Check now, then a transaction appears.
4. Disconnect.

Show the OAuth client id (Google Cloud › Credentials) in the video, as Google asks.

## 4. Google verification answers

**Scope:** `https://www.googleapis.com/auth/gmail.readonly` (restricted).

**Why this scope:**
> Regent Money is a personal finance tracker. With the user's opt-in, it reads bank transaction
> alert emails (for example "Rs 400 debited from your account") to record the user's spending and
> income automatically. The app searches only for emails from the user's banks' sender domains and
> opens only those. No narrower scope can search and read message bodies.

**How the data is handled:**
> Gmail is read on the user's Android phone. Email content is never sent to our servers or any third
> party. The phone extracts only the transaction fields (amount, direction, counterparty, time,
> account last digits, reference number) and sends those to the user's Regent account. The access
> token stays on the phone (Google Play services); the server holds no Google token. Users pause
> or disconnect in the app; disconnecting revokes the grant.

**Limited Use:** the privacy policy states that Regent's use of information received from Google
APIs follows the Google API Services User Data Policy, including the Limited Use requirements.

**Security assessment (CASA):** Google decides whether one is needed. Apps that keep restricted-scope
data only on the device and don't send it to a server have generally been exempt. If Google asks
for one anyway, keep Gmail limited to test users (`EMAIL_READING_PROVIDERS=outlook` for everyone
else) and decide then.

## 5. Rollout

Controlled from Render with no app release (`backend/src/sync/email/email-rollout.ts`):

| Variable | Effect |
|---|---|
| `EMAIL_READING_ROLLOUT_PERCENT` | 0–100: share of users who see Bank emails and can connect. Raising it only adds people. Admins always can. |
| `EMAIL_READING_PROVIDERS` | `gmail,outlook` (default), `outlook`, `gmail` or empty. A provider left out can't be connected **and** its rows are refused (`provider_off`). |

Suggested steps, one week each, checking the numbers before each step:
1. Admins only (0%).
2. 5%. If Google hasn't verified the app yet, use `EMAIL_READING_PROVIDERS=outlook`.
3. 25%.
4. 100%.

**Numbers:** `GET /admin/email-reading/stats?days=7` (admin sign-in).

| Number | Look for |
|---|---|
| `rows.deleted` ÷ `rows.withEmail` | Under 1%. More means duplicates are slipping past matching. |
| `rows.noAccount` | Rows still waiting for a "Which account?" answer. Should stay small. |
| `rows.emailWithoutSms` | Payments only email caught: the feature's value. |
| `mailboxes.withError`, `errors` | `signed_out` rising means tokens are being lost. |
| `mailboxes.disconnectedWithin30Days` | High means people don't find it worth it. |

Render logs: `[email-ingest] rejected N from <domain>:dkim` means a bank's emails fail the sender
check (they changed signing domain, or the sender list is wrong). Fix `email-senders.ts`.

## 6. Stopping

- **Stop new connections:** `EMAIL_READING_ROLLOUT_PERCENT=0`. Existing mailboxes keep working.
- **Stop all reading for a provider:** remove it from `EMAIL_READING_PROVIDERS`. The phones keep
  checking but the server refuses their rows; no balance moves.
- **Remove from the app:** a build with `EXPO_PUBLIC_EMAIL_READING=0`.

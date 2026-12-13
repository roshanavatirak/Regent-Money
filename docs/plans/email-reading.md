# Email reading: bank alert emails as a detection source

Status: Phases 1–3 and 5 built, not committed, not yet tried on a phone (2026-12-12). Forwarding (Phase 4) is on hold: Gmail and Outlook only for now (decided 2026-12-12); see the "what was built" sections at the end. Replaces the shelved [email-scanning.md](email-scanning.md) where they differ.

## What the user gets

The user connects a mailbox (Gmail, Outlook, or any other through a forwarding address) and
links it to one or more of their bank accounts. When a transaction alert from that bank lands in
the mailbox (debit, credit, card spend, UPI), Regent creates the row on the right account, the
same way SMS and payment notifications do. A payment seen by SMS and by email is one row.

## Decisions taken

| Question | Decision |
|---|---|
| Where mail is read | **On the phone** for Gmail and Outlook (read-only sign-in). Email text never reaches the server; only parsed rows do. |
| "Any other mail" | **Forwarding address** (`<token>@in.<domain>`) received by **Cloudflare Email Routing**, parsed on the server in memory and thrown away. |
| Mailbox ↔ accounts | User **picks one or more accounts** per mailbox. Each email goes to the linked account whose account or debit-card last 4 matches; if no last 4 and only one linked account is at that bank, it goes there; otherwise Needs review. |
| First-connect history | **User chooses**: None / 30 days / 90 days. |
| Same payment from SMS / notification | **Merge silently** into one row (reference match, or amount + account + direction within 6 h with exactly one candidate). Two or more candidates → the existing "Did you pay twice?" review. |
| Email kinds in v1 | **Alerts only.** Card statements and merchant receipts are later phases. |
| Platforms | **Android first.** iPhone later (it is the bigger win there, since iOS has no SMS reading). |
| Rejected | Server-side Gmail tokens with push (yearly paid Google security assessment, high-value tokens on the server); IMAP with an app password (storing mail passwords). |

## How it fits the existing pipeline

What exists today and is reused:

- **Parsing.** `src/services/smsParser.ts` (phone) and `backend/src/sync/sms-parser.util.ts`
  (server) give `amount`, `type`, `kind`, `confidence`, `accountSuffix`, `referenceId`,
  `merchant`, `counterpartyKey`, and `smsTemplateKey`.
- **Ingest.** `SyncService.ingestSmsItems` is the single path that decides same / merge / legacy /
  duplicate / new against stored rows (`classifySms`, `classifyNotification` in
  `backend/src/sync/sms-dedupe.util.ts`), builds encrypted rows (`buildSmsLedgerEntity` +
  `FieldCipherService`), links self transfers (`transferLinker`), and opens duplicate reviews.
- **Credit guard.** `smsDecision` + the user's template answers (`loadTemplateRules`) hold unsure
  credits as `needs_review` and never count them.
- **Account routing.** `ingestDirectSms` / `ingestDirectNotification` match by bank name, account
  last 4, then linked debit-card last 4 (`debitCardsOf`), and respect `bank_profiles.sms_consent`.
- **Source manifests.** `notification-sources.ts` + `GET /sync/notification-sources` lets the
  server change which sources are read without an app release.

Email becomes a third "bank-authoritative" source next to SMS: an email row moves the balance;
a notification row does not.

```
Phone (Android)                                              Server (Render)
───────────────                                              ───────────────
Connect Gmail / Outlook (read-only)
Link accounts + choose history (None/30/90 d)  ── POST /mail/connections ──▶ mailbox_connections
                                                                              mailbox_account_links
On app open, adaptive background checks, 10 min after a payment:
  GET /mail/senders (allow-list, cached, versioned) ◀──────────────────────── email-senders.ts
  Search ONLY allow-listed senders, after:<last run − 1 h>
  For each message: sender auth check (DKIM pass for allowed domain)
  HTML → text → emailParser → parsed fields
  Drop the email from memory
  POST /mail/ingest { mailboxId, items[] } ────────────────────────────────▶ route to linked account
                                                                              classifyEmail / classifySms
                                                                              ingestSmsItems (source email)
                                                                              balance, reviews, transfers

Other mailbox                                                Cloudflare Email Routing
  user's filter forwards bank mail ─▶ <token>@in.<domain> ─▶ Email Worker ─▶ POST /inbound/email
                                                              (signed, size-capped)   │
                                                                     token → user, sender + DKIM check,
                                                                     emailParser (server copy), ingest,
                                                                     raw message discarded
```

## Provider integration

### Gmail (phone)

- **Library:** `@react-native-google-signin/google-signin` (already used for login).
  `GoogleSignin.addScopes({ scopes: ['https://www.googleapis.com/auth/gmail.readonly'] })`
  (incremental consent). Access tokens come from `GoogleSignin.getTokens()`; Google Play
  services refreshes them, so no refresh token is kept by the app.
- **Different account from login:** the connect flow lets the user pick any Google account on the
  device; the chosen address is shown before linking.
- **Fetch:** `users.messages.list` with
  `q = from:(<allow-listed senders for the linked banks>) after:<epoch>` and only then
  `users.messages.get?format=full` for those ids. Regent never lists, opens or reads headers of
  any other mail. The search *is* the filter. No `historyId` needed; the cursor is the last
  successful run time minus a 1 h overlap (duplicates are absorbed by `email_id`).
- **Trash and Spam:** search with `includeSpamTrash=true`, so a bank email the user deleted (or
  Gmail put in Spam) before Regent checked is still found. Gmail keeps Trash for 30 days, so
  only an email deleted *and* emptied from Trash before the next check is missed (the SMS
  usually covers it). The DKIM check still applies, so spam pretending to be a bank is ignored.
- **Scope review:** `gmail.readonly` is a restricted scope → Google OAuth verification (privacy
  policy, Limited Use statement, demo video, scope justification). Up to 100 test users before
  verification. Google has generally not required the paid security assessment (CASA) when
  restricted data never leaves the device; **confirm this in the application** before launch.
- **Disconnect:** revoke the token (`https://oauth2.googleapis.com/revoke`). This revokes the
  whole Google grant to Regent; Regent's own session is unaffected, and the next "Sign in with
  Google" simply asks again.

### Outlook / Microsoft 365 (phone)

- **Library:** OAuth 2.0 auth-code + PKCE against the Microsoft identity platform (an Expo auth
  session or MSAL wrapper; check the v56 Expo docs first per AGENTS.md). Scopes `Mail.Read`
  and `offline_access`, delegated.
- **Tokens:** refresh token in `react-native-keychain` (Keystore-backed); never in MMKV, never
  sent to the server.
- **Fetch:** Graph `GET /me/messages?$search="(from:<domain> OR …) AND received>=<day>"` for
  ids, then each new one with
  `$select=from,receivedDateTime,internetMessageId,internetMessageHeaders,body`. (Built this way
  instead of `$filter` on exact addresses: banks send from many addresses on one domain, and
  `$filter` can't match a domain. `received` works by day, so the day before is read again; the
  seen-id list stops repeats.)
  `/me/messages` covers every folder, including Deleted Items and Junk, so deleted bank emails
  are found the same way as on Gmail.
- **Review:** Azure app registration with **publisher verification** (removes the "unverified"
  warning). Personal accounts consent themselves; some work tenants need admin consent; show a
  clear error for those.
- **Disconnect:** delete the stored refresh token; link to account.live.com/consent to remove the
  grant fully.

### Any other mailbox (forwarding)

> **On hold (2026-12-12):** only Gmail and Outlook are supported for now. Nothing below is built
> beyond the server's `forward` mailbox type and token, which stay unused (creating one fails
> without `MAIL_INBOUND_DOMAIN`, and the app never offers it).

- **Address:** `<random 16-char token>@in.<domain>`, one per mailbox connection, created by the
  server. The token is the only link to the user; it can be rotated.
- **Receiving:** Cloudflare Email Routing catch-all on the `in.` subdomain → an Email Worker
  that rejects mail over 512 KB, then POSTs the raw MIME to `POST /inbound/email` with an HMAC
  signature header (shared secret in Render env). Needs the domain's DNS on Cloudflare (MX for
  the subdomain only; outgoing Brevo mail is unaffected).
- **Server handling:** verify HMAC → find connection by token → sender on the allow-list →
  DKIM/ARC check (`mailauth`) → parse with the server copy of the email parser → ingest →
  raw message discarded. Nothing from a non-allow-listed sender is parsed or stored; it is
  counted per connection only.
- **Forwarding confirmation:** Gmail and Outlook.com send a confirmation code to the new
  forwarding address. The server recognises these (from the provider's known sender), extracts
  the code or link, and shows it on the setup screen (stored encrypted, deleted after use or
  24 h).
- **Forwarded DKIM:** a forwarded message often keeps the bank's original DKIM signature, but not
  always. If it fails: debits are created as `needs_review`; credits are never counted.

## Sender allow-list and authentication

- New `backend/src/sync/email-senders.ts`, same shape as `notification-sources.ts`:
  `{ bankName, fromAddresses[], dkimDomains[], kind: 'alert' }`, a version number, and
  `GET /mail/senders`. Start with the 10–15 most common banks among users (HDFC, ICICI, SBI,
  Axis, Kotak, IDFC FIRST, Yes, IndusInd, Federal, AU, plus card issuers that send alerts).
- The phone only queries senders of the banks the mailbox is linked to.
- An email counts only if `Authentication-Results` (Gmail/Outlook) or `mailauth` (forwarding)
  shows `dkim=pass` with `d=` on that bank's `dkimDomains`. Failures are logged as counts per
  domain, never with content.

## Parsing

- **Phone:** `src/services/emailParser.ts`
  - HTML → plain text (strip styles, tables to lines, footers and disclaimers removed by marker).
  - Per-bank email templates where wording differs from SMS; otherwise fall back to the SMS
    rules in `smsParser.ts` (amount, direction, `kind`, confidence, merchant, counterparty,
    last 4, reference).
  - Transaction time from the body when stated; else the mail's received time (flagged
    `timeApprox` so de-dup uses the wider window).
  - `templateKey` = `smsTemplateKey('MAIL<sender domain>', passage)` (same `tpl_` format; the
    sender part keeps it apart from SMS templates), so Needs review, Saved answers and automatic
    fixes work unchanged.
  - `emailId` = `mail_<hash of Message-ID>`.
- **Server:** `backend/src/sync/email/email-parser.util.ts`, a copy used only for forwarded mail (as
  `sms-parser.util.ts` mirrors `smsParser.ts`). Both run the same fixture file.
- **Fixtures:** `src/services/__fixtures__/email-cases.json`, written by hand from real samples
  (no real email text is committed). Each bank: debit, credit, card spend, UPI, refund,
  reversal, OTP/marketing (must be ignored).
- **No AI** on email text (Google Limited Use); the existing AI category step only sees the
  parsed merchant, as for SMS.

## Routing to an account

For each parsed email, among the mailbox's **linked** accounts at the sender's bank:

1. account last 4 = parsed last 4 → that account;
2. else a linked debit card last 4 matches → that card's account;
3. else no last 4 and exactly one linked account at that bank → that account;
4. else → row with no account, `needs_review` ("Which account?"), reusing the account picker
   in `src/features/globalScan/AccountPickerSheet.tsx`.

A bank email for an account that is **not** linked to this mailbox is ignored (the user chose
which accounts this mailbox may feed). Accounts with `sms_consent = false` are respected the same
way, so one switch still stops automatic detection for that account.

## De-duplication with SMS and notifications

New column `email_id` on `finance.transactions` and income records (like `notif_id`).
New window `EMAIL_WINDOW_MS = 6 h` (email can lag); `30 min` when the email states the exact time.

| Stored row | Email arrives | Result |
|---|---|---|
| Same `email_id` | — | No-op (re-scan, retry, overlap). |
| SMS row, same reference | — | Attach `email_id`. Balance unchanged. |
| SMS row, same amount + account + direction in window, one candidate | — | Attach `email_id`. Balance unchanged. |
| Notification-only row (balance not moved) | matches as above | **Merge**: write `email_id` + account; email moves the balance (as an SMS merge does today). |
| Two or more candidates | — | Existing "Did you pay twice?" review. |
| Nothing | — | New row `tx_mail_…` / `income_mail_…`; moves balance like SMS. |

| Stored row | SMS / notification arrives later | Result |
|---|---|---|
| Email row | SMS, same reference or amount + account in window | `classifySms` gets a new "email-only" branch → attach SMS identity, **no** second balance move. |
| Email row | Notification | `classifyNotification` already attaches by reference or amount; widen its window for email rows. |

Deleted rows still count, so a payment the user deleted is not brought back by its email.
Implementation: `classifyEmail()` in `sms-dedupe.util.ts`, plus `email_id` in `LedgerRow`,
`loadSmsLedgerRows` and `smsReviewKeys`. Every pair and order gets a spec next to
`notif-dedupe.spec.ts`.

## Backend

### Entities and migration

`1730000023000-AddEmailReading.ts` (plus the startup `ALTER … IF NOT EXISTS` pattern used for
`template_key`):

- `finance.transactions.email_id text null`, same on income records; partial index
  `(user_id, email_id) where email_id is not null`.
- `core.mailbox_connections`
  - `id text pk`, `user_id uuid`, `provider` (`gmail` | `outlook` | `forward`)
  - `enc_address bytea` (field cipher); a second connect of the same address is refused by
    comparing the user's (at most 5) decrypted addresses, so no blind index
  - `forward_token text unique null`, `forward_verified_at bigint null`
  - `history_days smallint` (0 / 30 / 90), `connected_at`, `last_synced_at`, `last_error text null`
  - `status` (`active` | `paused` | `revoked`), `updated_at`, `is_deleted`
- `core.mailbox_account_links`: `mailbox_id`, `bank_profile_id`, `user_id`, pk on the pair.
- No email text, subject, OAuth token or Gmail/Graph cursor is stored on the server.

### Endpoints (`backend/src/sync/email/`, registered in `SyncModule`)

| Endpoint | Purpose |
|---|---|
| `GET /mail/senders` | Allow-list manifest (versioned). |
| `GET /mail/connections` | The user's mailboxes, linked accounts, last sync, errors. |
| `POST /mail/connections` | Create (provider, address, linked accounts, history days); for `forward` returns the address. |
| `PATCH /mail/connections/:id` | Change linked accounts, pause/resume. |
| `DELETE /mail/connections/:id` | Disconnect (rows already saved stay; removing them is Phase 2). |
| `POST /mail/ingest` | Phone-parsed items `{ mailboxId, items: [{ emailId, senderDomain, dkimPass, type, amount, merchant, timestamp, timeApprox, accountSuffix, isDebitCard, referenceId, counterpartyKey, kind, confidence, templateKey, availableBalance }] }` → route → `ingestSmsItems` with email identity. |
| `POST /inbound/email` | Cloudflare Worker webhook (HMAC, no user auth). |
| `GET /mail/connections/:id/forward-code` | Pending forwarding confirmation code. |

All writes go through `withUserLock`, call `invalidateUserSyncCache`, and the stated
`availableBalance` updates the balance only if newer than `balance_as_of` (same rule as SMS
catch-up).

### Also touched

- `backend/src/privacy/security-log.ts`: log connect, link change, disconnect (no address).
- `backend/src/admin/account-erasure*`: erase mailbox tables; revoke any forwarding token.
- `backend/src/health/data-health.service.ts`: counts of email rows, review rate, DKIM failures.
- Sync payload (`syncForClient` / `syncDelta`) carries `emailId` so the phone can show the source.

## Phone (Android)

- `src/services/mail/gmailReader.ts`, `outlookReader.ts`: search, fetch, auth check.
- `src/services/emailParser.ts` (+ tests and fixtures; built in Phase 1).
- `src/services/mail/emailSyncService.ts`: one run at a time (lock in MMKV), on the schedule
  below. Background runs use an Expo background task on WorkManager (verify the API in the v56
  docs).

### When the phone checks the mailbox

Not real time: Gmail and Outlook can't wake the app the way an SMS does. The app checks on its
own, as little as it can:

1. **App open.** One check when the app opens or comes back to the screen; skipped if the last
   check was under 1 minute ago. No repeated checks while the app stays open.
2. **Adaptive background checks.**
   - Start at every 15 min (Android's minimum; Android may run it later).
   - Each check that finds nothing doubles the wait: 30 min, 1 h, 2 h, up to 3 h.
   - A check that finds a bank email resets it to 15 min.
   - No checks at night (23:00–07:00), with battery saver on, or without internet.
   - About 10–20 checks a day instead of 96.
3. **One check after a payment.** When a payment-app notification is ingested, one check is
   scheduled about 10 min later (bank emails lag the payment). Skipped if the bank SMS has
   already recorded that payment by then.

Each check asks for the linked banks' emails since the last successful check, so a long gap
(phone off, app unused for days) loses nothing: the next check picks up everything, with each
row at its original time. Gmail notifications are never used as a trigger, because Gmail stays on
`NEVER_NOTIFICATION_SOURCES`.
- Token storage: Outlook refresh token in `react-native-keychain`; Gmail via Play services.
- Store: connected mailboxes in the bank store slice; row source shown from `emailId`.
- Remote flag `emailReading` (off by default) so it can ship dark.

## UI screens (minimal copy; mockups on the Claude Design canvas when asked)

1. **Settings → Transactions → Email**: list of connected mailboxes (address, linked accounts,
   last checked) and **Add email**.
2. **Add email** sheet: Gmail / Outlook / Other.
3. **Disclosure** (before any sign-in, like the notification-access disclosure): read: only
   emails from your bank; never: any other email, never stored, never shown to anyone. One
   button.
4. **Link accounts** sheet: checkboxes of the user's accounts (banks matching the sender list
   pre-ticked) + history: None / 30 days / 90 days.
5. **Forwarding setup** (Other): the address with Copy, 3 short steps for the user's provider,
   then the confirmation code when it arrives, then "Waiting for first bank email" → done.
6. **Mailbox detail**: linked accounts (editable), last checked, Check now, Pause, Disconnect
   (toggle: also remove rows found only by this email).
7. **Row detail**: a small "Email" source chip, like the existing SMS / notification ones.
8. **Needs review**: "Which account?" and "From a forwarded email we couldn't verify" reasons.

## Privacy, consent and policy

- Read only allow-listed bank senders; the search query enforces it.
- Email content stays on the phone (Gmail/Outlook); forwarded mail is processed in memory and
  discarded. Only parsed fields are stored, encrypted like SMS rows.
- New consent version in `src/services/consentVersions.ts`; privacy policy and Hindi text in
  `src/constants/legalContent.ts` / `legal/hi.ts`; Google Limited Use statement on the website.
- Play Console Data safety form (email content: processed on device, not collected), and DPDP
  purpose, withdrawal (disconnect) and erasure.

## Privacy guarantees (2026-12-12, locked in by tests)

Every rule below has a unit test (`src/services/mail/emailPrivacy.test.ts`, `backend/src/sync/email-ingest.spec.ts`).

| Rule | Where |
|---|---|
| Only bank senders: the phone searches only domains built into the app. The server's sender list can narrow it, never widen it; personal mail domains (gmail.com, outlook.com…) are never trusted. | `trustedSenders`, `BUILT_IN_SENDERS` (= `EMAIL_SENDERS`, checked by a test) |
| Headers before content: for each search result the phone first reads only From, Message-ID and Authentication-Results. The content is downloaded only for a listed bank domain **and** a DKIM pass for that bank. Look-alike or forged "bank" mail is never opened. | `readHeaders` / `readBody` in both readers, `emailSyncService.checkMailbox` |
| Sensitive emails skipped whole: OTPs and verification codes, statements and bills, password, login, KYC, Aadhaar/PAN, beneficiary, mandate and collect-request emails, and anything over 20,000 characters. Safety warnings ("never share your OTP") don't count. Nothing from a skipped email is parsed or sent. | `sensitiveEmailReason` |
| Only allow-listed fields leave the phone, each checked for shape: amount, debit/credit, merchant (emails, links, phone numbers and 5+ digit runs removed, 60 characters max), time, last 3–4 account digits, a 6–32 character letters-and-digits reference, a `vpa:`/`acct:` counterparty key, kind, confidence, template hash, balance, sender domain, a hashed email id. Never the subject, body, sender address or anything else. | `cleanIngestItem`, `cleanMerchant` |
| The server checks the same shapes again (`forbidNonWhitelisted`, patterns for reference and account digits) and cleans the merchant again before storing. | `EmailItemDto`, `cleanEmailMerchant` |
| Notifications are stored encrypted. Pushes show the amount and merchant like a bank's own alert ("Which account? ₹400"), and pass through Expo and Google (FCM) over TLS. The server's copy of every notification (`core.notifications` title, text, details) and smart-alert log (`core.notification_log` title, text, numbers) is AES-256-GCM encrypted with the user's key; only the type, read/answered state and SMS identity hashes stay readable. Rows stored before are encrypted on startup. The "Which account?" details carry only row ids. | `notification-cipher.ts` (+ spec), `NotificationsService`, `SignalsService`, migration `1730000024000` |
| No email content can reach the server: there is no inbound endpoint, and connecting a forwarding mailbox is refused. | `MailboxService.connect` |
| At rest: amounts, merchants, notes and counterparties AES-256-GCM per field on the server; the mailbox address AES-256-GCM; on the phone, MMKV AES-256 with a Keystore-wrapped key, the Outlook refresh token in the Android Keystore (this device only), the Gmail token held by Google Play services. In transit: HTTPS only (cleartext blocked by `network_security_config.xml` except local dev hosts), system CAs only. | existing |
| Disconnect: Gmail access revoked, the Outlook token deleted from the phone, the mailbox address erased on the server, its links deleted. | `emailSyncService.disconnect`, `MailboxService.disconnect` |

Trade-off: an alert email that also contains an OTP code, a "due" amount or a login notice is skipped (the SMS or notification usually still records it).

## Phases

| Phase | Work | Size |
|---|---|---|
| 0. Samples | Collect consented alert emails from the top 10–15 banks; write fixtures; confirm Google's CASA stance for on-device reading; put the domain's DNS on Cloudflare. | 1 week |
| 1. Core | `email-senders.ts` + manifest; email parser (phone + server) with fixtures; `email_id` columns + migration; `classifyEmail` and the SMS/notification branches with specs; mailbox tables; `/mail/ingest` and connection endpoints. | 2 weeks |
| 2. Gmail on Android | Connect flow, disclosure, link accounts, history picker, background task, mailbox screens, behind the flag, up to 100 test users. Start Google verification in parallel. | 2 weeks (+4–8 weeks verification wait) |
| 3. Outlook | Graph reader, PKCE sign-in, Keychain token; Azure publisher verification. | 1–1.5 weeks |
| 4. Forwarding (on hold) | Cloudflare Worker, `/inbound/email`, `mailauth`, confirmation-code relay, setup screen. | 1.5 weeks |
| 5. Launch | Data safety, policy, consent version; gradual rollout by flag; watch metrics. | 1 week |
| Later | iPhone (on open + `BGAppRefreshTask`); card statements (PDF + reconciliation); receipts for merchant names. | — |

## What to measure

- Share of rows first seen by email; share with email but no SMS.
- Duplicate rows later deleted (target < 1% of email rows); "Did you pay twice?" rate.
- Rows sent to "Which account?" review.
- Connect rate on the disclosure screen; disconnects within 30 days.
- DKIM failures per sender domain (keeps the allow-list correct).

## Risks

- **Google verification delay or a CASA demand** → Outlook still ships (forwarding is on hold); Gmail
  stays at 100 test users until cleared.
- **Bank email redesigns** break templates → SMS fallback rules, fixtures per bank, DKIM-failure
  and parse-failure counters per domain to spot breakage fast.
- **Spoofed emails** → DKIM required for the exact bank domain; unverified forwarded mail never
  counts a credit.
- **Background limits** on Android (Doze, OEM battery savers on Xiaomi, Vivo, Oppo, Realme,
  OnePlus) → also checks on every app open and after each payment; not instant by design. SMS
  stays the instant source.
- **Double counting** across three sources → reference first, single-candidate merges only,
  every pair/order covered by specs, deleted rows block re-creation.
- **User deletes the bank email before Regent checks** → Trash and Spam are searched too; only
  an email deleted and emptied from Trash before the next check is missed (SMS usually has it).
- **Google revoke removes the whole grant** → explained on the disconnect screen.

## Open questions

1. Which domain/subdomain hosts forwarding addresses, and is moving its DNS to Cloudflare OK?
2. Which 10–15 banks go in the first allow-list? (Pick from the most common `bank_name` values.)
3. Should "Disconnect" default to keeping or removing email-only rows?
4. When iPhone follows, does it reuse the same phone-side readers (yes, planned) and ship in the
   same release as Outlook, or later?

## Phase 1: what was built (2026-12-11, not committed)

| Piece | Where |
|---|---|
| Sender list + `GET /mail/senders` | `backend/src/sync/email/email-senders.ts` (domains to check against real emails in Phase 0) |
| Parser, phone | `src/services/emailParser.ts` + `emailParser.test.ts` |
| Parser, server copy | `backend/src/sync/email/email-parser.util.ts` + spec |
| Shared cases | `src/services/__fixtures__/email-cases.json` (9 hand-written emails, 6 banks) |
| Routing to linked accounts | `backend/src/sync/email/email-routing.ts` + spec |
| `email_id` columns, mailbox tables | `backend/src/sync/email/email-schema.ts`, migration `1730000023000-AddEmailReading.ts`, startup check in `SyncService.onModuleInit` |
| De-dup | `classifyEmail`, `isEmailOnly`, the SMS "email came first" branch and the wider notification window in `sms-dedupe.util.ts`; `email-dedupe.spec.ts` |
| Ingest | `SyncService.ingestEmailItems`, `POST /mail/ingest`; `email-ingest.spec.ts` runs email + SMS + notification in every order |
| Mailboxes | `MailboxService` / `MailboxController` (`/mail/connections`); forwarding addresses need `MAIL_INBOUND_DOMAIN` |
| Account erasure | mailbox tables added to `CASCADE_DELETE_TABLES` |

Left for later phases:
- An email row whose account is unclear is saved with no account and moves no balance; the
  "Which account?" prompt on the phone is Phase 2.
- Disconnect keeps the rows; "also remove rows found only by this email" is Phase 2.
- Connect / disconnect are not yet in the security log (`privacy/security-log.ts`).
- When the SMS arrives after its email, the SMS's stated balance is not applied (same as a
  re-read SMS today).

## Phase 2: what was built (2026-12-11, not committed, not run on a phone)

| Piece | Where |
|---|---|
| Sender matching, Gmail search, message decoding, check schedule (pure, tested) | `src/services/mail/mailCore.ts` + `mailCore.test.ts` |
| Gmail access (read-only scope, token from Play services, revoke) | `src/services/mail/gmailReader.ts` |
| Server calls | `src/services/mail/mailApi.ts` |
| Checks: due test, read, parse, send, back-off state, seen ids | `src/services/mail/emailSyncService.ts` (on app open from `navigation/index.tsx`) |
| Background task (WorkManager, 15 min minimum) | `src/services/mail/emailBackgroundTask.ts`, imported in `index.ts`; packages `expo-background-task`, `expo-task-manager` |
| Screen: disclosure → accounts + history → mailboxes | `src/navigation/EmailReadingScreen.tsx`, Settings → Bank emails |
| Flag | `EMAIL_READING_VISIBLE`: debug builds, or `EXPO_PUBLIC_EMAIL_READING=1` |

Before it can be tried:
- A new native build (the background task is a native module). Over-the-air updates to older
  builds are safe: the code finds no module and skips background checks.
- Google Cloud project: enable the Gmail API, add `gmail.readonly` to the OAuth consent screen,
  add test users (up to 100 until Google verifies the scope).

Known limits:
- One Gmail per phone: the Google sign-in library holds one account. Choosing "Use another
  account" at Regent login signs Gmail out; the screen then shows Reconnect.
- The after-payment check uses the payment-notification history on the phone, so it needs
  payment-app detection to be on.
- Background checks use the stored Regent session; not yet tried with the app closed for days.

## Phase 3: what was built (2026-12-12, not committed, not run on a phone)

| Piece | Where |
|---|---|
| Graph search and message decoding (pure, tested) | `outlookSearch`, `decodeGraphMessage` in `src/services/mail/mailCore.ts` |
| Microsoft sign-in (PKCE, no secret), refresh token in Keystore, Graph reads | `src/services/mail/outlookReader.ts` |
| One reader interface and error type for Gmail and Outlook | `src/services/mail/mailReaderTypes.ts`; `gmailReader` implements it |
| Checks read each mailbox with its own reader | `emailSyncService.connect(provider, …)`, `readerFor` |
| Screen: Gmail / Outlook choice, "Continue with Microsoft", Connect mail for more mailboxes | `src/navigation/EmailReadingScreen.tsx` |
| Packages | `expo-auth-session`, `expo-crypto`, `expo-web-browser` (plugin added to app.json) |

Before it can be tried:
- Azure app registration (Microsoft Entra → App registrations):
  - Supported accounts: any organisation directory and personal Microsoft accounts.
  - Platform "Mobile and desktop applications", redirect URI `regentmoney://auth/outlook`.
  - Delegated permissions: `openid`, `offline_access`, `User.Read`, `Mail.Read`.
  - No client secret (public client).
  - Publisher verification before launch, so the consent screen doesn't say "unverified".
- Build with `EXPO_PUBLIC_MS_CLIENT_ID=<application id>`. Without it, Outlook is hidden and only
  Gmail shows.
- The same new native build as Phase 2.

Known limits:
- A refresh token unused for 90 days stops working; the mailbox then shows Reconnect.
- Some work accounts need their IT admin to allow Regent; the user sees Microsoft's own message.
- Disconnect deletes the token on the phone. Microsoft has no revoke call for personal
  accounts; removing Regent fully is at account.microsoft.com → Privacy → Apps and services.
- Gmail stays one per phone; Outlook can have several (10 mailboxes per user in total).

## Phase 5: what was built (2026-12-12, not committed)

Launch steps, Data safety answers, Google verification text, rollout and stopping:
[../runbooks/launch-email-reading.md](../runbooks/launch-email-reading.md).

| Piece | Where |
|---|---|
| Privacy policy 2.10 (English and Hindi): Bank emails section with the Google Limited Use statement, choices, withdrawal, retention, providers list, "what changed" line | `src/constants/legalContent.ts`, `src/constants/legal/hi.ts`; server `CURRENT_PRIVACY_VERSION` in `backend/src/privacy/legal-versions.ts` |
| Gradual rollout from Render: `EMAIL_READING_ROLLOUT_PERCENT`, `EMAIL_READING_PROVIDERS`; admins always in; a provider switched off also refuses its rows | `backend/src/sync/email/email-rollout.ts` (+ spec), `GET /mail/availability`, check in `connect` and `ingestEmailItems` |
| App shows Bank emails only when the server says so; the build flag is now on by default (`EXPO_PUBLIC_EMAIL_READING=0` removes it) | `emailSyncService.isAvailable` / `refreshAvailability`, Settings row, "Coming soon" state on the screen |
| Admin numbers | `GET /admin/email-reading/stats?days=` (`MailboxAdminController`) |
| Rejected sender domains in Render logs | `[email-ingest] rejected N from <domain>:dkim` |
| Security log: `mailbox_connected`, `mailbox_changed`, `mailbox_disconnected` | `backend/src/privacy/security-log.ts` (+ spec) |

Not covered:
- The website's copy of the privacy policy lives in the website project and isn't updated here.
- "Connect rate on the disclosure screen" isn't measured (the app sends no analytics events).

## "Which account?" (2026-12-12, not committed, not run on a phone)

When an email doesn't say which of the mailbox's accounts at that bank it is for, the row is saved
with no account and moves no balance. Then:

- **Prompt:** one review notification per email check (one push, however many rows), action
  `choose_account`, listing up to 50 rows, each with the mailbox's accounts at that bank
  (`sendEmailAccountPrompt` in `sync.service.ts`).
- **Answer:** the review card's "Choose account" opens `ChooseAccountSheet`
  (`src/features/emailAccounts/`). Tapping an account calls `POST /mail/assign-account`, which
  sets the account through `updateLedgerRow` and moves the balance once. A credit held for review
  doesn't move it. The last answer resolves the notification.
- **An SMS arriving first fills it in:** a bank SMS that names the account now also moves the
  balance for that row (it used to assume the email had already moved it). The card then shows
  "Account chosen" by itself.
- Tests: 6 cases in `backend/src/sync/email-ingest.spec.ts`.

Row versions (2026-12-12): every email-related change to an existing row now goes through
`updateLedgerRow`, which raises `row_version` and re-encrypts the row, as the row-version guard
(`backend/scripts/install-row-version-guard.js`) requires. That covers the email attach and merge,
the self-transfer adopt, the SMS-after-email patch and the "Which account?" answer.
`LedgerRowChanges` gained `emailId`, `notifId` and `encCounterparty`. The older SMS and
notification patches in `ingestSmsItems` (SMS identity written onto a known row, SMS completing a
notification row) and `ingestDirectNotification` (notification attaching to an SMS row) moved too,
so no `repo.update` on a ledger row is left in `sync.service.ts`.

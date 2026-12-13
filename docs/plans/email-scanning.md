# Email scanning: bank, card and payment emails as a second automatic source

Status: decided not to build (2026-12-04). Kept for reference. Superseded by [email-reading.md](email-reading.md) (2026-12-11).

## The idea

The user connects their email once. Regent reads only the emails that banks, card issuers
and payment apps send (transaction alerts, card statements, UPI and wallet receipts) and
turns them into the same rows the SMS path makes. SMS stays the main source on Android;
email fills the gaps and is the only automatic source on iPhone.

## What it would add

| Gap today | What email adds |
|---|---|
| iPhone users get nothing automatic: iOS apps can't read SMS (the re-check, catch-up and Saved answers are Android-only). | Email alerts work on any phone. This is the biggest reason to build it. |
| Banks that send no SMS for some payments (small UPI amounts, some card spends, international, auto-debits), or whose SMS the user turned off. | Many of these are emailed even when no SMS is sent. |
| A missed SMS (phone off, inbox cleared, DND, a new phone) is lost for good. | The email is still in the mailbox months later, so a catch-up can find it. |
| Card spends known only from SMS, which can't be reconciled. | The monthly card statement is a complete list: it can confirm every row and point out missing ones. |
| Merchant names in SMS are cut short ("UPI/9876/SWIGGY LI"). | Receipts (Swiggy, Amazon, Uber, IRCTC) give the real merchant and sometimes the items, which helps categories. |
| A new phone starts with no history. | The mailbox already holds months of history. |

## Pros

- **iPhone gets automatic tracking.** Without email (or Account Aggregator, below), iOS users must add everything by hand or by screenshot.
- **Better coverage and fewer gaps** on Android too: two independent sources for the same payment.
- **Reconciliation.** A statement says "these 42 payments happened". Regent can show "3 are missing, 1 may be a duplicate" instead of guessing.
- **Richer data:** full merchant names, card last 4, reference numbers and due dates (useful for the card-bill reminders and repayments already in the app).
- **Most of the pipeline already exists:**
  - The parser's `kind` / `confidence` / `templateKey`.
  - Needs review, Saved answers and automatic fixes.
  - The duplicate check (`sms-dedupe.util.ts` already matches a payment-app notification with its bank SMS: `NOTIF_SMS_WINDOW_MS`).
  - Statement reading (`globalScan`, `/sync/upload-global`) and field encryption.
  - Email rows are another source for the same machinery.
- **Google sign-in is already in the app** (`authService`, Google web client id). Asking for Gmail access can reuse the same Google account and consent screen.

## Cons and risks

- **Google's review for Gmail access is the biggest hurdle.**
  - Reading mail needs a *restricted* scope (`gmail.readonly`).
  - That means Google OAuth verification, a privacy policy and a demo video.
  - If email data is stored on or passes through Regent's servers, there is also a yearly third-party security assessment (CASA), which is paid and takes weeks.
  - Until the app is verified, only up to 100 test users can connect.
  - Google has generally not required the assessment from apps whose restricted data never leaves the device. Confirm this when applying; the plan below is built around it.
- **Google's Limited Use rules** apply to anything read from Gmail:
  - The data can't be used for ads.
  - People can't read it, except with the user's consent or for security.
  - It can't be sent to third parties except to provide the feature.
  - Sending email text to the AI parser or an LLM provider is risky under these rules. The plan keeps email text out of AI.
- **Trust.** "Let this app read my email" is a much bigger ask than SMS. Expect fewer people to say yes, and some to see it as creepy. The screen has to say exactly what is read and what is never read.
- **Spoofing.** Anyone can send an email that looks like it came from a bank. Without checks, a fake "₹50,000 credited" email becomes a real row. Every email must pass sender authentication (DKIM/SPF/DMARC) for an allowed bank domain.
- **Double counting.** The same payment can arrive as an SMS, an alert email, a payment-app notification and a statement line, at different times (seconds for SMS, minutes to hours for email, weeks for statements). Matching gets harder, and mistakes show up straight away in the balance.
- **Parsing work.** Emails are HTML, differ from the SMS wording, and change when banks redesign them. This means a second set of templates to maintain per bank.
- **Password-protected statements.** Indian card statements are usually PDFs locked with a password made from the user's details (for example name and date of birth). Asking for that is awkward and must never be stored carelessly.
- **iOS background limits.**
  - An app can't keep checking mail in the background on iPhone.
  - On-device reading happens when the app opens, plus occasional background refreshes.
  - That is fine for tracking but not instant.
  - Instant alerts need Gmail push to a server, and that brings back the security assessment.
- **Outlook, Yahoo and others** need their own connectors. Gmail is the large majority in India, so start there.
- **Legal (India DPDP Act 2023):**
  - Clear consent and a stated purpose.
  - A way to disconnect and delete.
  - Keep only what the feature needs.
  - The Play Store Data safety form and the App Store privacy labels must be updated.

## Ways to do it

| Option | How | For | Against |
|---|---|---|---|
| **A. Gmail, read on the phone** (recommended first) | The app gets a read-only Gmail token and searches only known bank senders. It parses the emails on the phone and sends only the parsed rows to the server, like the SMS catch-up does. | Email text never reaches Regent's servers, which is the simplest privacy story and likely no yearly assessment. Works on iPhone and Android. Reuses the catch-up endpoint. | Google verification still needed. Not instant on iPhone. Needs a TypeScript email parser on the phone. |
| B. Gmail, read on the server | Server-side token, Gmail push notifications, parsed on the server. | Instant, works when the app is closed, one parser on the server. | Yearly security assessment. Regent then holds email access tokens, which is a high-value target. |
| C. Forwarding address | The user sets a Gmail filter that forwards bank emails to `u-<id>@in.<domain>`, and the server receives them. | No Google review. Works with any provider. The user decides what to forward. | Setting up the filter is hard (Gmail filters can only be made on the web, not in the phone app), and forwarding needs a confirmation code. Most users will drop off. |
| D. Account Aggregator (RBI framework) | Consent-based bank data through a licensed aggregator. | Official, complete and accurate bank data; no parsing. | Regent would need a regulated partner or licence; a cost per fetch; no card or merchant detail from every bank. A separate, larger project. |
| E. IMAP with an app password | — | — | Means storing the user's mail password. Rejected. |

**Recommendation:**

- Build **A** for Gmail first.
- Keep **C** as an option for power users and other providers later.
- Look at **D** as the long-term answer for bank data.
- Don't build B unless instant email alerts turn out to matter.

## How it works (option A)

```
Phone (Android / iOS)                                  Server
─────────────────────                                  ──────
Connect Gmail (gmail.readonly, Google sign-in)
  │
  ├─ Search: from:(alerts@hdfcbank.net OR ...) newer_than:120d
  │          (allowlist of bank / card / payment senders only)
  ├─ For each message: check sender auth
  │     Authentication-Results dkim=pass, d= on the allowlist
  ├─ HTML → text → emailParser (shares smsParser rules)
  │     → { amount, type, kind, confidence, templateKey,
  │         last4, referenceId, merchant, timestamp, source:'email' }
  ├─ Raw email is dropped from memory; only parsed fields leave
  └─ POST /sync/email-catchup ───────────────────────▶ same ledger path as
                                                        /sync/sms-catchup:
                                                        dedupe across sources,
                                                        Needs review, Saved answers,
                                                        balance rules
```

- **Reading:** only from senders on the allowlist, which comes from the server so it can be updated without an app release. Regent never lists or opens any other email. The search query itself is the filter.
- **Sender check:** an email counts only if DKIM passes for a domain on the allowlist, read from the `Authentication-Results` header Gmail adds. Anything else is ignored and logged, without its content.
- **Parsing:** `src/services/emailParser.ts` turns HTML into plain text, then reuses `smsParser` (amount, direction, `kind`, confidence, merchant). Per-bank email templates are added where the wording differs. It produces `templateKey` the same way, prefixed with the sender domain, so Needs review, Saved answers and automatic fixes work unchanged.
- **Merging with SMS:** a new `source` column (`sms` / `email` / `notif` / `statement`), plus the cross-source match described below.
- **When it runs:**
  - Android: on app open and from a WorkManager job, next to the existing SMS worker.
  - iOS: on app open plus a `BGAppRefreshTask`.
  - Both use Gmail's `historyId` so each run fetches only new mail.
- **Storage:**
  - The refresh token is kept only on the phone, in secure storage (Keychain or Keystore).
  - The server stores the parsed rows, encrypted like SMS rows.
  - It also stores `email_connected_at` and the last `historyId`, but no email text and no token.
- **Disconnecting:** revoke the token, and offer to delete every row whose source is `email`.

## Matching the same payment across sources

| Pair | Signals | Window |
|---|---|---|
| SMS ↔ alert email | Same reference/RRN when both have it, which settles it. Otherwise same amount + same account/card last 4 + same direction. | 6 h (email can lag) |
| Notification ↔ email | As above | 6 h |
| Statement line ↔ existing row | Amount + date (statement dates are posting dates, ±3 days) + card last 4 | ±3 days |

- An exact reference match merges silently. The row keeps the better merchant name and records both sources.
- An amount and last-4 match inside the window merges silently if exactly one row matches. If two or more match, it goes through the existing "Did you pay twice?" review.
- Email first, SMS later: the SMS finds the email row and merges, with no second row.
- A statement never adds rows on its own. Missing lines go to Needs review ("On your HDFC card statement but not in Regent"), and statement balances can correct the card balance.

## Phases

**Phase 0: prove it's worth it (1 week, no app release)**
- Collect consented sample emails from the 10–15 most common banks and cards among users (HDFC, ICICI, SBI, Axis, Kotak, IDFC, slice, OneCard, Amazon Pay ICICI, Paytm, PhonePe, GPay receipts if any).
- Check what fraction of last month's payments for a few volunteer users have an email, and what fraction have an email but no SMS. If email rarely adds anything on Android, iPhone is the whole case.
- Check whether Google verification without the assessment is open to an on-device design.

**Phase 1: parser and sender allowlist (1–2 weeks)**
- Add `emailParser.ts` with fixtures under `src/services/__fixtures__/email-cases.json`. It never stores real email text; fixtures are made up from the real ones.
- Add a server-managed sender allowlist, `GET /sync/email-senders`, with domains, DKIM domains, and kinds (alert / statement / receipt).
- Add a DKIM / Authentication-Results check, with tests for spoofed senders.
- Add `source` to transactions and income, by migration plus a startup ALTER, the same pattern as `template_key`.

**Phase 2: Gmail on the phone, behind a flag (2 weeks)**
- Add a "Connect Gmail" screen in Settings → Transactions. It lists exactly what is read ("Only emails from your bank, card and payment apps") and what never is.
- Use incremental Google sign-in with the `gmail.readonly` scope, with the token in secure storage.
- First run: catch up 120 days. After that, fetch by `historyId`.
- Add `/sync/email-catchup`, a thin wrapper over the SMS catch-up path with `source:'email'`.
- Add cross-source matching for SMS ↔ email (the table above), with tests for every pair and order.
- Release to up to 100 test users (the limit before verification) and watch duplicate and review rates.

**Phase 3: Google verification (in parallel, 4–8 weeks of waiting)**
- Prepare the privacy policy, the Limited Use statement, a demo video and a written justification for the scope.
- Update the Play Store Data safety form and the App Store privacy labels.

**Phase 4: card statements (2 weeks)**
- Detect statement emails and download the PDF attachment on the phone.
- Ask for the PDF password once, with the bank's own hint. Keep it on the phone only. If the user prefers not to, they can upload the file instead.
- Read the lines using the existing statement-reading code. The PDF goes to the server only if the user agrees; otherwise this phase waits for on-device reading.
- Show the reconciliation in the review sheet: missing lines, a statement balance and a due date. The due date feeds repayments.

**Phase 5: receipts and enrichment (later)**
- Use merchant receipts (food, shopping, travel) to fix merchant names and categories on rows that already exist. Receipts never create rows on their own.

**Phase 6: other providers (later)**
- Outlook via Microsoft Graph `Mail.Read`, which needs publisher verification and has a lighter review.
- Option C (a forwarding address) for everything else.

## What to measure

- Share of payments first seen through email (Android vs iOS).
- Rows created twice and later removed (target: under 1% of email rows).
- Email rows sent to Needs review, and how users answer.
- Connect rate on the consent screen, and disconnect rate in the first 30 days.
- Emails rejected by the sender check, counted per domain, to keep the allowlist up to date.

## Decisions needed

1. Gmail on the phone (A) first, or the forwarding address (C) to avoid Google review at the start?
2. Is iPhone the main reason? If yes, Phase 0 should measure iPhone users' manual entry today.
3. Card statements: may PDFs ever go to the server for reading, or must they stay on the phone?
4. Look at Account Aggregator now, or only after email?

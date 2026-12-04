# Launching payment-app notification detection on Google Play

This covers the Play Console work and the launch checklist for payment-app notification detection.
The engineering is described in [notification-capture.md](notification-capture.md).

> Policy note: this reflects Google Play policy as understood in mid-2026. Before you submit, re-read
> the current [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311)
> and [Permissions policy](https://support.google.com/googleplay/android-developer/answer/9888170).

## 1. Launch checklist (in order)

| # | Step | Where |
|---|---|---|
| 1 | Deploy the backend. Migration `1730000016000-AddNotificationIdentity` adds `notif_id`, and `/sync/direct-notification` goes live. | backend |
| 2 | Publish privacy policy **v2.7** on the website so it matches the app (`src/constants/legalContent.ts`). | raodevstudios.in/privacy |
| 3 | Run Phase 0 captures on 3+ phones (including Xiaomi or Vivo) and fix parser rules from the per-app counts. | runbook |
| 4 | Set `PAYMENT_NOTIF_FEATURE_VISIBLE` to `true` in `src/services/paymentNotificationService.ts`. It's `__DEV__` today. | app |
| 5 | Update the **Data safety** form (section 2). | Play Console › App content |
| 6 | Add reviewer notes (section 4) and record the disclosure video (section 3). | Play Console |
| 7 | Release to internal testing, then closed testing, then staged production (section 6). | Play Console |

No manifest change is needed. The listener ships disabled (`res/values/bools.xml`) and is switched on
only when the user accepts the in-app disclosure (`NotificationAccessModule.enable`). Until then,
Regent doesn't appear in Android's Notification access list at all.

## 2. Data safety form

Play treats data as **collected** only when it leaves the device. Notification text is read and
dropped on the phone, so it isn't collected. What is sent:

| Data type (Play's names) | Collected | Shared | Optional | Purpose | Notes |
|---|---|---|---|---|---|
| Financial info › **Purchase history** | Yes | No | Yes | App functionality | Amount, paid or received, counterparty, app, time, UPI reference. Already declared for SMS: confirm "optional" is ticked. |
| Financial info › Other financial info | Yes (likely already declared) | No | Yes | App functionality | Account last digits, when a bank app shows them. |
| Messages › Other in-app messages | **No** | No | – | – | Notification text never leaves the phone. Don't declare it. |

Also confirm these are already declared:
- **Encrypted in transit:** yes.
- **Users can request deletion:** yes (Delete account, Privacy).

**Permissions declaration form:** not required. `BIND_NOTIFICATION_LISTENER_SERVICE` isn't on Play's
restricted-permissions list (unlike SMS or Call Log). The app doesn't use `QUERY_ALL_PACKAGES`: the
manifest lists the 19 supported apps by package name in `<queries>`.

## 3. Prominent disclosure (already in the app)

Play requires an in-app disclosure, shown **before** the system screen, that says what data is used and
how, and that the user must accept. `PaymentNotificationScreen` (intro state) does this:

- what's read: notifications from listed payment and bank apps, including in the background and locked
- what's never read: WhatsApp, chats, email, OTPs
- what leaves the phone: amount, counterparty, app, time, UPI reference (never the text)
- how to stop: per-app switches, turn off, Android settings
- an affirmative button ("Agree and continue") and a "Not now" option
- a link to the privacy policy

**Record a 30–60 second video** for review: Settings › Payment apps › disclosure › Agree and continue ›
Android Notification access › back in the app showing "Detecting payments". Reviewers often ask for
one when an app reads notifications.

## 4. Reviewer notes (Play Console › App content › App access)

> Regent Money is a personal finance tracker. With the user's explicit opt-in (Settings › Payment
> apps, which shows an in-app disclosure first), Regent uses a NotificationListenerService to detect
> payments from UPI and banking apps (for example Google Pay, PhonePe, Paytm and bank apps), so they
> are recorded automatically. Only notifications from an allow-list of payment apps are processed,
> on the device. Only the amount, direction, counterparty, app name, time and UPI reference are sent
> to the user's account; notification text never leaves the device. Chat apps such as WhatsApp are
> never read. The feature is off by default, can be turned off or limited per app at any time, and
> the listener component is disabled until the user opts in.

## 5. Store listing and release notes

**Full description (add a bullet):**
> Catch payments the moment you make them. Optionally detect payments from Google Pay, PhonePe,
> Paytm and your bank's app, even when your phone is locked, matched with your bank SMS so nothing is
> counted twice.

**Release notes:**
> New: Payment apps. Turn it on in Settings to add UPI payments from Google Pay, PhonePe, Paytm and
> more as soon as you pay. It's off unless you turn it on, and you choose which apps.

Don't use other companies' logos or anything that suggests a partnership. App names in text are fine.

## 6. Rollout and what to watch

| Stage | Who | Exit criteria |
|---|---|---|
| Internal testing | Team phones, 5+ brands | Payments detected on locked phones; no double rows against SMS |
| Closed testing | 20–50 users | Parse rate ≥ 90% for top apps (Payment apps screen counts); no duplicate complaints |
| Production | 10% → 50% → 100% | Crash-free rate unchanged; opt-in rate tracked |

Watch for:
- **Duplicates:** rows with `notif_id` set and no SMS identity that sit next to an SMS row of the same
  amount within 10 minutes (shouldn't happen; check the dedupe rules if it does).
- **Unreadable notifications:** a high `no_direction` or `no_amount` count for an app means its
  format changed. Fix the parser rule.
- **OEM kills:** users on Xiaomi, Vivo or Oppo reporting missed payments. Point them to the
  Autostart card.

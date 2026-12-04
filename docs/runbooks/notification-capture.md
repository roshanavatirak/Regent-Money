# Phase 0: capturing payment-app notifications

Goal: collect real notification samples from UPI and bank apps so the production
`NotificationParser` is written against real text, not guesses.

The capture listener (`android/app/src/debug/java/com/regentmoney/capture/NotificationCaptureService.kt`)
exists **only in debug builds**. Release and debugOptimized builds don't contain it, and it sends
nothing over the network.

## 1. Install a debug build

```powershell
npx expo run:android
```

## 2. Grant notification access

Use adb (fastest):

```powershell
adb shell cmd notification allow_listener com.regentmoney/com.regentmoney.capture.NotificationCaptureService
```

Or on the phone: Settings → Notifications → Device & app notifications (the wording varies by
brand) → turn on **Regent notification capture (debug)**.

Check it's running:

```powershell
adb logcat -s NotifCapture
```

You should see `Capture listener connected`.

**Xiaomi, Vivo, Oppo, Realme, OnePlus:** also turn on Autostart for Regent Money and set its battery
mode to "No restrictions", or the listener gets killed. Write down which phones needed this. It's
a Phase 1 finding.

## 3. Generate samples

For each app on the phone, try to produce:

| Event | Example |
|---|---|
| UPI payment sent | pay a friend ₹1 |
| UPI payment received | have someone send ₹1 |
| Merchant QR payment | scan a shop QR |
| Failed / pending payment | wrong PIN, or a payment left pending |
| Refund / cashback | if one happens |
| Bank debit / credit alert | from the bank's own app |
| Promo / offer / bill reminder | so the parser learns what to **reject** |

Also note which apps posted **nothing** for a payment you sent. That matters as much as the text.

## 4. Pull the captures

```powershell
adb pull /sdcard/Android/data/com.regentmoney/files/notif-capture notif-samples/raw/my-phone
```

If the pull is denied (some Android 11+ builds), go through the app's own storage instead:

```powershell
adb shell "run-as com.regentmoney ls files/notif-capture"
```

Files:
- `capture-YYYY-MM-DD.jsonl`: one JSON line per notification from the target apps (title, text,
  bigText, textLines, channel, category, timestamps, device).
- `discovery.json`: **package names and counts only** for every app that posted a notification.
  Use it to confirm the real package IDs of payment apps the allow-list missed.

To capture an app not in the built-in list, push a file with one package per line:

```powershell
adb push extra_packages.txt /sdcard/Android/data/com.regentmoney/files/notif-capture/extra_packages.txt
```

WhatsApp is always ignored, even if you list it.

## 5. Summarise and label

```powershell
node scripts/notif-capture-summary.js notif-samples/raw
```

This writes `notif-samples/samples.json`, with one entry for each unique notification and an empty
`label` to fill in (`kind`, `amount`, `counterparty`, `referenceId`, `accountSuffix`). It also
prints a table of notification counts per app.

## 6. Privacy

- `notif-samples/` is gitignored. Captures contain real names, VPAs and amounts.
- Before a sample becomes a test fixture in `src/services/__fixtures__/`, replace names, VPAs,
  phone numbers, account digits and reference numbers with fake values.
- When you're done, revoke access and delete the captures:

```powershell
adb shell cmd notification disallow_listener com.regentmoney/com.regentmoney.capture.NotificationCaptureService
```

```powershell
adb shell rm -r /sdcard/Android/data/com.regentmoney/files/notif-capture
```

## Exit criteria for Phase 0

- At least 5 real samples of each event type for GPay, PhonePe, Paytm and at least two bank apps.
- Confirmed package IDs (from `discovery.json`) for every app in the v1 scope.
- A list of apps that don't notify for outgoing payments.
- A list of phones that needed Autostart or battery changes to keep the listener alive.

---

# Phase 1: shadow-mode listener

`android/app/src/main/java/com/regentmoney/notif/`:

| File | Role |
|---|---|
| `NotificationSources.kt` | Allow-list of payment and bank packages. WhatsApp and Telegram are never read. Accepts server-pushed extras (`notif_extra_packages`) and per-user switch-offs (`notif_disabled_packages`). |
| `NotificationParser.kt` | Parses on the phone. UPI apps use their own direction rules ("X paid you" = credit) and bank apps go through `SmsParser`. Rejects OTPs, money requests, pending or failed payments, reminders and promos. |
| `PaymentNotificationListener.kt` | `NotificationListenerService`. Checks the allow-list first, skips ongoing and summary notifications, and ignores re-posts of the same notification within 2 minutes. |
| `NotificationShadowStore.kt` | Keeps parsed fields (last 200) and per-app outcome counts on the phone. Never stores notification text. Nothing is synced yet. |

The service is **enabled in debug builds only** (`src/debug/res/values/bools.xml`). Release has it
disabled (`src/main/res/values/bools.xml`) until the disclosure screen ships.

A 12-digit UPI RRN produces the id `ref_<rrn>`, the same id the SMS path uses, so the server can
match an SMS and a notification for the same payment once live sync exists (Phase 3).

## Try it on a phone

```powershell
adb shell cmd notification allow_listener com.regentmoney/com.regentmoney.notif.PaymentNotificationListener
```

Make a payment, then check what it did:

```powershell
adb logcat -s PaymentNotifListener
```

```powershell
adb shell "run-as com.regentmoney cat shared_prefs/regent_notif_shadow.xml"
```

`stats` shows, for each app, how many notifications were `parsed`, `duplicate`, `promo`,
`request`, `not_completed`, `reminder`, `otp`, `no_direction` or `no_amount`. A high
`no_direction` or `no_amount` count for an app means its format needs a rule. Pull the Phase 0
capture for that app and add a test case to `NotificationParserTest.kt`.

Tests:

```powershell
cd android; ./gradlew :app:testDebugUnitTest --tests "com.regentmoney.notif.*"
```

---

# Phase 3: live sync and dedupe with SMS

When live sync is on (`notif_live_sync`, set by the app on opt-in), each new payment is also sent by
`NotificationSyncWorker` to `POST /sync/direct-notification`. It uses the same ingest token, retry and
user checks as the SMS worker, and sends parsed fields only, never the notification text.

**Deploy the backend first.** An older server answers 404, and payments then stay on the phone only.
The new `notif_id` column is added by migration `1730000016000-AddNotificationIdentity` and also at
startup.

## One payment, one row

`notif_id` (`notif_<hash>` of app + text + minute) marks the rows a notification has been matched to.
Rules are in `backend/src/sync/sms-dedupe.util.ts`:

| First | Then | Result |
|---|---|---|
| Notification | Its SMS (same UPI ref, or same amount within ±10 min) | SMS **merges** into the row: SMS id, bank and sent time are written. The SMS moves the balance. No second Regent alert. |
| SMS | Its notification | Notification **attaches** (`notif_id` set). Nothing added. |
| Notification | Same notification again (retry) | No-op. |
| Notification (GPay) | Bank app notification with the same UPI ref | No-op. |
| Notification | No SMS ever (user has no bank SMS) | Stays a notification row with no bank. **Balance not moved.** |

Names are never compared across sources ("Sharma Tea Stall" vs "SHARMATEA"). Amount, time, account and
reference decide. A deleted transaction is never brought back by its notification or SMS.

## Known limits

- Two apps announcing the same payment **without** a UPI reference become two rows.
- Notification-only payments don't change the account balance, because the SMS carries the real
  balance. For users without bank SMS, the balance must be corrected by hand.

## Tests

```powershell
cd backend; npx jest src/sync/notif-dedupe.spec.ts src/sync/notif-ingest.spec.ts
```

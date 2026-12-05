# Personal data breach

What to do when personal data may have been exposed, changed, lost or made unavailable.
Required by the DPDP Act 2023 s.8(6) and DPDP Rules 2025, Rule 7.

**Any** unauthorised access, sharing, change, loss or unavailability of personal data counts:
a leaked database backup, a stolen admin login, a bug that showed one user's data to another,
a provider telling us they were breached.

## Clock

| When | What |
| --- | --- |
| Hour 0 | Someone notices. Write down the time. That is when we "became aware". |
| As soon as possible | Contain it. Tell affected users (step 3). Send the Board a first notice. |
| Within 72 hours | Send the Board the detailed report (step 4). |

## 1. Contain (first hour)

- Rotate whatever leaked: `JWT_SECRET`, database password, provider API keys, admin passwords.
- Sign everyone out if sessions may be stolen: Admin → users → revoke, or rotate `JWT_SECRET`.
- Turn off the route, job or integration that caused it.
- Keep evidence. Do not delete logs. `core.security_events` keeps sign-ins, consent changes and
  admin actions for a year (hashed email and IP; look up a person with the same HMAC).

## 2. Work out scope

- Which people: every user, or a list of user ids.
- Which data: account details, transactions, balances, chat, nominee, profile photo…
- When it started and ended.
- What it could mean for people (fraud, phishing, embarrassment).

## 3. Tell affected users (without delay)

From the admin API (an admin's token):

```
POST /admin/privacy/breaches
{
  "title": "Security incident affecting your account",
  "whatHappened": "…plain description…",
  "occurredAt": "2 Dec 2026, 14:00 to 16:30 IST",
  "dataAffected": "Your name, email and the last 4 digits of linked bank accounts.",
  "consequences": "Someone could send you emails pretending to be Regent.",
  "measuresTaken": "We closed the gap, changed our keys and signed everyone out.",
  "userActions": "Sign in again. Ignore emails asking for your bank details. Change your password if you reuse it elsewhere.",
  "allUsers": false,
  "userIds": ["…"]
}
```

Each person gets an email and an in-app notification with the Rule 7(1) contents: what happened,
when, the data, the likely consequences, what we did, what they can do, and who to contact.
Sending runs in the background; follow `GET /admin/privacy/breaches` for `usersNotified` /
`usersFailed`.

Write in plain words. Don't minimise. Don't guess: say what's known and that we'll update.

## 4. Tell the Data Protection Board

- First notice without delay: a short description, nature, extent, timing, location, likely impact.
- Within 72 hours: the detailed report: facts, events, circumstances, reasons; what we did to
  reduce risk; findings about who caused it; measures to stop it recurring; the report on
  telling users.
- Use the Board's online portal once it is live. Until then, use the contact the Board publishes.
- Then record it: `POST /admin/privacy/breaches/:id/board-reported` with `{ "reference": "…" }`.
  `boardReportDueAt` in the list shows the 72-hour deadline.

## 5. After

- Write up what happened and what changed, in `docs/plans/`.
- If a provider caused it, ask for their incident report and check the contract.
- If the Privacy policy needs to change, raise its version so everyone is asked again.

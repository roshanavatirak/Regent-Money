# Privacy compliance (DPDP Act 2023 and Rules 2025)

How Regent meets each duty, where it lives in the code, and the jobs only a person can do.

## In the product

| Duty | How | Where |
| --- | --- | --- |
| Notice before consent (s.5, Rule 3) | Sign-up step 4 plus the full Terms and Privacy policy | `src/navigation/authScreens.tsx`, `src/constants/legalContent.ts` |
| Proof of consent (s.6(10)) | Every accept and withdrawal is a row with the versions shown, 18+ flag, app version | `core.consent_events`, `backend/src/privacy/consent.service.ts` |
| Fresh consent for material changes | Raise `TERMS_VERSION` / `PRIVACY_VERSION` in **both** files; everyone on an older version sees "We've updated our terms" | `src/constants/legalContent.ts`, `backend/src/privacy/legal-versions.ts` |
| Withdrawal as easy as consent (s.6(4)) | SMS / notification switches in Privacy; delete account; "Withdraw consent" in Your data rights | `PrivacyCenterScreen`, `DataRightsScreen` |
| No children (s.9) | Date of birth at sign-up (email and Google) from a calendar that stops at today minus 18 years; the server refuses under 18. The Terms screen asks for it only if we have neither a date of birth nor an earlier 18+ confirmation. Google accounts are created only after mobile, date of birth and consent | `DobField.tsx`, `authScreens.tsx`, `TermsAndConditionsModal.tsx`, `auth.service.ts` |
| Summary of data (s.11) | Your data rights → What we hold, with processors and retention | `GET /privacy/summary` |
| Correction and erasure (s.12) | Request form; Edit profile; Delete account (erased after 7 days) | `POST /privacy/requests` |
| Grievances (s.13) | Complaint form, answered within 24–48 hours; Board route shown after | `DataRightsScreen`, `/admin/privacy/requests` |
| Nominee (s.14) | Encrypted name and contact | `PUT /privacy/nominee`, `core.data_nominees` |
| Security safeguards, logs (s.8(5), Rule 6) | Field encryption; one-year security log with hashed email and IP | `core.security_events`, `security-log.service.ts` |
| Breach notice (s.8(6), Rule 7) | Admin tool emails and notifies every affected person; 72-hour Board deadline tracked | `docs/runbooks/data-breach.md` |
| Erasure when purpose ends (s.8(7)) | Account purge removes all user tables, consent records, requests and nominee | `CASCADE_DELETE_TABLES` in `admin.service.ts` |

## Answering requests

`GET /admin/privacy/requests?status=open` lists them by due date (`overdue: true` past 30 days).
Answer with `PATCH /admin/privacy/requests/:id` `{ "status": "done", "response": "…" }`. The
person sees the reply in the app and gets a notification. Every request is also emailed to the
privacy inbox when it's made.

## Jobs only a person can do

- [ ] **Data processing agreements** with every provider in `PROCESSORS`
      (`backend/src/privacy/privacy-rules.ts`): Render, Google (Gemini, Sign-In, Play, FCM), Groq,
      Mistral, Sarvam AI, Cloudinary, Brevo, Expo, Cloudflare. Each must: process only on our
      instructions, keep data secure, not train models on it, delete it when asked, and tell us
      of breaches quickly. Use paid / API tiers whose terms exclude training.
- [ ] Set `SECURITY_LOG_SECRET` on the server (a long random string, never changed). Until set,
      the log uses `JWT_SECRET`, and rotating that would break look-ups of older log rows.
- [ ] Keep the privacy and grievance inboxes monitored; reply within 24–48 hours.
- [ ] Keep the provider list in the Privacy policy, `PROCESSORS` and this page the same.
- [ ] Languages: the notice must be available in English or any 8th Schedule language the person
      chooses (s.5(3)). English and Hindi now (picker on the Terms, Privacy and sign-up consent
      screens; the language is saved with each consent). Add the rest before the Rules' notice
      duties take effect: add the code to `src/constants/legalLanguages.ts`, the text in
      `src/constants/legal/<code>.ts` and `legal/ui.ts`, and the case in `legalContent.ts`.
- [ ] Have a native speaker review the Hindi (`src/constants/legal/hi.ts`, `legal/ui.ts`).
- [ ] Have a lawyer review `legalContent.ts` before each version bump.

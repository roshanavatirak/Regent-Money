# PF account: track the user's EPF (UAN) as an account

Status: Phase 1 built (2026-12-12), not committed or released; see "Phase 1 as built" below. Research is current to December 2026; items marked
**verify** came from secondary sources and need a check against EPFO or a real message before
code depends on them.

## What the user gets

A salaried user adds their **PF account** once. Every month Regent shows the employee and
employer contributions arriving, the running EPF balance, the pension (EPS) part kept apart, and
the interest the year has earned so far. The balance counts in net worth (not in money they can
spend) and can be a place a Retirement goal is kept. When EPFO's own SMS arrives, Regent uses it
to confirm the month and correct the balance; between messages, Regent fills each month from the
user's salary and corrects itself when the real figure arrives.

## Decisions proposed (owner to confirm)

| Question | Proposal |
|---|---|
| What a PF account is | A **`bank_profiles` row with `accountType: 'PF'`**, like the cash wallet (`accountType: 'Cash'`), so net worth, account lists, goal places and sync already see it. Its monthly entries live in a **new table**, not in `transactions` / `income_records`, so Money in, budgets, money cycle and spending never count them. |
| One per user | **One PF account per UAN**; one UAN per user in v1. Member IDs (one per employer) sit under it. |
| Where the UAN lives | **Full UAN only on the phone** (Keystore via `react-native-keychain`, like `statementVaultService`). Server keeps **last 4** for display and a **blind index** (HMAC with the user's `kIdx`) to stop a second PF account for the same UAN. |
| Automatic source, v1 | **EPFO SMS read on the phone** through the existing SMS reader, parsed on the phone; only numbers go to the server. **Projection from salary** fills months with no SMS. |
| Passbook PDF | **Phase 3.** User downloads it themselves (EPFO portal, UMANG or DigiLocker) and picks it in Regent; parsed in memory and discarded. |
| Portal login / scraping | **Rejected.** Regent never asks for the UAN password or EPFO OTP (see Legal). |
| Net worth | **EPF balance counts; EPS does not** (pension right, not a withdrawable balance). EPS total is shown on the account screen only. |
| Spendable | **Never.** `spendableBalance` and the money cycle skip `PF` like they skip credit cards. |

## Research findings (with sources)

### How EPFO tells members about credits

- EPFO's FAQ says members receive an SMS on their registered mobile **when the monthly
  contribution is credited** to their PF account ([EPFO FAQ](https://www.epfindia.gov.in/site_en/FAQ.php)).
  Reports also say these credit SMS are **erratic** and EPFO has promised SMS/email when an
  employer *fails* to deposit ([Bridge Chronicle](https://www.thebridgechronicle.com/pune/now-epfo-send-sms-if-employer-fails-pf-deposit-17385),
  [Deccan Herald](https://www.deccanherald.com/india/epfo-inform-members-about-contributions-not-deposited-firms-666604.html)).
- **Sender:** replies come from the header **`EPFOHO`** with the usual operator prefixes
  (`VM-`, `JD-`, `AD-` …) ([PIB](https://www.pib.gov.in/newsite/PrintRelease.aspx?relid=177332&reg=48&lang=2),
  [Zee Biz](https://www.zeebiz.com/personal-finance/news-epf-passbook-how-to-check-your-provident-fund-balance-by-sms-epfindia-gov-in-230641)).
  Whether the monthly credit alert uses the same header is **verify** (collect real messages).
- **Wording: not confirmed by any public source.** From memory of real messages, the credit
  alert reads roughly *"Dear XXXXXXXX1234, your passbook balance against <member id> is
  Rs. 1,23,456/-. Contribution of Rs. 3,600/- for due month 102026 has been received."* Treat as
  **verify**. Passbooks label entries by **due month in `MMYYYY`** form
  ([Policybazaar](https://www.policybazaar.com/life-insurance/pension-plans/articles/epf/passbook/)),
  which supports the "due month 102026" shape.
- **Real passbook seen (2026-12-12, owner's own, FY 2026-27):** one page per member ID and FY;
  header has establishment ID/name, member ID/name, DOB, full UAN (so the PDF is sensitive).
  Rows: Wage Month (`Nov-2026`), posting date, type `CR`, "Cont. for the Due-Month **202611**"
  (passbook uses **`YYYYMM`**), EPF wages, EPS wages, then Employee / Employer / Pension
  amounts. Footer: yearly totals for contributions, transfer-ins, withdrawals, interest, and
  closing balance per column. December 2026 EPS was 8.33% of ₹21,403 with no ₹1,250 cap, which
  supports the ₹25,000 ceiling from Sep 2026.
- **Interest credit:** EPFO has not reliably SMS'd or emailed interest credits; members see it in
  the passbook ([Business Standard](https://www.business-standard.com/amp/finance/personal-finance/epfo-credits-8-25-interest-for-fy25-check-if-yours-is-credited-yet-125063000299_1.html)).
- **Email:** no regular contribution email found. **UMANG:** no documented push on credit.

### Official ways to see balance and passbook

| Route | What it returns | Use for Regent |
|---|---|---|
| SMS `EPFOHO UAN` (or `EPFOHO UAN HIN` etc.) to **7738299899** from the registered mobile | Last contribution, PF balance, KYC status, from `EPFOHO` ([EPFO short code PDF](https://www.epfindia.gov.in/site_docs/PDFs/MiscPDFs/Short_Code_SMS_Service.pdf), [PIB](https://www.pib.gov.in/newsite/PrintRelease.aspx?relid=177332&reg=48&lang=2)) | A **"Check now"** button can open the SMS composer pre-filled; the user sends it; the reply is read like any EPFO SMS. Regent never sends SMS itself. Some users report "last contribution 0" ([LocalCircles](https://www.localcircles.com/a/public/post/know-pf-balance-through-missed-call-and-sms-alert/8294015cw)). |
| Missed call | Same SMS reply. **Number conflicts:** PIB lists **011-22901406**; blogs list **9966044425** ([PIB](https://www.pib.gov.in/newsite/PrintRelease.aspx?relid=177332&reg=48&lang=2), [Zee Biz](https://www.zeebiz.com/personal-finance/news-epf-passbook-how-to-check-your-provident-fund-balance-by-sms-epfindia-gov-in-230641)). Needs UAN activated and seeded with bank/Aadhaar/PAN. | Prefer the SMS route (one number, documented). **Verify** the missed-call number before showing either. |
| Passbook portal `passbook.epfindia.gov.in` | Per member ID passbook, PDF download. UAN + password + captcha + OTP; separate from the member portal ([ClearTax](https://cleartax.in/s/how-to-login-and-download-epf-passbook), [Upstox](https://upstox.com/saving-schemes/epfo-passbook-download/)) | User downloads the PDF; Regent imports it. |
| UMANG app | Passbook and balance with OTP ([BankBazaar](https://bankbazaar.com/saving-schemes/epf-e-passbook.html)) | Same: PDF import. |
| DigiLocker | Since July 2025: PF balance, passbook, UAN card, PPO ([Angel One](https://www.angelone.in/news/personal-finance/epfo-on-digilocker-check-pf-balance-download-uan-card-and-ppo-anytime)) | DigiLocker's partner APIs are for issued documents to requesters; no EPF passbook pull for apps found. PDF import only. |
| **Official API for third-party apps** | **None found.** | — |
| **Account Aggregator** | NPS is live through PFRDA's CRAs ([Sahamati](https://sahamati.org.in/rebit-schema-for-pfrda-nps-fi-types-under-account-aggregator-framework/)). EPF is listed only as **"Proposed"** ([Sahamati FI types](https://sahamati.org.in/data-fi-types-available-on-aa/)). | Watch item. If EPFO goes live as an FIP, AA is the right long-term route (needs Regent to become an FIU through an AA partner). |

### Rules that shape the numbers

- **Interest rate:** **8.25%** for FY 2025-26 (CBT 2 Mar 2026, ratified mid-2026; third year at
  8.25%) ([PIB 239th CBT](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2234502&reg=48&lang=2),
  [Upstox](https://upstox.com/news/personal-finance/latest-updates/govt-notifies-epf-interest-rate-at-8-25-for-fy-2025-26-here-s-when-it-may-be-credited/article-195577/)).
  No FY 2026-27 rate yet. Rates must come from a **server-side table**, never app code.
- **How interest works:** computed monthly on the running balance (rate ÷ 12 on each month's
  balance), credited **once a year** for the year ending 31 March, and usually posted to
  passbooks **June–August** of the next year ([sum.money](https://sum.money/in/epfo-passbook-calculator/),
  [Finright](https://finright.in/blogs/epf-interest-rate-how-to-calculate)). Regent shows
  "earned so far" (projected) separately from "credited".
- **Split:** employee 12% of PF wages to EPF; employer 12%, of which **8.33% goes to EPS**
  (capped at the wage ceiling) and the rest (3.67%, or more above the ceiling) to EPF.
- **Wage ceiling:** reported raised from **₹15,000 to ₹25,000 from 17 Sep 2026** (S.O.
  5109(E)), so the EPS cap moves from ₹1,250 to ~₹2,083 a month, with September 2026 split by days
  ([CAclubindia](https://www.caclubindia.com/articles/epf-wage-ceiling-increased-to-rs-25-000-from-rs-15-000-new-rules-from-17th-september-2026-56352.asp),
  [Comply360](https://www.comply360.in/epf-wage-ceiling-increased-to-%E2%82%B925000/)).
  **Verify** against the Gazette; keep the ceiling as **dated server config**.
- **EPS:** no interest, not part of the EPF balance, paid as pension (or withdrawal benefit under
  10 years' service). Members with the higher-pension option contribute on actual wages.
- **VPF:** extra employee contribution, same interest, appears in the employee column.
- **Tax (Rule 9D):** interest on **employee contributions (including VPF) above ₹2.5 lakh a year**
  (₹5 lakh with no employer contribution) is taxable; EPFO keeps taxable and non-taxable
  sub-accounts ([Income Tax Dept](https://incometaxindia.gov.in/w/rule-9d),
  [ClearTax](https://cleartax.in/s/epf-interest-taxation-exceeding-2-5-lakh)).
- **Withdrawals:** Oct 2025 reforms merged 13 reasons into 3 (essential needs, housing, special
  circumstances), 12 months' service, a minimum balance kept back (25%, reportedly **cut to 10%
  in Nov 2026**, **verify**) ([EPFO press brief](https://www.epfindia.gov.in/site_docs/PDFs/EPFO_PRESS_RELEASES/PressBrief_MOL&EEmphasizesBenefitsOfEPFOReforms_15102025.pdf),
  [Business Today](https://www.businesstoday.in/personal-finance/story/epf-withdrawal-rules-change-how-much-more-can-you-withdraw-after-minimum-balance-falls-to-10-568572-2026-11-19)).
  Regent does **not** model eligibility; it only records a withdrawal.
- **Transfers:** on a job change the old member ID's balance moves to the new one (auto-transfer
  under one UAN, or a claim). In the passbook it shows as a transfer out / in; the UAN total does
  not change.

### Legal and privacy limits

- **No portal login.** EPFO and the Labour Ministry warn members against third-party agents and
  apps handling their EPF accounts and against sharing UAN, password or OTP
  ([PIB 2136592](https://pib.gov.in/PressReleasePage.aspx?PRID=2136592),
  [Tribune](https://www.tribuneindia.com/news/business/epfo-cautions-members-against-taking-help-from-agents-for-online-services)).
  Logging in with the user's password is also unauthorised automated access to a government
  system, breaks with every captcha / face-auth change, and would make Regent hold a credential
  that opens claims and KYC. Rejected outright.
- **UAN is sensitive:** it links Aadhaar, PAN and bank account. Regent treats it like a password:
  phone Keystore only, never logged, never in analytics, never in AI prompts, masked
  everywhere (`•••• 1234`).
- **SMS reading:** the EPFO message is financial, not an OTP, and is already within the purpose
  disclosed for SMS reading. The existing OTP rule (`isOtpMessage`) still runs first, so EPFO OTPs
  (claims, KYC, activation) are dropped before parsing.

## How it fits the existing code

- **Accounts.** `bank_profiles` (`backend/src/sync/entities/bank-profile.entity.ts`) already
  holds non-bank accounts: the cash wallet is `accountType: 'Cash'` with `smsConsent: false`
  (`src/services/cashService.ts`). A PF account follows the same pattern: `id: pf_<userId>`,
  `bankName: 'EPF'`, `accountType: 'PF'`, `accountNumberSuffix: <UAN last 4>`,
  `smsConsent: false` (so bank SMS routing never picks it).
- **Net worth.** `useNetWorth` (`src/hooks/useNetWorth.ts`) sums every profile's
  `currentBalance`; `WhereItSits` in `src/screens/NetWorthScreen.tsx` lists them. PF gets its own
  row ("EPF", sub "PF •• 1234", forest icon) and needs nothing else, as long as
  `currentBalance` = EPF balance (not EPS).
- **Spendable.** `spendableBalance` in `src/services/moneyCycleService.ts` skips credit and
  overdraft by `accountType`; add `pf`. Same for `accountsNeverNegative` (PF is never negative).
- **Lists that mean "places money can be spent from"** use `bankAccountsOnly` /
  `banksThenCash` and the `isCashProfile` / `isCashAccount` checks (13 call sites, plus
  `selfTransfer.ts`, `globalScan/reviewModel.ts`, `ManualTransactionScreen`,
  `SalaryReceivedSheet`, `AccountPickerSheet`, `VoiceReview`). Add one `isPfProfile` helper and
  leave PF **out** of: manual transaction account picker, voice entry, global scan account
  picker, salary received sheet, self-transfer linking, SMS/email account routing
  (`ingestDirectSms`, `ingestDirectNotification`, email routing), budgets. Leave it **in**:
  net worth, Banks screen (own section), goal places.
- **Goals.** Goals keep money in `keptIn` places (`src/features/goals/goalAccounts.ts`,
  `backend/src/sync/goal-places.ts`); a Retirement goal (preset exists in
  `goalIllustrationMap.ts`) can list the PF account. The existing rule "an account never holds
  more for goals than its balance" applies unchanged. No new goal feature (Goals already covers
  targets).
- **SMS pipeline.** Native `SmsReceiver.kt` drops senders not in the `bank_sender_ids`
  allow-list before parsing; `smsCatchupService.ts` reads the inbox through
  `isBankSmsSender`. Bank SMS go `parseSMS` → `ingestDirectSms` / `ingestSmsItems` →
  `classifySms` (`backend/src/sync/sms-dedupe.util.ts`). **EPFO SMS must not enter that path**
  (it is not a bank transaction; it would become an income row). It gets its own small parser
  and its own endpoint, and only the extracted numbers leave the phone.
- **Encryption.** `FieldCipherService` encrypts amounts with per-user keys and table/column AAD
  (`AAD_TABLE` in `backend/src/crypto/field-cipher.ts`: transactions, income_records,
  chat_threads, peer_ledgers). PF entries add `pfEntries: 'pf_entries'`. Note: `bank_profiles.
  current_balance` is plaintext numeric for every account today; PF follows that for now (see
  Risks).
- **PDF.** The server already reads PDFs in memory with `pdf.js-extract`
  (`backend/src/sync/pdf-extract.loader.ts`) for statements and global scan. The EPFO passbook
  is text-based and regular, so it is parsed **deterministically, without AI**.
- **Remote config.** `notification-sources.ts` + `GET /sync/notification-sources` already let the
  server change sources without a release; EPFO sender IDs and SMS templates ride the same
  manifest so wording changes are fixed server-side.

## Data model

### `bank_profiles` (existing, no migration)

| Field | PF value |
|---|---|
| `id` | `pf_<userId>` (one per user in v1) |
| `bank_name` | `EPF` |
| `account_type` | `PF` |
| `account_number_suffix` | UAN last 4 |
| `current_balance` | EPF balance (employee + employer EPF shares, incl. credited interest, minus withdrawals). Not EPS. Not projected interest. |
| `sms_consent` | `false` (bank routing never selects it) |

### `wealth.pf_details` (new, one row per PF account)

| Column | Type | Notes |
|---|---|---|
| `bank_profile_id` | text PK | `pf_<userId>` |
| `user_id` | uuid | |
| `uan_index` | bytea | `blindIndex(kIdx, uan)`; unique per user; lets the server refuse a duplicate without knowing the UAN |
| `uan_last4` | text | display |
| `enc_settings` | bytea | encrypted JSON: monthly basic+DA (PF wage), employee %, VPF %, employer split mode (`ceiling` / `actual`), higher-pension flag, projection on/off |
| `auto_source` | text | `sms` / `projection` / `manual` (what last moved the balance) |
| `last_confirmed_at` | bigint | last SMS or passbook figure |
| `updated_at`, `is_deleted` | | standard sync columns |

### `wealth.pf_members` (new, one per employer member ID)

| Column | Notes |
|---|---|
| `id` | text PK |
| `bank_profile_id` | PF account |
| `enc_member_id` | encrypted member ID (e.g. `MHBAN00123450000012345`); the establishment part names the employer |
| `member_suffix` | last 5–7 digits, plain, for matching the masked id in SMS |
| `enc_employer_name` | encrypted, user-typed or from passbook header |
| `joined_on`, `left_on` | dates (month precision) |
| `status` | `active` / `left` / `transferred` |

### `wealth.pf_entries` (new, the monthly ledger)

| Column | Notes |
|---|---|
| `id` | text PK |
| `bank_profile_id`, `member_ref` | account and member |
| `kind` | `contribution`, `interest`, `withdrawal`, `transfer_in`, `transfer_out`, `opening`, `adjustment` |
| `due_month` | `YYYY-MM` (passbook gives `YYYYMM`; SMS form unconfirmed, possibly `MMYYYY`); unique with `member_ref` + `kind` for contributions |
| `posted_at` | when EPFO credited it (SMS date or passbook date) |
| `enc_employee`, `enc_employer_epf`, `enc_eps`, `enc_vpf` | amounts, `FieldCipherService` envelopes, AAD `pf_entries`/`employee` etc. |
| `enc_balance_after` | EPF balance EPFO reported with this entry, when known |
| `fy` | `2026-27`, for interest grouping |
| `source` | `sms`, `passbook`, `projection`, `manual` |
| `state` | `projected` (from salary), `confirmed` (SMS/passbook), `user` |
| `sms_id` | hash of the SMS text (like `smsContentId`) so a re-read SMS is a no-op |
| `updated_at`, `is_deleted` | sync, tombstones via the existing purge service |

### Server config (not per user): `pf-rules.ts`

- Interest rates by FY with status (`declared`, `ratified`, `credited`), latest first.
- Wage ceiling by effective date (15,000 until 16 Sep 2026; 25,000 from 17 Sep 2026, **verify**).
- EPS rate 8.33%; Rule 9D thresholds (₹2.5 lakh / ₹5 lakh).
- EPFO sender headers and SMS templates (versioned, served with the notification-sources manifest).

## Automatic capture, ranked

1. **EPFO SMS on the phone (v1, best).** Real, authoritative, already within SMS consent.
   - Add `EPFOHO` (and any other confirmed EPFO header) to the native allow-list **only while
     the user has a PF account** (`syncBankSenderIdsToNative` already pushes custom tags).
   - New `src/services/epfoSmsParser.ts` (+ `EpfoSmsParser.kt` for the background receiver):
     after `isOtpMessage` → recognise EPFO template → extract `balance`, `contribution`,
     `dueMonth`, masked member/UAN tail, and, if the SMS gives them, employee/employer split.
     Anything else from EPFO (KYC, claim status, OTP) is ignored and never sent.
   - Match the masked tail to the user's UAN last 4 or a member suffix; a message for a
     different UAN (family member's phone) is ignored.
   - `POST /pf/ingest { items: [{ smsId, postedAt, dueMonth, contribution?, employee?,
     employer?, balance?, memberSuffix? }] }`; the SMS text stays on the phone.
   - If the SMS gives only a total contribution, the server splits it with the user's settings
     (employee share = configured; employer EPF = total − employee − EPS cap rule) and marks the
     split `estimated`.
   - The reported **balance** is the truth: set `current_balance` to it and post an
     `adjustment` for any gap (missed months, interest posted, transfer).
   - Catch-up: `smsCatchupService` reads EPFO messages back to the account's start date on
     first setup (inbox read is already permitted), so history fills itself.
2. **Passbook PDF import (Phase 3).** Most complete: every month with employee / employer / EPS
   columns, transfers, withdrawals, interest lines, per member ID. User downloads from EPFO
   portal, UMANG or DigiLocker and picks the file. Uploaded to `POST /pf/passbook` (multipart,
   size cap, PDF only), parsed in memory with `pdf.js-extract`, rows upserted by
   `(member, due_month, kind)`, file discarded. Passbook PDFs may be password-protected
   (**verify**); ask for it once, never store it. Rows from the passbook replace projected and
   SMS-estimated rows for the same month.
3. **Projection from salary (v1, fills gaps).** With PF wage and percentages from setup, Regent
   adds a `projected` entry for each month after the salary is seen (`cycleCredits` / salary
   detection in `moneyCycleService.ts`) or on the usual payday. Projected rows move the shown
   balance but are drawn lighter and are replaced when an SMS or passbook confirms that month.
   If no confirmation arrives for 2 months, a quiet card suggests "Check now" (SMS
   composer) — no push.
4. **Salary slip derivation (later, optional).** A salary slip PDF/photo gives the exact
   employee/employer split and PF wage. Could reuse global scan (AI) to fill settings, not
   entries. Low priority: one-time help at setup.
5. **Manual entry (always).** Opening balance at setup, any month's entry, a withdrawal, an
   interest credit. Manual always wins over projection; a later passbook import asks before
   overwriting a manual row only when the amounts differ.

Rejected: portal scraping; reading UMANG notifications (no documented credit push, and adds a
notification-listener source for little gain); email (EPFO does not send regular credit email).

## Interest

- **Projected (shown as "earned this year"):** for each month in the FY, `rate ÷ 12 ×
  balance at the start of that month` (contributions count from the month after they are
  credited; withdrawals reduce from their month). Rate = the FY's declared rate, or the last
  declared rate marked "expected" until declared.
- **Credited:** when the passbook shows the interest line, or the SMS balance jumps by about the
  projected amount after the FY closes, post an `interest` entry for that FY with the real
  figure (split employee / employer if the passbook gives it) and drop the projection for it.
  Until then the balance excludes interest.
- **Rule 9D:** if employee + VPF contributions in an FY pass ₹2.5 lakh, show one line on the
  account screen ("Interest on ₹X is taxable"). No tax advice beyond that.

## Edge cases

| Case | Handling |
|---|---|
| Job change | New member ID under the same UAN. SMS for the new member ID creates it (`status: active`); the old one becomes `left`. Transfer of the old balance posts `transfer_out` / `transfer_in` pairs that net to zero on the account; the UAN total never double counts. Until the transfer happens, both member balances add up. |
| Multiple member IDs at once (two jobs, or old ones never transferred) | Balance = sum of member balances. SMS balance is **per member ID**, so the server keeps the last reported balance per member and sets `current_balance` to the sum. |
| Missed months (employer late or not depositing) | Projection marks the month `projected`; if two later months are confirmed but one is not, flag it "Not credited yet" on the timeline. This is useful: EPFO itself warns about unpaid contributions. |
| Arrears / two months in one SMS | `dueMonth` is the key, not the SMS date; one SMS for an older due month confirms that month. |
| Interest posted late (June–Aug) | Kept as projected until real; balance jump after FY end is matched to interest, not to a contribution. |
| Withdrawal / advance | Manual entry or passbook. Bank SMS for the credit of the withdrawal lands in the bank account as income; offer to link it to the PF withdrawal (like self-transfer linking) so net worth does not double count. |
| Final settlement / retirement | Account can be closed (balance 0, `status: closed`); history kept. |
| Wage ceiling change mid-month (Sep 2026) | EPS cap from dated config, pro-rated by days. |
| Higher pension option | Setting; EPS on actual wages, so employer EPF share is only 3.67%. |
| Exempted (private PF trust) establishments | EPFO SMS may not exist; projection + manual + trust's own statement. Setup asks nothing; the account just never gets SMS. |
| No salary detected / self-employed | Projection off; manual only. |
| Two phones or reinstall | UAN re-entered on the new phone (only last 4 on the server); blind index confirms it is the same account. |
| SMS for someone else's UAN on the same phone | Tail does not match: ignored, never sent. |
| EPFO wording change | Templates are server config; unmatched EPFO messages are counted (no text) so we notice. |
| User deletes the PF account | Soft delete profile + entries; tombstone purge; UAN removed from the Keystore. |

## Backend

- `backend/src/pf/` module: `pf.controller.ts`, `pf.service.ts`, `pf-rules.ts`,
  `pf-interest.ts` (pure functions), `pf-passbook.parser.ts`, entities above.
- Migration `17300000250000-AddPfAccount.ts`: three tables, indexes on
  `(user_id, bank_profile_id)`, unique `(member_ref, due_month, kind)` where kind =
  contribution, unique `(user_id, uan_index)`.
- Endpoints: `POST /pf/account` (create/update settings; the UAN is sent once over TLS, the
  server computes `uan_index` with the server-held `kIdx` and drops it, never stored or
  logged), `GET /pf/account`,
  `POST /pf/ingest`, `POST /pf/entries` (manual), `DELETE /pf/entries/:id`,
  `POST /pf/passbook`, `GET /pf/rules` (rates, ceilings, templates; cached).
- Sync: PF tables join the sync manifest and delta (`sync-manifest.ts`) so the offline outbox
  works for manual entries.
- `AAD_TABLE.pfEntries`, `AAD_TABLE.pfDetails`, `AAD_TABLE.pfMembers`; the key-rotation sweeper
  covers the new envelopes.
- Privacy export and erase (`privacyRightsService`, privacy module) include PF tables.
- Security log: never log UAN or member ID; add both to the redaction list.
- AI: PF entries are **not** sent to chat/AI reports in v1 except the balance as an account
  total (same as other balances).

## Phone

- `src/features/pf/`: `pfService.ts` (API, Keystore UAN), `epfoSmsParser.ts` (+ tests),
  `pfProjection.ts` (pure), `isPfProfile` in `cashService.ts`'s neighbour `accountKinds.ts`.
- Native: `EpfoSmsParser.kt` in the receiver path; EPFO headers added to the allow-list only
  when a PF account exists; `SmsDirectSyncWorker.kt` posts to `/pf/ingest`.
- Store: `usePfStore` (entries, members, settings) cached in MMKV like other stores; amounts in
  MMKV follow the existing on-device encryption of the cache.
- No new native modules: `expo-document-picker` (already a dependency) for the passbook,
  `Linking` (`sms:7738299899?body=EPFOHO <UAN>`) for "Check now". Read the Expo v56 docs
  (AGENTS.md) before using either.

## UI screens (minimal copy; mockups on the Claude Design canvas, forest/lime)

**Chosen (2026-12-12): "C + D"** on the canvas *PF account – 3 passbook concepts*
(https://claude.ai/artifact/QwYN7eXM5eaPzcW7RDYjEV, artboards `Combined` and `CombinedSlip`).
The PF screen shows two pots (Savings / Pension), a You / Company legend, a 12-dot year strip
and the month list; tapping a month opens the monthly slip as a bottom sheet (Salary, You put in,
Company put in, then Your savings / For pension). Plain words only: Company not employer,
Salary not wage, "extra" not interest, "UAN" for the number, "Paid after 58" for pension. The list
below is the earlier outline; the canvas wins where they differ.

**Top section chosen (2026-12-12): "Now and at 58"** (canvas page *Pot options*, artboard
`NowLater`), replacing the two pots. Two cards side by side: **NOW** (forest) = Savings amount,
"Savings · yours", thin bar split You / Company; **AT 58** (white) = Pension amount, "Pension",
an age bar from 18 to 58 with a dot at the user's age and "N years". Below: You / Company legend,
then the year strip, month list and slip sheet as in C + D. No fill levels, so there is no
scale to pick. Age comes from the user's profile or is asked once; it is never read from the
passbook's date of birth on the server.

**Pot fill rule (superseded by the choice above; kept for reference):** both pots share one scale. The bigger pot is drawn at
80% full; the other at `80% × its amount ÷ the bigger amount`; any pot with money is at least
8%. Inside Savings, the dark Company band is the company's share of that fill. So the pots
compare Savings with Pension; they never show progress toward a limit, and never look "full".
Fills animate when a new month is added.

1. **Add account → "PF account"** (new chip beside Savings / Current / Credit Card / Cash):
   UAN field (masked after entry), current balance, monthly PF wage (basic + DA) with the 12%
   shown live. Optional: "Higher pension" toggle. One button: **Add**.
2. **PF account screen:** big EPF balance; two small figures (You / Employer this year);
   "Interest this year" (projected, lighter); month timeline with dots
   (confirmed / projected / missing); member IDs grouped by employer; EPS total as one line.
   Actions: **Check now** (SMS composer), **Import passbook**, **Add entry**.
3. **Entry sheet:** month, employee, employer, kind. Nothing else.
4. **Net worth "Where it sits":** "EPF", sub "PF •• 1234", no special copy.
5. **Banks screen:** PF shown in its own group below bank accounts and cash.
6. **Goal places:** PF account appears in the account list for a goal.
7. No onboarding tips, no step labels, no footnotes. The privacy line about the UAN lives in the
   privacy policy, not on the screen.

## Privacy and policy

- UAN: phone Keystore; server sees it once at setup to compute the blind index, then drops it.
- Amounts encrypted per user (`FieldCipherService`), as transactions are.
- EPFO SMS text never leaves the phone; only parsed numbers do.
- No password, OTP, Aadhaar, PAN or bank details from EPFO are read or stored.
- Privacy policy and data-safety form: add "EPF balance and contributions you add or that EPFO
  texts you". Bump `legal-versions.ts` if the policy text changes.
- Disclosure before SMS reading already covers financial SMS; check the wording names
  "provident fund" and update if not (owner decision).

## Phases

| Phase | Scope |
|---|---|
| 0 | Collect 10–20 real EPFO SMS (owner's phone, friends, with consent; numbers redacted) and one passbook PDF; confirm sender headers, wording, wage ceiling and missed-call number. |
| 1 | Data model, migration, PF account create/edit, manual entries, net worth + spendable + goal places + exclusions, account screen. |
| 2 | EPFO SMS parser (TS + Kotlin), native allow-list, `/pf/ingest`, catch-up from inbox, projection from salary, interest projection, "Check now". |
| 3 | Passbook PDF import, member IDs and transfers from the passbook, interest credit lines. |
| 4 | Withdrawal ↔ bank credit linking, Rule 9D line, salary-slip setup help. **Built.** |
| Later | Account Aggregator if EPF goes live as an FI type; iPhone (no SMS: passbook + projection only). |

### Phase 1 as built (2026-12-12)

Differences from the plan above are on purpose and kept small; later phases can add them.

- **Server** (`backend/src/sync/pf/`): `PfService` and `PfController` (`GET/POST/DELETE /pf/account`,
  `POST /pf/entries`, `DELETE /pf/entries/:id`); every reply is the whole account. Tables
  `wealth.pf_details` and `wealth.pf_entries` (migration `AddPfAccount1730000025000`, also run at
  startup). No `pf_members` table yet: one account, one company.
- **Stored:** only the PF number's last 4 digits in plain text. Company name and age are encrypted
  (`enc_settings`), and every entry's amounts are encrypted (`enc_data`). No full UAN and no blind
  index yet (they come with SMS capture in phase 2).
- **Balance:** the `bank_profiles` row `pf_<userId>` (type `PF`, suffix empty, `smsConsent` false)
  always holds the savings total (you + company + extra − taken out), worked out on the server after
  each change. Pension is never in it.
- **Entries:** opening balance (one), month (one per month; saving a month again replaces it), extra
  (interest), taken out. Entries are deleted outright.
- **Kept out of:** spendable and "total liquid" signals, the global scan account list, and on the
  phone every account picker, budget and SMS matcher. The phone keeps the PF row in its own store
  (`src/features/pf/pfService.ts`) and never in the bank store. Net worth adds it back.
- **Erased with the account** (`CASCADE_DELETE_TABLES`) and listed in the data summary.
- **Phone:** `PfAccountScreen` (Now / At 58 cards, You/Company legend, year strip, month list, month
  slip sheet, add/edit sheet with salary → split, details sheet, remove). Entry points: Banks screen
  row ("Add PF account" / "PF account ₹…") and the net worth "Where it sits" row.
- **Not in phase 1 yet:** goal places for PF, EPFO SMS, passbook import, interest estimate, member
  IDs and transfers. Age is asked once on the PF screen (not yet from the profile).

### Phase 2 as built (2026-12-12, first part)

- **Reading EPFO SMS:** new native `Sms.listEpfo(minDate, maxCount)` in `SmsModule.kt` returns only
  messages from header `EPFOHO` (OTPs dropped). EPFO is **not** added to the bank allow-list, so
  its messages can never become bank transactions. Needs a new native build; older builds skip
  quietly (`epfoCatchup.available()`).
- **Parser** `src/features/pf/epfoSms.ts` (+ tests): reads a contribution-credit alert by its
  labels (contribution amount, due month in `MMYYYY` / `YYYYMM` / `MM/YYYY` / `Mon-YYYY`,
  balance, masked tail). OTP, KYC, claim and balance-only messages are ignored. A tail that
  differs from the saved last 4 is someone else's PF and is ignored. **The wording is still
  unconfirmed**; tests use the remembered form.
- **Catch-up** `src/features/pf/epfoCatchup.ts`: runs at app start, on return to the app and when
  the EPFO screen opens; only with an EPFO account and SMS permission. First run reads back 400
  days, then from the last scan (2-day overlap). Sends `{ smsId, postedAt, dueMonth,
  contribution }` only.
- **Server** `POST /pf/ingest`: newest SMS per month wins; a month the user typed is never
  replaced; SMS that arrived before the balance typed at setup are skipped (already in it). The
  total is split like the month before it, else by the standard rule (`splitTotal`, ceiling by
  month). Entries carry `source = 'sms'`; editing one by hand makes it `manual`.
- **Interest:** the "This year" card shows "~+₹X extra by March" (`interestEstimate`, 8.25%,
  EPFO's monthly-balance method) until that year's interest is entered.
- **Check balance** (Android): opens the SMS app with `EPFOHO UAN ENG` to 7738299899 filled
  in; the user sends it. The next look at the inbox skips the one-minute wait for the reply.
- **EPFO's balance:** read from credit alerts and balance replies (`parseEpfoBalance`: EE + ER
  shares, or a stated EPF balance; pension left out). The newest is kept encrypted in
  `pf_details.enc_settings` (`epfoBalance`, `epfoBalanceAt`). When it differs by ₹1+ and is not
  older than the newest month here, the screen shows "EPFO says ₹X · Use this".
  `POST /pf/match-epfo` puts the gap into the starting balance (split you : company like the
  totals); it refuses when the months here already add up to more than EPFO shows.
- **Disclosure:** the SMS permission screen and Privacy center now name EPFO's provident fund
  messages (answers open question 4). The privacy policy text was not changed.
- **Not yet:** (reading EPFO SMS on arrival: built later, see below); a monthly estimate from
  detected salary (open question 2); confirming the SMS wording with real messages.

### Phase 3 as built (2026-12-12, passbook import)

- **Reading:** `POST /pf/passbook` (multipart `file`, optional `password`, `mode` =
  `preview` | `import`; PDF only, 5 MB cap). `pf-passbook.parser.ts` groups the PDF's text into
  rows with `pdf.js-extract` and reads them deterministically: opening balance (`OB …`),
  contribution rows (`Nov-2026 15-11-2026 CR wages wages you company pension` + the `YYYYMM`
  line under it), `DR` rows as withdrawals, `Int. Updated upto …` as interest, and the closing
  line. Two member IDs in one month are added together. Checked on the owner's real passbook.
- **Refuses** (nothing written): rows it can't read (e.g. transfer-in rows, wording unknown),
  totals that don't equal the closing line, a passbook for a different UAN (last 4).
- **What comes out:** amounts, months, the company name and the UAN's last 4. Name, date of
  birth, full UAN and member ID are never returned or stored; the file and password are
  dropped after the request.
- **Import rules:** EPFO's record wins. Its months replace typed and SMS months (`source =
  'passbook'`; SMS never replaces them). The earliest imported year's opening balance replaces
  the balance typed at setup (dated 1 April of that year), unless an earlier year was imported
  before. Interest and withdrawals get fixed ids per year/date, so importing again changes
  nothing. Empty company / UAN last 4 are filled from the passbook.
- **Phone:** "Import passbook" in the setup screen and in the ⋯ sheet. Pick PDF → review sheet
  ("Passbook 2026-27", months, savings and pension, "Replaces N months you added") → Import.
  Password sheet when the PDF asks for one; the password is not saved on the phone either.
- **Not yet:** transfer-in rows (need a real sample), the older passbook layout if EPFO's
  differs by year, linking a withdrawal to the bank credit it became.

### Phase 4 as built (2026-12-12)

- **Rule 9D line:** `taxableContribution` sums your own contributions for this financial year's
  months; above ₹2,50,000 the "This year" card shows "Interest on ₹X is taxable". No other tax
  text. The ₹5 lakh limit (no company contribution) is not used: an EPFO account here always
  has one.
- **Withdrawal ↔ bank credit:** `withdrawalCredit` looks 3 days before to 30 days after a
  withdrawal for a credit of the same amount (±₹1), or 80–100% of it when the credit names
  EPFO / PF (tax held back). The EPFO screen shows "Taken out ₹X · ₹Y came into SBI •• 4020 on
  20 Dec" with **Link** / **Not this**. Link tags the credit `self_transfer` through the outbox
  (so Money in, budgets and the cycle leave it out); no other account is sent, because the
  transfer linker would add a row to the EPFO account. "Not this" is kept on the phone.
  Net worth was already right (withdrawal lowers EPFO, credit raises the bank).
- **Salary slip:** "From salary slip" in the Add month sheet. `POST /pf/salary-slip` reads a PDF
  by labels (no AI): month, Basic, DA, your PF, the company PF when shown; skips PF numbers,
  arrears, VPF, EPS, YTD and loan lines. `monthFromSlip` fills the sheet (salary = Basic + DA,
  the slip's own PF amounts where given, the usual split for the rest). Nothing is saved until
  Save; the file and password are dropped. **Not checked on a real slip yet**; photos of slips
  are not read.
- **Also:** the details sheet no longer copies props into state in an effect (it remounts on
  open), and the header shows "UAN •• 1234 · Company" so a long company name is what gets cut.

### After phase 4 (2026-12-12): goals, server rules, missed months

- **Goals:** `useGoalAccounts()` (bank accounts + the EPFO account) feeds Create goal, the goal
  screen, the goal card and Log savings, so a Retirement goal can keep its money in EPFO.
  BankIcon draws the EPFO logo for the "EPF" account. The server already accepted it (the
  account is a `bank_profiles` row whose balance is the savings); "never more for goals than
  the balance" applies to the EPFO savings.
- **Rules on the server:** `backend/src/sync/pf/pf-rules.ts` holds interest rates per year,
  pension ceilings by month (6,500 → 15,000 from Sep 2014 → 19,667 for Sep 2026 (part month) →
  25,000), the Rule 9D limit, EPFO's SMS headers and the balance SMS. `PF_RULES_JSON` overrides
  any part without a code change. `GET /pf/rules` serves them; the phone (`pfRules.ts`, same
  checks) fetches them with the account, keeps the last copy, and uses defaults until then. The
  native `Sms.listEpfo` now takes the header list. A year EPFO hasn't declared uses the latest
  declared rate.
- **Missed months:** a month counts as missed only when a later month has arrived and it
  hasn't (orange dot; "No PF for Sep yet"). Months after the latest one are "to come" (so the
  current month is no longer shown as missed). When nothing newer has come for two months
  (after the 15th), a quiet card "Nothing since October" offers **Check balance** (Android) or
  **Add month**. No notifications.
- **Checked on the emulator (2026-12-12):** EPFO listed in Create goal's "Kept in" with its
  savings as free money; months May + July gave June an orange dot, "No PF for Jun yet" and
  "Nothing since July · Check balance"; `/pf/rules` live. Fixed after: the legend sits under the
  NOW / AT 58 cards again (the new cards had split them), and "EPF" shows as "EPFO" in account
  labels (`shortBankName`).

### Passbook AI fallback (2026-12-12)

- **When:** only if the fixed rules can't read the passbook (a row type they don't know, a new
  EPFO layout, totals that don't add up). A normal passbook never goes to AI.
- **What the AI sees:** `passbookTextForAi`: only the rows from the "Financial Year" line on;
  the header (establishment, member ID, name, date of birth, UAN) is dropped, every 9+ digit
  number and ID-like code is masked, then `redactFinancialPii` runs again in
  `AiService.parsePassbookText`. Same providers, daily scan allowance and on/off switch as
  statement imports (`assertAvailable('statement')`, `assertScanQuota`).
- **What is trusted:** `passbookFromAi` keeps the AI's rows only if each year adds up, to the
  rupee, to the **closing line the fixed rules read** (the AI can't change it). Company and UAN
  last 4 never come from the AI. Anything else → refused, nothing written.
- **Shown:** the review sheet says "Read with AI". Preview and Import read the file once (the
  checked result is kept 10 minutes by a hash of the file; amounts only).
- Transfer-in rows read by the AI count as that month's money (your and company shares).
- **Checked on the emulator (2026-12-12)** with a made-up passbook holding a transfer-in row
  the rules refuse: the review showed "Read with AI", 3 months (Oct transfer-in, Nov, Dec),
  savings ₹12,442 = the closing line; Import gave the same figures, with company and UAN last 4
  from the rules. The AI read took about 20 s. The real passbook still reads by the rules.

### Salary slip AI fallback, plain amount errors (2026-12-12)

- **Slip fallback:** `POST /pf/salary-slip` now takes a PDF **or a photo**. A PDF is read by the
  labels first; when they don't give a reading that checks out, or for any photo, the AI reads
  it (`AiService.parseSalarySlip`). For a PDF the AI gets `slipTextForAi`: the lines without
  name, IDs, PAN, bank account, IFSC, UAN, PF number, address, date of birth, phone, email, with
  long numbers, PAN-like codes and emails masked, then redacted again. A photo goes as it is
  (as screenshot imports already do); only the PF figures are asked for and kept.
- **Check:** `slipChecks`: PF salary and your PF both present, and your PF = 12% of it (±₹2) or
  ₹1,800 on the ₹15,000 limit; company PF no more than a little over yours. AI readings that
  fail are refused; the labels' partial reading is used if there is one, else "Could not find
  PF on this slip." The slip's own month from the labels wins over the AI's. Same daily scan
  allowance and on/off switch as other scans.
- **Phone:** the picker takes PDFs and images; after an AI reading the link reads "From salary
  slip · Read with AI".
- **Too-big amounts:** the Add month sheet stops a month over ₹1 crore (or a balance over ₹100
  crore) with "That amount looks too big."; the server's checks say the same instead of
  "salary must not be greater than 1000000000".

### EPFO SMS on arrival, unreadable count (2026-12-13)

- **On arrival (Android, needs the APK rebuild):** `SmsReceiver` checks EPFO's headers first,
  only when `pf_config` is set (the app sets it from the EPFO account through
  `NativeStorage.setPfConfig`: UAN last 4 and the headers from the server rules; removed when
  the account is removed or on logout). EPFO messages never reach the bank path. `EpfoSms.kt`
  is the Kotlin copy of `epfoSms.ts` (credit alert, balance reply, tail check; same cases in
  `EpfoSmsTest`). A reading goes to `EpfoSyncWorker` → `POST /pf/ingest` with only month,
  amount and balance (same token, user check and retries as bank SMS; queued EPFO work is
  cancelled on logout). A message it can't read is left for the app's catch-up.
- **Unreadable count:** the catch-up counts EPFO messages that look like money
  (`looksLikeEpfoMoney`: contribution / balance / credited… with an amount; not OTP, KYC,
  claim or login) but neither parser read. Each message id is counted once (kept on the
  phone). `POST /pf/ingest` takes `unmatched` (0–100) and records data health
  `epfo_unreadable` with the number only; with ALERT_WEBHOOK_URL set it posts the alert.

## Tests

- `epfoSmsParser.test.ts` / `EpfoSmsParserTest.kt`: every collected template; OTP and KYC
  messages from `EPFOHO` rejected; Hindi and other language variants; masked tails; amounts
  with `/-`, commas, lakhs; due month `MMYYYY` → `YYYY-MM`; parity between TS and Kotlin.
- `pf-interest.spec.ts`: monthly running balance, mid-year withdrawal, contribution counted from
  next month, FY boundary, rate missing → last rate as expected, credited replaces projected.
- `pf-rules.spec.ts`: wage ceiling switch on 17 Sep 2026 with day pro-rating; EPS cap; higher
  pension; Rule 9D thresholds.
- `pf.service.spec.ts`: ingest is idempotent on `sms_id`; per-member balances sum; adjustment on
  gaps; projected replaced by confirmed; manual not overwritten silently; UAN never stored
  (assert no column/log contains it); blind index blocks a second account.
- `pf-passbook.parser.spec.ts`: fixture PDF (redacted) with two member IDs, a transfer, an
  interest line, a withdrawal.
- Exclusion tests: `spendableBalance`, money cycle, manual transaction picker, SMS routing,
  budgets, voice, global scan all skip PF; net worth and goal places include it.
- Privacy tests: export includes PF; erase removes it; security log redacts UAN/member ID.

## Risks

- **EPFO SMS are erratic** and wording is unconfirmed: projection and passbook import must
  carry the feature when SMS do not come.
- **Plain `current_balance`:** like every account today, the PF balance sits unencrypted in
  `bank_profiles`. Encrypting account balances is a wider change; flag it, do not solve it here.
- **Rule churn** (wage ceiling, minimum balance, interest timing): all dated server config.
- **Split guessed from a total**: shown as estimated until a passbook confirms.
- **Double counting** of withdrawals (PF down, bank up) and transfers between member IDs:
  covered by linking and transfer pairs; tests required.
- **Exempted trusts and government employees (GPF)** are not EPFO: manual only; do not promise
  automation in copy.
- **Google Play SMS policy**: EPFO messages are financial and fit the declared use; reconfirm
  the declaration text.

## Open questions for the owner

Answered 2026-12-13:

1. **EPS:** not counted in net worth. Shown only on the EPFO screen ("At 58"): it is a future
   monthly pension, not money the user has now.
2. **Estimated months:** not built. Net worth moves only on confirmed figures (EPFO SMS,
   passbook, or a month the user adds); a late or skipped month is flagged instead ("No PF for
   Jun yet", "Nothing since July").
3. **Samples:** the owner's passbook PDF was used (Phase 3). Real EPFO SMS and a real salary
   slip are still wanted to confirm wording; unread EPFO messages are counted meanwhile.
4. **Disclosure:** the SMS permission screen and Privacy center name EPFO's provident fund
   messages (Phase 2).

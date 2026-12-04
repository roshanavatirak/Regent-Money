# SMS parsing engine: hardening plan

**Goal:** an SMS must never turn into wrong money. A message we don't fully understand should be ignored or sent to the user for review. It must never become fake income or fake spending.

**Trigger:** a slice message, *"Repayment of Rs.270.4 received for the slice credit card … credited to your card account"*, was recorded as ₹270.4 of **Money in**.

---

## 1. Where we stand

### How the engine works today

`parseSMS()` (three hand-copied versions: `src/services/smsParser.ts`, `android/.../SmsParser.kt`, `backend/src/sync/sms-parser.util.ts`) runs one pass:

1. Drop "will be credited", "failed", OTPs and some promos.
2. **Decide debit or credit from keywords** (`credited|received|deposited|refunded` against `debited|sent|paid|…`). The only context it removes is the words "credit card" and "debit card".
3. Take the first amount it finds, then the account suffix, merchant and bank.
4. Tag it afterwards with `predictTag()`. **Every credit goes to `creditTag()`**, which can only return salary, cashback, interest or `money_received`.

The weakness is the order. The engine decides which way the money moved **before it knows what kind of message it is reading**. "Received" on a card issuer's thank-you note, a loan EMI acknowledgement, a collect request or a returned cheque all read as "money came in".

### Measured failures (current parser, 4 Dec 2026)

I ran 25 realistic messages through today's `smsParser.ts`. The wording is written to match common Indian bank formats; it is not copied from real inboxes.

| # | Message type | Today's result | Correct result | Damage |
|---|---|---|---|---|
| 1 | slice card **repayment received** | credit ₹270.4, Money in | Card bill acknowledgement, not income | Fake income |
| 2 | HDFC "Payment … received on your Credit Card" | credit ₹15,000, Money in | Card bill acknowledgement | **Fake income ₹15k** |
| 3 | ICICI "received towards your Credit Card" | credit ₹5,000, Money in | Card bill acknowledgement | Fake income |
| 4 | Card bill **due reminder** "Payment of Rs 12,450 … is due" | **debit ₹12,450**, Misc | Ignore (feed due date) | **Fake spend** |
| 5 | UPI **collect request** "received a collect request of Rs 1500" | credit ₹1,500, Money in | Ignore | Fake income; also a fraud pattern |
| 6 | Lender "received your EMI payment of Rs 4,620" | credit ₹4,620, Money in | Loan repayment acknowledgement | Fake income |
| 7 | BNPL "received your repayment of Rs 1,240" | credit, Money in | Loan repayment acknowledgement | Fake income |
| 8 | **Cheque returned unpaid** + charges debited | credit ₹10,000, Money in | Ignore the cheque, record the ₹236 charge | Fake income, charge missed |
| 9 | **FD matured**, credited to A/c XX5039 | credit ₹1,05,230 on **XX9911** | Credit on XX5039, tagged investment or transfer | Wrong account, fake income |
| 10 | Credited "from A/c XX5039 (self)" | `money_received` | Self transfer | Income inflated |
| 11 | Cash deposit | `money_received` | Cash deposit (own money) | Income inflated |
| 12 | Bank debit "towards HDFC Bank Credit Card XX4321 payment" | merchant "Spends", **Misc** | Card bill | Wrong category |
| 13 | Refund credited **to a credit card** | Cashback income on the card | Card refund (offsets card spending) | Minor |
| 14 | Loan **disbursed** to A/c | Ignored | Credit tagged as a loan (not income) | Balance drift |

Messages handled correctly: statement, mandate set-up, "will be debited" autopay, balance-only alert, promo, card spend, debit reversal, lakh-format amounts, UPI P2M.

**Pattern:** 12 of the 14 failures involve **liabilities** (cards, loans, BNPL) or **non-events** (reminders, requests, returned cheques). Today's engine has no idea that either exists.

### Structural risks beyond individual phrasings

- **Three copies of the logic.** The parity fixture has only 44 cases, so the copies can drift apart wherever no fixture checks them.
- **The phone sends only parsed fields** (`ingestDirectSms` uses `data.parsed`). The server cannot re-check or fix a bad parse, and each fix needs a Play Store release.
- **There is no "not sure" path.** Every parse that succeeds is written straight into the ledger and counted in totals.
- **Old rows are never re-checked.** After a fix, the fake income already recorded stays.
- **The sender type is ignored.** A message from a lender or card issuer saying "received" almost always means a repayment, but the engine treats every sender the same.

---

## 2. Target design: classify first, then extract

```
raw SMS
  │
  ▼
① Normalise ── unicode, ₹/Rs./INR variants, lakh commas, whitespace, mask digits for a template key
  │
  ▼
② Gate ─────── not a completed money event? → IGNORE with reason code
  │            (OTP, promo, due reminder, statement, collect request, mandate,
  │             scheduled/future, failed/declined, returned cheque, balance-only)
  ▼
③ Classify ─── message KIND (enum below), using sender type + phrase rules + subject account
  │
  ▼
④ Extract ──── kind-specific extractors: amount role, OWN account, counterparty, reference, date
  │
  ▼
⑤ Score ────── confidence 0–1 + reasons
  │
  ▼
⑥ Decide ───── credits ≥ 0.70 → auto-record · credits < 0.70 → "Needs review" · debits → auto-record
```

### ③ Message kinds (replaces the debit/credit flag)

| Kind | Money effect in the app | Counts as income or spend? |
|---|---|---|
| `account_debit` | Bank balance goes down | Spend (category from the tagger) |
| `account_credit` | Bank balance goes up | Income only when tagged salary, interest or money received |
| `self_transfer` | Moves between own accounts | Neither |
| `cash_withdrawal` / `cash_deposit` | Cash moves to or from the account | Neither |
| `card_spend` | Card owes more | Spend |
| `card_refund` | Card owes less | Offsets spend |
| `card_bill_paid_from_account` | Bank balance goes down, tagged `card_bill` | Neither |
| **`card_bill_ack`** (issuer's thank-you) | **Nothing**: the bank debit already records it. Used only to confirm the pair | **Neither** |
| `loan_disbursal` | Bank balance goes up, tagged loan | Neither |
| `loan_repayment_debit` (EMI/NACH debit) | Bank balance goes down, tagged `emi_loans` | Spend (EMI) |
| **`loan_repayment_ack`** (lender's thank-you) | **Nothing** | **Neither** |
| `refund_reversal` | Bank balance goes up, offsets the original spend | Offsets spend |
| `bank_charge` | Bank balance goes down | Spend (charges) |
| `investment_debit` / `investment_credit` | SIP, FD, mutual fund | Neither |
| `wallet_load` / `wallet_spend` | Wallet moves | Per wallet setting |
| `ignored:<reason>` | Nothing | — |

**The rule that fixes the slice bug and its whole family:** money credited to a **liability** (a card account, loan account or BNPL limit) is a *repayment*. It is never income. Spotting a liability target is its own step and runs **before** any credited/debited keyword is read:

- the subject is the liability: "credited to your (credit) card (account)", "received (on|for|towards) … (credit card|card|loan|EMI)", "repayment of", "thank you for (your) payment", "limit (is) restored", "outstanding (is now|reduced)";
- the sender is an issuer, lender or BNPL (see the registry below) **and** the text has received/repayment/payment-received wording.

### Sender registry (strong prior)

Today's `KNOWN_BANK_SENDER_IDS` becomes one registry: `senderId → { entity, entityType }`, with `entityType ∈ bank | card_issuer | lender_nbfc | bnpl | wallet | broker | insurer`. slice is both `bank` (slice Small Finance Bank) and `card_issuer`, so a sender can have several types and the message text decides between them. The type acts as a **prior** in classification. For example, a lender or BNPL message containing "received" defaults to `loan_repayment_ack`.

### ④ Amount roles

Pick the amount by its **role**, not just the first match: `txn`, `balance`, `limit`, `due`, `min_due`, `charge`, `max_mandate`. Each kind says which role it needs. This fixes case 4 (a `due` amount is never `txn`) and case 8 (the `charge` gets its own row).

### ④ Own account versus the other account

Pick the user's account from the **subject** of the sentence ("credited **to** A/c XX5039"), not the first account number in the text. This fixes case 9 (FD XX9911 → A/c XX5039). The other account becomes the counterparty, and when that account also belongs to the user, the kind becomes `self_transfer` (case 10).

### ⑤ Confidence score

Start from the kind rule's base score, then:

- **+** known sender of the matching type, matched template fingerprint, explicit own-account suffix, reference number present;
- **−** generic fallback merchant ("Credits"/"Spends"), no account (`XXXX`), several candidate amounts, credit from a sender that is not a bank, unusually large credit (> 3× the user's median credit).

**Income guard:** a credit can raise Money in automatically only when its confidence is ≥ 0.70. Anything lower goes to "Needs review". A fake ₹15,000 never silently inflates income again.

---

## 3. One source of truth for the rules

Three hand-maintained copies are the main way regressions get in. Steps:

1. **Rules as data.** Move phrase lists, kind rules, amount-role patterns and the sender registry into one `sms-rules.json`. Use only regex syntax that behaves identically in JS and Java, and enforce that with a small lint test that compiles every pattern in both.
2. **Thin engines.** The TS engine (shared by the app and the backend, which can import the same file at build time and no longer needs a copy) and the Kotlin engine (needed for background WorkManager, when JS is not running) only *run* the rules. Each keeps its own logic to about 200 lines.
3. **Parity CI.** Every corpus case must give identical output from all three engines (this extends today's `sms-parity-cases.json` checks in `SmsParserTest.kt`, `smsParser.test.ts` and `sms-parser.util.spec.ts`).
4. **Remote rule packs** (phase 4). The backend serves a versioned, hash-checked `sms-rules.json`. The app caches it in native storage so both the JS and Kotlin engines use it. Bundled rules are the fallback, and an admin kill switch rolls back to them. This fixes a new bank format **without a Play Store release**.

---

## 4. Test corpus and quality gates

- **Golden corpus:** grow from 44 to **500+ labelled cases**. Each label holds `kind`, amount, own account, counterparty, expected tag, or `ignored:<reason>`. Cover the top 25 banks, the top 10 card issuers, 10 lenders/BNPL (slice, LazyPay, Simpl, KreditBee, Bajaj, …), 5 wallets, and brokers/AMCs.
- **Negative corpus** (must be ignored): 150+ promos, reminders, statements, collect requests, mandates, OTPs, failed and scheduled messages.
- **Every bug becomes a test.** All 14 rows in §1 go in on day one, in failing state, before the fix.
- **CI gate:** no case may regress. Report precision and recall per kind on every PR that touches parsing.
- **Fuzz test:** reorder clauses, vary case and spacing, swap Rs./INR/₹, swap lakh and western commas. The classification must not change.

---

## 5. Learning from users (the premium part)

- **Template fingerprint.** Bank SMS are templated. Mask digits, amounts, VPAs and capitalised name runs to get a skeleton, then hash it as `sender + skeleton`. Store the fingerprint on each transaction.
- **"This isn't money in / wrong type" button** on the transaction screen, next to the existing "Always tag" toggle. It fixes the row and saves a local rule `fingerprint → kind`. **Every future SMS with the same template follows it.** One correction fixes the whole template.
- **Opt-in "Report wrong parse".** Sends the **redacted** body (reuse `backend/src/ai/pii-redaction.ts`) with the user's correction to an admin queue. Each report becomes a corpus case and, when needed, a rule-pack update.
- **Quality KPIs on the admin dashboard:** the rate at which users re-categorise rows away from Money in, the rate of unknown templates, review-queue volume, and outcome counts by reason code.

---

## 6. Repairing existing data

- Stamp every SMS-derived row with `parserVersion` and `templateFingerprint`.
- After an upgrade, `smsCatchupService` re-reads the inbox window (30 days, or the user's choice), re-parses any row with an older `parserVersion`, and:
  - **row never edited by the user** → reclassify automatically (for example, a `card_bill_ack` row is soft-deleted and drops out of income);
  - **row edited by the user** → leave it alone and add a "We think this was a card repayment" suggestion.
- Show one summary: "Fixed 3 transactions that were wrongly counted as income (₹20,270)."

---

## 7. Phases

| Phase | Scope | Main files | Exit criteria |
|---|---|---|---|
| **0. Safety net** (first) | Add the 14 failing cases plus about 100 seed cases. Add `parserVersion` to rows. Add the parity regex-dialect lint | `__fixtures__/sms-parity-cases.json`, the 3 test files, entities | Corpus in CI with the failures marked as known |
| **1. Hotfix: liabilities and non-events** | Liability-target detection, `card_bill_ack`/`loan_repayment_ack` → ignore, due/statement/collect/cheque-return gates, `card_bill` body rule fix, `(self)` → self transfer. Same change in all 3 parsers | `smsParser.ts`, `SmsParser.kt`, `sms-parser.util.ts`, `merchantTagRules.ts` (+ backend copy) | All 14 cases pass, no regressions. Ship as the next release |
| **2. Engine rewrite** | Normalise → gate → classify → extract → score pipeline. `kind` enum. Amount roles. Own versus other account. Sender registry with entity types. Confidence score and income guard. "Needs review" path in the UI | New `src/services/sms/` module, Kotlin port, ingest in `sync.service.ts` (accept `kind` and `confidence`) | 500-case corpus ≥ 99% kind accuracy, zero fake-income cases in the negative corpus |
| **3. Rules as data** | Move rules to `sms-rules.json`. Both engines read it. Backend imports the app engine | rules file, both engines | One rule edit changes all engines. Parity CI green |
| **4. Learning loop** | Template fingerprints, "Not money in" correction → template rule, opt-in redacted reports, admin queue, KPIs | transaction detail screen, admin tab, backend reports table | User corrections apply to future SMS |
| **5. Remote rule packs** | Versioned, hash-checked rule packs served by the backend, cached natively, kill switch | backend endpoint, `NativeStoragePackage.kt`, rule loader | A new bank format fixed without a store release |
| **6. Repair** | Re-parse old rows by `parserVersion`. Fix automatically when the row is unedited, suggest when it was edited. User summary | `smsCatchupService.ts` | Existing fake-income rows cleaned up |

### Progress

**Phases 0 and 1 done (4 Dec 2026)**, in all three parsers and both copies of the tag rules:

- `nonTransactionReason()` ignores repayment thank-yous from card issuers and lenders, collect requests, due reminders and statements, and returned cheques.
- An account named as "credited to A/c XX5039" or "debited from A/c XX1234" is taken as the user's own account.
- FD/RD maturity, cash deposits and "(self)" credits are tagged Self transfer. A bank debit "towards … Credit Card … payment" is tagged Card bill.
- The parity fixture grew from 44 to 63 cases. The old HDFC "Payment … received on your Credit Card" case now expects *ignored*.
- Results for the §1 table: rows 1–12 fixed. Row 13 (a refund to a credit card) is still recorded as cashback, and row 14 (loan disbursal) is still ignored. Both need the `kind` work in phase 2. Row 8 no longer creates fake income, but the ₹236 cheque-return charge is still not recorded: that needs amount roles (phase 2).
- `parserVersion` was **not** added. Repair (phase 6) can match old rows to inbox SMS through the `contentId` text hash they already store, and re-parse them all, so a version column isn't needed. It can be added in phase 2, when `kind` and `confidence` need new columns anyway.

**Phase 2 core done (4 Dec 2026):**

- Every parse now returns `kind` (14 kinds, `SmsKind`) and `confidence` (0.05–0.99, scored in whole points so all three engines agree exactly).
- **Amount roles:** due, minimum-due and outstanding amounts are masked like balances and limits. A returned cheque records only its charge, as a `bank_charge` debit.
- **Sender types:** a `lender` or `card_issuer` DLT header (Bajaj, LazyPay, Simpl, SBI Card, OneCard, …) makes "received/credited" a repayment acknowledgement, unless it is a cashback or refund.
- **Kind → tag** (`KIND_TAGS` in the tag rules) is applied after the user's own rules, on every path. The phone's background worker sends `kind`/`confidence` to `/sync/direct-sms`, and the server tags from `kind`. Before this, the real-time path tagged from the merchant name alone, because the SMS text never leaves the phone. That is why phase 1's body-based tag fixes did not reach real-time SMS.
- **Rollout:** the worker drops `kind`/`confidence` and resends if an older server rejects them.
- **Logging:** the server logs `kind` and `confidence` for each real-time SMS (no message content). The score now drives the income guard below.
- **Tests:** 73 parity cases, with kind and confidence checked in the TS, backend and Kotlin tests.

**"Needs review" and the income guard (done):**

- Income records have a `status` column (migration `AddIncomeReviewStatus1730000017000`, also added on startup).
- `/sync/direct-sms` stores a credit with confidence < 0.70 (`REVIEW_CONFIDENCE`) as `needs_review`. It is not announced (`ingested: false, needsReview: true`) and moves the balance only by a balance the SMS states. Phones that send no score are treated as before.
- The app leaves `needs_review` rows out of every total (`isExcludedFromBudget`). Home shows a "N payments need a quick look" banner that opens the Needs review sheet, and the transaction's detail screen asks the same question.
- Answers go through the outbox. "Money in" sets `status: 'cleared'` with an income category; the app can never set `needs_review` itself. "Not money in" deletes the row, and the server skips the balance change because the amount was never added.
- "Money in" adds the held amount to the balance, unless the bank stated a balance at or after that SMS (`balance_as_of`), which already includes it. The inbox catch-up now records `balance_as_of` too.
- The inbox catch-up (`/sync/sms-catchup`) applies the same guard: the phone sends `kind`, `confidence` and `templateKey`, low-score credits are held, and held credits never move the balance.

**Template answers (phase 4, first part):**

- `smsTemplateKey(sender, body)` in all three parsers (Kotlin `templateKey`): digits, dates, month names, handles and links are masked, then the sender and wording are hashed (`tpl_` + FNV-1a). Parity is checked with `__fixtures__/sms-template-cases.json`.
- Income rows store `template_key`. "Treat messages like this the same way" (on by default, in the sheet and on the detail screen) sends `rememberTemplate`, and the server saves `finance.sms_template_rules`. The next SMS of that template is dropped ("not money in") or counted without asking ("money in"), on both the real-time and catch-up paths.
- Spends get the same box. Spend rows store `template_key` too; the answers are `money_out` / `not_money_out`, and a "not money out" template is skipped on both paths (a credit answer never touches a spend, nor the other way round). `smsDecision` replaces `smsCreditDecision`.
- A remembered answer also settles the other rows still waiting with the same template and ledger (`sameTemplateAnswers`), so the user isn't asked the same thing twice.
- Settings → Transactions → **Saved answers** lists them (named after the latest payment of that template, decrypted for the user) and removes any one (`GET /sync/sms-template-rules`, `DELETE /sync/sms-template-rule/:key`).
- "Did you pay twice?" prompts need nothing extra: a template marked "not money in" is dropped before any duplicate check, and saying "add it" to a prompt for an unsure credit is the user confirming it is money in.
- Not built yet: the opt-in reports, the admin queue and the KPIs.

**Re-checking older rows (phase 6, first part):**

- Once per `RECHECK_VERSION`, after the startup catch-up, the phone reads 120 days of inbox and re-parses each `income_sms_` row. A row is matched to its SMS by SMS identity, else by time (2 s) plus the amount in the text.
- A row the parser now ignores, reads as money out, or scores below 0.70 is doubted. `autoFixModel.planRecheck` decides what happens to each doubted row; the rest are flagged `needs_review_counted`, with their template key, left out of totals and asked about. "Not money in" takes its amount off the balance (it had been added), and "Money in" leaves the balance alone.
- Spends (`tx_sms_` rows) are re-checked too. A spend is flagged only when the parser no longer reads its SMS as money out (a due reminder, a collect request); a low score alone never hides a spend. "Not money out" deletes it and the server puts the amount back; "Money out" clears it.
- **Automatic fixes** (`RECHECK_VERSION` 2). A doubted row is removed without asking when its template has a saved "not money in / out" answer, or when the parser no longer reads its SMS as a payment at all and the user hasn't linked a person, transfer or goal or added a note. A saved "money in / out" answer leaves the row alone. Rows already waiting whose template has a saved answer get that answer.
- Each removal goes through the outbox as a normal delete (the server adjusts the balance) and is kept on the phone (`sms_autofixed`) for 14 days, inside the server's 30-day purge. Home shows "N entries were removed automatically" until the user opens the Needs review sheet, which lists them under **Fixed automatically** with an **Undo**. Undo re-saves the row as `cleared`: the server brings it back and counts it again.

**Still to do in phase 2:**

- **Loan disbursal SMS** ("disbursed to your A/c") are still ignored. A credited loan is tagged EMI & loans, which still counts as Money in. Leaving loan credits out of income needs a decision on the category.
- **Merchant names** for charges and NACH debits are rough ("NACH for loan 4021XXXX").

### Rollout safety for phase 2

Run the new engine in **shadow mode** for one release: the old engine still writes the rows, the new one runs alongside, and only counts of their disagreements (by kind and reason, no SMS text) are logged. Switch over once disagreements are understood. Keep a remote flag to fall back to the old engine.

---

## 8. Open decisions

1. **What to do with `card_bill_ack` and `loan_repayment_ack`:** ignore them completely (recommended: the bank-side debit already records the money), or record them as a zero-impact note linked to the bank debit.
2. **Credit cards as accounts:** the app has no credit-card account type today. Card spends post to a matched bank or to "Link Bank". Adding card accounts (a liability balance and the due date from statements) is a separate feature. The kinds above are designed to support it later.
3. **Hindi and other-language SMS:** out of scope until the corpus shows a real share of them.

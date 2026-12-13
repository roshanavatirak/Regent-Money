# Self transfers: one movement, two linked sides

## What is wrong today

A self transfer (money moving between two of the user's own accounts) is handled in three
places, each with its own rules, and the result is unlinked or half-linked rows:

| Path | Finds the other side? | Creates it if missing? | Label written |
|---|---|---|---|
| SMS / notification ingest | No: detects "self" (`KIND_SELF`) and only tags it | No | SMS text |
| Global scan / import (`transfer-pairing.ts`) | Yes, inside one upload or by reference | Yes | `From State Bank of India` (bank name, no account number) |
| Tagging in the app (`linkSelfTransfer.ts`) | Yes, on the phone, same amount within 2 days | Yes | `From SBI ••4020` |

Concrete faults behind the screenshots:

1. **The other account is stored as text.** The created side's merchant is `From State Bank of India`.
   The screen shows that text with a generic ⇄ icon. There is no bank logo or account number,
   and when the bank is renamed or has two accounts the text is wrong.
2. **"Select an account" on a linked transfer.** The tag sheet finds the other account by looking
   for a row with the same `transferGroupId` in the phone's lists. The account sheet's refresh
   used to replace the money-in list with a reply that had no `transferGroupId`. The link was
   still on the server, but the phone lost it. (Fixed on 2026-12-08: that refresh now goes through
   the main sync.) The design is still fragile, since it depends on both rows being loaded.
3. **SMS transfers are never linked.** SBI's debit SMS and Bank of Baroda's credit SMS become two
   unrelated rows, so the user re-tags both by hand. When one side was created by the app, the
   other bank's SMS that arrives later is added as a **second** row: income and balance are
   counted twice.
4. **Changes reach one side only.** Editing the amount or date, deleting, or changing the tag
   touches only the row on screen. The other side keeps its old amount, stays tagged
   `self_transfer` with a dangling group, and a side the app created keeps moving the balance.

## The model

A **transfer** is one movement with exactly two **legs**:

- the **out leg**: a row in `finance.transactions`, in the account the money left
- the **in leg**: a row in `finance.income_records`, in the account the money reached

Both legs carry the same `transfer_group_id` and category `self_transfer`. New columns on both tables:

| Column | Meaning |
|---|---|
| `counter_account_id` | The other leg's `bank_profile_id`. Lets any screen show the other bank (logo, name, ••last4) without loading the other row. |
| `transfer_origin` | `observed` (came from SMS, notification, statement, screenshot or the user typing it) or `mirrored` (created by the app because the other side wasn't seen). |

Guarantees enforced by the database, not just the code:

- `UNIQUE (transfer_group_id) WHERE transfer_group_id IS NOT NULL` on each table, so a transfer
  never has two out legs or two in legs.
- Linking runs in one database transaction with both rows locked (`FOR UPDATE`), through
  `updateLedgerRow` (re-encrypts and raises `row_version`), so two requests can't both link
  the same row. This is the same class of race as the encryption-key bug fixed on 2026-12-08.

Merchant/source text is no longer used to describe the other account. A mirrored leg's text is
empty and the screens build the label from `counter_account_id`.

## One linker, used by every path

New module `backend/src/sync/transfers/transfer-linker.ts`. Its matching rules are pure functions with their own tests. They
merge today's `pairTransfers` and `pickOtherSide`, which are then deleted. Every way a row enters
or changes calls it after the row is saved:

- SMS and notification ingest
- Screenshot and statement import, global scan
- Manual entry and outbox upserts (a tag changed to or from `self_transfer`, or the account picked)

### 1. Is this row one side of a transfer?

Yes when any of these holds (strongest first):

- The user tagged it Self transfer, or picked the other account.
- The counterparty is one of the user's own accounts: last 4 digits, UPI ID, or the user's own name
  on a known account.
- The bank wrote it as one ("to self", "own a/c", `KIND_SELF`).
- A learned rule tags that counterparty `self_transfer`.

### 2. Find the other leg

Look in the user's **other** accounts for a row of the opposite kind with the same amount (±₹0.01) that is not already linked to an observed leg. Score each candidate:

| Evidence | Score |
|---|---|
| Same bank reference / UTR | 100 (and allowed up to 7 days apart) |
| Counterparty points at that account (last 4, UPI) | 50 |
| Within 10 minutes | 10 |
| Within 2 days | required unless the reference matches |

Take the highest score and break ties by closest time. Two candidates with the same score mean
it's unclear: link neither and leave the choice to the user (step 4).

### 3. Link, create, or adopt

- **Other leg found** → link both: same group, `self_transfer`, `counter_account_id` on each, `transfer_origin` unchanged.
- **Not found, other account known** → create a **mirrored** leg in that account and move that
  account's balance.
- **Adopt instead of duplicating:** when a new observed row (the other bank's SMS arriving later)
  matches a mirrored leg in the same account, the mirrored leg is upgraded in place. It takes
  the SMS id, reference and exact time and becomes `observed`, and the new row is not inserted.
  The balance already moved when the mirror was made, so nothing is counted twice. The
  ingest duplicate check treats mirrored legs as matches for this reason.

### 4. Other account unknown

Tag the row `self_transfer` with no group. The row and the list show "Link account"; one tap
opens the account picker. No form.

### 5. Keeping both legs true

Applied on the server in the same transaction as the edit itself, for every edit path (outbox, the older edit/delete endpoints, the tag change). Two actions need their own call, `PATCH /sync/transfer` with `{ id, type, action }`: `delete` with `scope: "both" | "this"` (offline: an outbox delete with `payload.transferScope`), and `set_account` with `accountId` ("Link account" / change the other account; it works on an unlinked entry too, which is why it takes the entry id, not a group id):

| User action on one leg | Other leg |
|---|---|
| Change amount or date | Mirrored: follows. Observed: the two no longer match, so unlink and keep both as they are |
| Change the other account | Mirrored leg moves to the new account (balances corrected). Observed: unlink, then link/create in the new account |
| Change tag away from Self transfer | Unlink both. A mirrored leg is deleted (balance restored); an observed one is re-categorised by the category engine |
| Delete | "Delete both sides": both go. "Only this side": the other leg is unlinked. A mirrored leg always goes with it |
| Change the bank account of this leg | `counter_account_id` on the other leg updates |

## Screens

The tag sheet (`TagPaymentModal`) keeps its approved layout; only its data is fixed. The other
three screens get self-transfer layouts built from existing parts (`TransactionDetailScreen`
hero band, `metaChip`, `group` rows, `BankIcon`). The canvas shows each one.

1. **Transfer detail**
   - The title is "Self transfer" and the route reads `[SBI logo] SBI ••4020 → [BoB logo] BoB ••6002`. This side's account chip keeps its chevron for changing the account.
   - A new **Other side** row shows the other bank's logo, account, amount and date, and opens that entry.
   - The note is empty by default; the "Always tag From … as Self transfer" toggle is hidden for transfers.
2. **Tag sheet (approved layout, unchanged)**
   - "Came from / Moved to" opens with the linked account already picked, read from `counter_account_id`, so it never says "Select an account" for a linked transfer.
   - The line under it says "Already connected."
   - On money in, the line under the title says "Received from" instead of "Paid to".
3. **Account list rows**
   - A transfer row shows the **other** bank's logo with a small transfer badge, and `To BoB ••6002` / `From SBI ••4020`.
   - A transfer that isn't linked shows a "Link account" chip.
4. **Delete**
   - A sheet showing the route, with "Delete both sides", "Only this side" and "Cancel".

## Delivery

1. **Server model and linker**: migration with the two columns and the unique indexes, `transfer-linker.ts` with pure matching tests, then wire it into each ingest path. Ship behind `TRANSFER_LINKER=on`.
2. **Lifecycle**: the other side follows every edit (behind `TRANSFER_LINKER=on`); `PATCH /sync/transfer` and the outbox `transferScope` for delete and choosing the account. The detail screen's edit and delete use them in step 4.
3. **Backfill job** (`npm run build`, then `npm run repair:transfers` for a dry run and `npm run repair:transfers -- --apply`; logs counts and row ids only; creates the unique indexes at the end when no group has two rows in one table):
   - Set `counter_account_id` on existing groups.
   - Mark created legs `mirrored`. Today's created legs are identifiable: source/merchant matching `From …` / `To …` with `tx_manual_`/`inc_manual_` or global-scan ids.
   - Run the linker over unlinked `self_transfer` rows from the last 90 days.
   - Merge mirrored legs that already have a duplicate observed row (the double-count case).
4. **Phone screens**: detail route and Other side row, tag sheet data fix, list rows, delete sheet. Delete `linkSelfTransfer.ts` matching; the phone only previews using the server's rules. The picked account travels with the edit as `payload.transferAccountId` (outbox, works offline); the server links or adds the other side after the edit commits. The cash wallet is still paired on the phone.
5. **Health**: Data Health counts of unlinked transfers and adoptions per day, so a rise shows up. `GET /health/data` → `transfers.days` (linked, mirrored, adopted, ambiguous, unpaired, failed per Indian day, kept 14 days in memory) and `transfers.unlinkedLast30Days` (database count, read at most every 10 minutes). A day whose ambiguous + unpaired + failed reach 20 and 3× the usual day raises one `transfer_rise` alert.

## Tests

- Matching: reference wins over time; two equal candidates → no link; already-linked observed leg never taken; 2-day window edge; cash wallet.
- Adoption: mirror then SMS → one row, balance moved once.
- Concurrency: two ingests linking the same row → one link (unique index + lock).
- Lifecycle: each row of the table in step 5, balances checked on both accounts.
- Backfill: dry run on a copy reports, real run is idempotent (second run changes nothing).

## Not in this plan

- Credit card bill payments (`card_bill_payment`) stay separate until cards are accounts.
- ATM to Cash keeps using `cash-wallet-topups.ts`; it adopts the same `counter_account_id` so its row shows the Cash wallet.

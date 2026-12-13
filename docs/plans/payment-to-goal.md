# Payment → Goal (tag a payment into a goal)

## What the user gets

One payment can carry **two tags**:

1. Its normal tag (Food, Salary, Self transfer, any custom tag). Nothing about this changes.
2. An optional **goal link**: "this money went into my Freedom Stash", or "this money came out of it".

The goal link is offered **only when the payment's account is the "Kept in" account of at least one goal** (`Goal.linkedBankId`). No goal on that account → nothing new appears on the tag sheet.

When the payment is saved with a goal link:

- the goal's **Saved** amount goes up (money in) or down (money out) by the payment amount, or the part the user chose,
- a row appears in the goal's **History** showing the payment's tag icon, payee and date; tapping it opens the payment,
- the payment's detail screen shows a "Goal" row with the goal name.

## Rules

| Payment | Account has a goal? | What the sheet shows |
|---|---|---|
| Money in (any tag, incl. Self transfer in) | Yes | Goal pill(s), adding |
| Money out, tag = Self transfer, *Moved to* = a goal account | Yes (destination) | Goal pill(s) for the destination account, adding |
| Any other money out of a goal account | Yes, and the goal has money saved | Goal pill(s), taking out (red amount) |
| Any payment | No | Nothing new |

- One pill per goal kept in the account; off by default; picking one unpicks the others.
- **Amount**: the whole payment by default; tap the amount to change it. Never more than the payment.
- **Take out** is never more than the goal's Saved amount (default: the smaller of the two). Goals with nothing saved are not offered.
- A payment links to **one goal only**. A self transfer between two goal accounts only offers adding to the destination's goal in v1.
- The link lives on the payment that was tagged (for a self transfer, the side the user tagged). Deleting either side of a linked transfer removes it.

## Lifecycle (keeps goal and payment in step)

| Event on the payment | Effect on the goal |
|---|---|
| Saved with a goal picked | `save` (in) or `withdraw` (out) entry added, `sourceTxnId` = payment id |
| Goal switched off / another goal picked | old entry removed, new one added |
| Amount lowered | entry amount lowered to match |
| Payment deleted (any path that goes through the outbox delete op) | entry removed, on the server and on this phone |
| Entry removed from goal History ("Remove from goal") | entry removed; the payment keeps its tag |
| Goal deleted | its entries go with it; the payments keep their tags |
| Goal's "Kept in" changed | existing entries stay; new payments follow the new account |

## How it's built

**One source of truth: the goal's entries.** No column on transactions or income records; a payment's link is found by looking for its id in `entries[].sourceTxnId`.

### Backend
- `goal_history`: `source_txn_id`, `source_kind` (migration `1730000021000-AddGoalPaymentLinks`, also added on startup), index on `(user_id, source_txn_id)`.
- `src/sync/goal-link.ts` (+ spec): body check and pure entry maths.
- `PUT /sync/goal-link` `{ txnId, kind, goalId | null, amount, type, entryId, at, note }` → `SyncService.linkPaymentToGoal`: removes whatever this payment put in any goal, then adds the new entry (same id as the phone's). Refuses taking out more than is saved.
- Outbox upserts may carry `payload.goalLink` (same fields): applied in the same transaction as the payment, so a payment saved offline and its goal entry arrive together. A link the goal can't take is skipped; the payment still saves.
- Outbox delete of a payment removes its goal entries in the same transaction.

### App
- `SavingsEntry` gains `sourceTxnId`, `sourceKind`.
- `src/features/goals/goalLink.ts` (+ test): which account and direction the sheet offers, pills, default amount, `applyPaymentLink` (used by the store's `linkPayment`).
- `goalService.linkPayment(txnId, kind, link | null)`: store at once, then `PUT /sync/goal-link`.
- `TagPaymentModal`: optional `goal` prop (`goals`, `ownAccountId`, `amount`, `initial`); `TagExtra.goal` returns the pick (or null). Goal pill design: canvas "Option A".
- Wired: `TransactionDetailScreen` (edit; also a green/red "+₹30,000 to Freedom Stash" line under Category), `ManualTransactionScreen` and `VoiceReview` (new payment; the link rides in the outbox payload, via `addTransaction` for voice), `NeedsReviewSheet` (money in, via the outbox payload).
- Batch imports (`ReviewTransactionsModal` for statements and missed SMS, `GlobalReviewModal` for global scans): the server gives the rows their ids, so after the import's sync `goalService.linkImported` finds each tagged line's saved row (same account and amount, closest in time within two days, not already linked) and links it. Needs a connection, like the import itself.
- Goals kept in one account can't hold more than its balance (same rule as Add money). Adding is capped at what's free (balance once the payment is in, minus what its goals hold, not counting this payment's own entry); a goal with nothing free can't be picked and the sheet says "Only ₹X free for goals in BoB". The server checks the same thing and refuses a link that goes over.
- Every pick is checked again on save (`validGoalLink`): if the account, type or tag changed after tagging, the link is dropped; the amount is capped at the payment (and, taking out, at what's saved).
- `deleteTransaction` (addTransaction.ts) also drops the goal entry on this phone.
- `GoalDetailModal`: linked History rows show the payment's tag icon, payee and "Salary · 10 Dec"; their sheet has "Open payment" and "Remove from goal".

### Not done yet
- Restoring a deleted payment doesn't bring its goal entry back.
- Another phone keeps its own copy of a goal's entries until the goal is opened (existing behaviour: the phone's history wins over a pull).

## Decided

- **Money out from a goal account** offers "Take out of goal" in v1 (decided 2026-12-10).
- **Design**: Option A, the goal pill (decided 2026-12-10).

## Open questions

1. **Auto-suggest**: when a new SMS credit lands in a goal account, pre-switch the goal pill on in Needs review? Left off for v1.

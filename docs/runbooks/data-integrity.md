# Runbook: users see ₹0, "Unknown merchant", or missing spending

Background: incident of 30 Nov 2026. A backend without `FIELD_MASTER_KEY` sent rows it could not
decrypt as ₹0, and phones saved them over good data. Since then the server refuses to start
without its key, refuses to answer with unreadable rows, and phones refuse replies that fail
their manifest or guard rails. This runbook is for when something still goes wrong.

## 1. Confirm (2 minutes)

| Check | Healthy | Problem |
| --- | --- | --- |
| `GET /health/ready` | `200 {"status":"ready"}` | `503` → the crypto check failed: go to step 2 |
| `GET /health/data` | `{"status":"clean"}` | a `problems` list: note each `kind` and `count` |
| Server log | no `[DATA-ALERT]` lines | `[DATA-ALERT] <kind> user=<id>: …` |
| Alert channel (`ALERT_WEBHOOK_URL`) | quiet | "Regent Money data alert: …" |

| `kind` | Means | Go to |
| --- | --- | --- |
| `sync_refused` | a user's key would not load; their syncs get 503 | step 2 |
| `decrypt_failure` | individual rows can't be read; they are left out, phones keep their copy | step 3 |
| `amountless_row` | a row has no amount at all; left out | step 3 |
| `phone_rejected_sync` | a phone refused a reply (manifest or guard rail) | step 4 |
| `canary_failed` | the test account's own sync failed its checks | step 2, then 4 |

## 2. Server-wide: keys or config

1. Run `npm run check:deploy` on the server (in `backend/`). It names what's wrong:
   missing setting, database unreachable, or "stored user keys do NOT unlock".
2. Fix the setting in the secret store (never hand-edit on the box), restart, and wait for
   `/health/ready` to return 200.
3. Users need do nothing: their phones kept their data. The next sync (pull-to-refresh, or within
   a minute of opening the app) restores everything.

Do not "fix" a key error by generating a new `FIELD_MASTER_KEY`: every stored user key is
wrapped with the old one, and a new one makes all data unreadable.

## 3. A few rows unreadable

1. Note the row ids from the `[DATA-ALERT]` lines (ids only, no amounts are logged).
2. Check them read-only: does `enc_amount` exist, does the user's key version exist in
   `core.user_keys`, has `row_version` changed without re-encryption (see the trigger in
   migration 1730000001000)?
3. The rows stay out of replies and phones keep their own copy, so there is no user-facing
   damage while you investigate. Never repair by writing plaintext or 0.

## 4. Phones refusing replies

`phone_rejected_sync` with `manifest` means the reply didn't match its own proof (a server bug or
a proxy cutting replies). With `guard_rail` it means a reply would have removed or zeroed more
than 5% of a user's rows without deletes. Both are server-side bugs: find what changed in the
last deploy, roll back if it started with a release, and add a test for the case.

## 5. Orphan rows on deleted accounts

`npm run repair:orphan-rows` (dry run) lists rows still attached to a deleted duplicate account.
`npm run repair:orphan-rows -- --apply` moves them, re-encrypting each row under its next version.
Run the dry run first and keep its output with the change record.

## 6. Migrations checklist (state on 30 Nov)

The schema was built by the server's startup code, so TypeORM's `migrations` table was empty.
`npm run db:mark-migrations` checks each migration's tables, columns, indexes and triggers and
records only those fully present: 15 of 16 are recorded.

Still open: **1730000001000, the row_version guard** (triggers that refuse any update that
doesn't raise `row_version` by exactly 1). Install it only after every backend using this
database, Render included, runs code with `SyncService.updateLedgerRow`:

1. Deploy the backend to Render.
2. `npm run db:install-row-version-guard` (rehearses in a rolled-back transaction).
3. `npm run db:install-row-version-guard -- --apply --new-code-deployed`.

Until then, do not run `npm run migration:run`: it would install the guard early.

## 7. Recovery from backup

Supabase point-in-time recovery restores the database to a moment before the damage. Restore into
a new project first, compare row counts for the affected users, then switch. Phones keep their
last good copy (`syncSnapshot.previous()` on the phone) and re-sync once the server is right.

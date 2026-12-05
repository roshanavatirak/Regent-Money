# Maintenance mode

One switch that blocks the app for everyone except admins, with a clear "under maintenance"
screen, for when high traffic or a broken feature makes the app unsafe to use.

Design: canvas row "Maintenance mode (for review)", boards M1 to M6.

## The switches

Maintenance is on when **either** is on:

| Switch | Where | Speed | Use it when |
| --- | --- | --- | --- |
| Admin switch | Admin → Settings → App status (M3) | Instant | Normal case |
| `MAINTENANCE_MODE=1` | Render environment | A few minutes (Render restarts) | The admin console itself is broken |

The admin switch also holds the message and the optional "Back by" time shown to users.
`MAINTENANCE_MESSAGE` and `MAINTENANCE_UNTIL` env values are used when only the env switch is on.

## Backend

1. **Storage.** New table `core.app_settings (key text primary key, value jsonb, updated_at,
   updated_by)` with one row `maintenance = { on, message, until, changedAt, changedBy }`.
   Migration in `backend/src/migrations/`.
2. **`MaintenanceService`** (new `backend/src/maintenance/`): reads the row, cached in memory for
   10 seconds so the check costs nothing under high traffic; merges in the env switch.
3. **Global guard / middleware** (registered in `app.module.ts`), runs before everything else.
   When on, it answers `503` with
   `{ "code": "MAINTENANCE", "message": "...", "until": "2026-12-05T11:00:00Z", "retryAfter": 60 }`
   and a `Retry-After: 60` header. Let through:
   - `GET /health*`, `GET /app/version-check`, `GET /app/status`
   - `POST /auth/login`, `/auth/google`, `/auth/refresh` (so an admin can sign in), but a
     non-admin who signs in gets the 503 right after
   - any request whose token belongs to an admin (`role === 'admin'`)
4. **`GET /app/status`** (public, no auth): `{ maintenance: { on, message, until } }`. Cheap,
   cached, never touches the database when cached.
5. **Admin API:** `GET /admin/maintenance`, `PUT /admin/maintenance { on, message, until,
   notify }`. Writes the admin audit log. With `notify`, sends the existing "Service notice"
   broadcast push to everyone.
6. **Background ingest** (bank SMS and payment-notification workers) already retries on any 5xx
   (`NotificationSyncWorker.kt`, the SMS worker), so payments wait on the phone and arrive once
   maintenance ends. Nothing is lost.
7. Tests: guard lets health, status and admins through, blocks everyone else; env switch alone
   turns it on; cache expires.

## App

1. **Store:** `maintenance: { on, message, until } | null` in `src/store`.
2. **Detect it two ways:**
   - `apiFetch` (`src/services/apiClient.ts`) and the raw `fetch` calls in `authService` and
     `syncService`: a `503` with `code: "MAINTENANCE"` sets the store.
   - `GET /app/status` on launch, on return to the foreground, and every 30 seconds while the
     maintenance screen is up.
3. **`MaintenanceScreen`** (M1, M2), rendered in `src/navigation/index.tsx` above the whole
   navigator (like the update modal), so nothing underneath can be used. Light app theme,
   left-aligned: icon tile, "Scheduled maintenance" label, large "We'll be right back."
   headline, one line, and a dark green panel at the bottom with "Expected back" and the time
   in large lime type ("Back soon" when no time is set). No buttons and no loader; it refreshes
   quietly. When maintenance ends the panel turns lime ("Back online"), the headline reads
   "We're back.", and after about a second the person is where they were and a sync runs.
4. **Offline is not maintenance.** A network error never shows M1; only the 503 code or the
   status answer does.
5. **Admins** (`admin` and `superadmin`) never get M1. They already open straight into the Admin
   Console, not the user home, so the banner (M6) goes at the top of the Admin Console
   dashboard, with "Manage" opening App status. Normal users never see the banner.
6. **Admin screen** `AdminMaintenanceScreen` (M3 to M5) linked from `AdminSettingsTab`, with the
   confirm dialog (M4) and "Preview the screen".
7. Background JS jobs (catch-up sync, peer sync) skip their run while maintenance is on.

## Rollout

1. Deploy the backend first (switch off). Nothing changes for users.
2. Release the app with the screen. **Only app versions with this feature show M1**; older
   versions just see their usual "couldn't connect" errors. So it must ship before it's needed.
3. Test on a phone: turn on, check M1 within a minute, check an admin still gets in, turn off.

## Phase 2: when the server is completely down

If the server can't answer at all, the app can't learn that maintenance is on. Add a small
`status.json` on raodevstudios.in (static hosting, separate from Render). The app reads it only
when the server doesn't answer, and shows M1 if it says `on`. Updating it is a manual file edit.

## Effort

Backend about half a day (table, service, guard, endpoints, tests). App about a day (store,
detection, screen, admin screen, banner). Plus a release.

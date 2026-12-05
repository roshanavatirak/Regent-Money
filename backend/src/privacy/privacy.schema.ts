/**
 * Tables for the DPDP Act 2023 duties. Every statement is safe to run repeatedly
 * (PrivacyCoreModule runs them on start; migration 1730000018000 records them).
 *
 *  - core.consent_events      every "I agree" and every withdrawal, with the exact versions shown
 *  - core.data_rights_requests requests to access, correct, erase, nominate, or complain
 *  - core.data_nominees        the person a user names to act for them (name and contact encrypted)
 *  - core.security_events      sign-ins, consent and account changes; kept one year (Rule 6),
 *                              with no raw email or IP address (keyed hashes only)
 *  - core.breach_incidents     personal data breaches and when users and the Board were told (Rule 7)
 */
export const PRIVACY_SCHEMA_SQL: string[] = [
  `ALTER TABLE core.users ADD COLUMN IF NOT EXISTS terms_version TEXT`,
  `ALTER TABLE core.users ADD COLUMN IF NOT EXISTS privacy_version TEXT`,
  `ALTER TABLE core.users ADD COLUMN IF NOT EXISTS age_confirmed_at BIGINT`,

  `CREATE TABLE IF NOT EXISTS core.consent_events (
     id               TEXT PRIMARY KEY,
     user_id          TEXT NOT NULL,
     action           TEXT NOT NULL CHECK (action IN ('accept', 'withdraw')),
     terms_version    TEXT,
     privacy_version  TEXT,
     age_confirmed    BOOLEAN NOT NULL DEFAULT FALSE,
     source           TEXT NOT NULL,
     app_version      TEXT,
     created_at       BIGINT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_consent_events_user ON core.consent_events (user_id, created_at)`,
  // The language the notice was shown in (DPDP Act s.5(3): English or an Eighth Schedule language)
  `ALTER TABLE core.consent_events ADD COLUMN IF NOT EXISTS language TEXT`,

  `CREATE TABLE IF NOT EXISTS core.data_rights_requests (
     id           TEXT PRIMARY KEY,
     user_id      TEXT NOT NULL,
     kind         TEXT NOT NULL CHECK (kind IN ('summary', 'correction', 'erasure', 'nominee', 'grievance', 'withdraw_consent', 'other')),
     details      TEXT,
     status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'rejected')),
     response     TEXT,
     created_at   BIGINT NOT NULL,
     due_at       BIGINT NOT NULL,
     resolved_at  BIGINT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_rights_requests_user ON core.data_rights_requests (user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_rights_requests_status ON core.data_rights_requests (status, due_at)`,

  `CREATE TABLE IF NOT EXISTS core.data_nominees (
     user_id     TEXT PRIMARY KEY,
     name_enc    BYTEA NOT NULL,
     contact_enc BYTEA NOT NULL,
     relation    TEXT,
     created_at  BIGINT NOT NULL,
     updated_at  BIGINT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS core.security_events (
     id          BIGSERIAL PRIMARY KEY,
     user_id     TEXT,
     email_hmac  TEXT,
     event       TEXT NOT NULL,
     ok          BOOLEAN NOT NULL,
     status      INT,
     ip_hmac     TEXT,
     user_agent  TEXT,
     created_at  BIGINT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_security_events_created ON core.security_events (created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_security_events_user ON core.security_events (user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_security_events_email ON core.security_events (email_hmac, created_at)`,

  `CREATE TABLE IF NOT EXISTS core.breach_incidents (
     id                 TEXT PRIMARY KEY,
     title              TEXT NOT NULL,
     what_happened      TEXT NOT NULL,
     data_affected      TEXT NOT NULL,
     occurred_at        TEXT,
     consequences       TEXT,
     measures_taken     TEXT NOT NULL,
     user_actions       TEXT NOT NULL,
     scope              TEXT NOT NULL CHECK (scope IN ('all', 'listed')),
     user_ids           TEXT,
     status             TEXT NOT NULL DEFAULT 'notifying' CHECK (status IN ('notifying', 'notified', 'failed')),
     users_notified     INT NOT NULL DEFAULT 0,
     users_failed       INT NOT NULL DEFAULT 0,
     board_reported_at  BIGINT,
     board_report_ref   TEXT,
     created_by         TEXT NOT NULL,
     created_at         BIGINT NOT NULL,
     finished_at        BIGINT
   )`,
];

/** Kept one year, as Rule 6(1)(e) of the DPDP Rules 2025 asks for logs. */
export const SECURITY_LOG_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

/** The Act gives Data Fiduciaries up to 90 days for grievances; we promise 24 to 48 hours, so a
 *  request is due 48 hours after it's made. */
export const RIGHTS_REQUEST_DUE_MS = 48 * 60 * 60 * 1000;

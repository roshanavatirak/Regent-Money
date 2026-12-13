/** Tables and columns for the migration and the startup check (kept in one place). */
export const EMAIL_READING_SCHEMA: string[] = [
  `ALTER TABLE finance.transactions ADD COLUMN IF NOT EXISTS email_id TEXT`,
  `ALTER TABLE finance.income_records ADD COLUMN IF NOT EXISTS email_id TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_user_email_id
     ON finance.transactions (user_id, email_id) WHERE email_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_income_records_user_email_id
     ON finance.income_records (user_id, email_id) WHERE email_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS core.mailbox_connections (
     id TEXT PRIMARY KEY,
     user_id UUID NOT NULL,
     provider VARCHAR(16) NOT NULL,
     enc_address BYTEA,
     forward_token TEXT UNIQUE,
     forward_verified_at BIGINT,
     history_days SMALLINT NOT NULL DEFAULT 0,
     connected_at BIGINT NOT NULL,
     last_synced_at BIGINT,
     last_error VARCHAR(40),
     status VARCHAR(16) NOT NULL DEFAULT 'active',
     updated_at BIGINT NOT NULL,
     is_deleted BOOLEAN NOT NULL DEFAULT FALSE
   )`,
  `CREATE INDEX IF NOT EXISTS idx_mailbox_connections_user ON core.mailbox_connections (user_id)`,
  `CREATE TABLE IF NOT EXISTS core.mailbox_account_links (
     mailbox_id TEXT NOT NULL,
     bank_profile_id TEXT NOT NULL,
     user_id UUID NOT NULL,
     PRIMARY KEY (mailbox_id, bank_profile_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_mailbox_account_links_user ON core.mailbox_account_links (user_id)`,
];

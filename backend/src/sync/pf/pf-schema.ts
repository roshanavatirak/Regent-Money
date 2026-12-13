/**
 * PF account tables (docs/plans/pf-account.md), for the migration and the startup check.
 *
 * The PF account itself is a core.bank_profiles row (`pf_<userId>`, account_type 'PF'), so net
 * worth and the account list see it like the cash wallet. These tables hold what only PF has.
 * Amounts and settings are encrypted per user (FieldCipherService.encryptText); the server
 * never stores the full PF number (UAN), only its last 4 digits.
 */
export const PF_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS wealth.pf_details (
     bank_profile_id TEXT PRIMARY KEY,
     user_id UUID NOT NULL,
     uan_last4 VARCHAR(4),
     enc_settings BYTEA,
     created_at BIGINT NOT NULL,
     updated_at BIGINT NOT NULL
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_pf_details_user ON wealth.pf_details (user_id)`,
  `CREATE TABLE IF NOT EXISTS wealth.pf_entries (
     id TEXT PRIMARY KEY,
     user_id UUID NOT NULL,
     bank_profile_id TEXT NOT NULL,
     kind VARCHAR(16) NOT NULL,
     due_month VARCHAR(7),
     posted_at BIGINT NOT NULL,
     source VARCHAR(12) NOT NULL DEFAULT 'manual',
     enc_data BYTEA NOT NULL,
     updated_at BIGINT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_pf_entries_user ON wealth.pf_entries (user_id, bank_profile_id)`,
  // One contribution per month: saving a month again replaces it
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_pf_entries_month
     ON wealth.pf_entries (user_id, bank_profile_id, due_month) WHERE kind = 'contribution'`,
];

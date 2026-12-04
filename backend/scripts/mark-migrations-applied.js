#!/usr/bin/env node
// Brings TypeORM's migrations checklist in line with the database. The schema was built by the
// server's own startup code, so the `migrations` table listed nothing as done, and
// `migration:run` would have re-run all of them (including 1730000001000, which drops and
// recreates the row_version triggers). For each migration this checks that what it creates
// really exists, and records ONLY those as applied. Nothing else in the database changes.
//
//   node scripts/mark-migrations-applied.js            dry run: show what would be recorded
//   node scripts/mark-migrations-applied.js --apply    record them

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const { Client } = require(path.join(root, 'node_modules', 'pg'));
const APPLY = process.argv.includes('--apply');

const T = (name) => ({ kind: 'table', name });
const C = (table, column) => ({ kind: 'column', table, column });
const I = (name) => ({ kind: 'index', name });
const TR = (name) => ({ kind: 'trigger', name });
const F = (name) => ({ kind: 'function', name });

// What each migration creates (from its up()).
const MIGRATIONS = [
  ['CreateAppliedOps1730000000000', [T('finance.applied_ops'), I('idx_applied_ops_applied_at')]],
  ['AddEncryptionAtRestShadowColumns1730000001000', [
    T('core.user_keys'), I('uq_user_keys_active'),
    C('finance.transactions', 'enc_amount'), C('finance.transactions', 'enc_merchant'), C('finance.transactions', 'enc_note'),
    C('finance.transactions', 'merchant_idx'), C('finance.transactions', 'row_version'),
    C('finance.income_records', 'enc_amount'), C('finance.income_records', 'enc_source'), C('finance.income_records', 'enc_note'),
    C('finance.income_records', 'source_idx'), C('finance.income_records', 'row_version'),
    F('enforce_row_version_rules'), TR('trg_transactions_row_version'), TR('trg_income_records_row_version'),
  ]],
  ['AddSmsIdentityColumns1730000002000', [
    C('finance.income_records', 'sms_id'), C('finance.income_records', 'content_id'), C('finance.transactions', 'content_id'),
    I('idx_income_records_user_sms_id'), I('idx_income_records_user_content_id'), I('idx_transactions_user_content_id'),
  ]],
  ['CreateErasedRows1730000003000', [T('finance.erased_rows'), I('idx_erased_rows_user')]],
  ['CreateFeedbackTable1730000004000', [T('core.feedback'), I('idx_feedback_user_id')]],
  ['CreateChatThreads1730000005000', [T('core.chat_threads'), I('idx_chat_threads_user')]],
  ['CreateRefreshTokens1730000006000', [T('core.refresh_tokens'), I('idx_refresh_tokens_hash')]],
  ['AddServerChangedAt1730000007000', [
    F('stamp_server_changed_at'),
    C('finance.transactions', 'server_changed_at'), C('finance.income_records', 'server_changed_at'),
    TR('trg_transactions_server_changed'), TR('trg_income_records_server_changed'),
  ]],
  ['CreateHomeCards1730000008000', [T('core.home_card_draft'), T('core.home_card_releases')]],
  ['AddCashWalletTopups1730000009000', [C('core.bank_profiles', 'cash_tracking_since'), T('finance.cash_wallet_topups')]],
  ['CreateAttribution1730000010000', [T('core.tracking_links'), T('core.link_clicks'), T('core.install_attributions')]],
  ['AddUserSalaryDay1730000011000', [C('core.users', 'salary_day'), C('core.users', 'pay_schedule'), C('core.users', 'money_cycle_data')]],
  ['CreatePeerLedgers1730000012000', [T('core.peer_ledgers')]],
  ['AddCounterparty1730000013000', [
    C('finance.transactions', 'enc_counterparty'), C('finance.transactions', 'counterparty_id'),
    C('finance.income_records', 'enc_counterparty'), C('finance.income_records', 'counterparty_id'),
    I('idx_transactions_user_counterparty'), I('idx_income_records_user_counterparty'),
  ]],
  ['AddGlobalScan1730000014000', [
    C('finance.transactions', 'transfer_group_id'), C('finance.income_records', 'transfer_group_id'),
    I('idx_transactions_user_transfer_group'), I('idx_income_records_user_transfer_group'), T('finance.scan_account_rules'),
  ]],
  ['UniqueLiveBankAccount1730000015000', [I('uq_bank_profiles_live_account')]],
];

async function exists(db, c) {
  const split = (q) => q.split('.');
  let r;
  if (c.kind === 'table') {
    const [s, t] = split(c.name);
    r = await db.query(`SELECT 1 FROM information_schema.tables WHERE table_schema=$1 AND table_name=$2`, [s, t]);
  } else if (c.kind === 'column') {
    const [s, t] = split(c.table);
    r = await db.query(`SELECT 1 FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 AND column_name=$3`, [s, t, c.column]);
  } else if (c.kind === 'index') {
    r = await db.query(`SELECT 1 FROM pg_indexes WHERE indexname=$1`, [c.name]);
  } else if (c.kind === 'trigger') {
    r = await db.query(`SELECT 1 FROM pg_trigger WHERE tgname=$1 AND NOT tgisinternal`, [c.name]);
  } else {
    r = await db.query(`SELECT 1 FROM pg_proc WHERE proname=$1`, [c.name]);
  }
  return r.rows.length > 0;
}

const describe = (c) => (c.kind === 'column' ? `column ${c.table}.${c.column}` : `${c.kind} ${c.name}`);

async function main() {
  const ca = process.env.SUPABASE_CA_CERT ? process.env.SUPABASE_CA_CERT.replace(/\\n/g, '\n') : undefined;
  const db = new Client({
    connectionString: process.env.DATABASE_URL.replace(/[?&]sslmode=[^&]*/, ''),
    ssl: ca ? { ca } : { rejectUnauthorized: false },
  });
  await db.connect();

  await db.query(`CREATE TABLE IF NOT EXISTS "migrations" ("id" SERIAL PRIMARY KEY, "timestamp" bigint NOT NULL, "name" varchar NOT NULL)`);
  const recorded = new Set((await db.query(`SELECT name FROM "migrations"`)).rows.map((r) => r.name));

  const toRecord = [];
  let missingAny = false;
  for (const [name, checks] of MIGRATIONS) {
    if (recorded.has(name)) {
      console.log(`  already recorded  ${name}`);
      continue;
    }
    const missing = [];
    for (const c of checks) if (!(await exists(db, c))) missing.push(describe(c));
    if (missing.length) {
      missingAny = true;
      console.log(`  NOT recorded      ${name}: missing ${missing.join(', ')}`);
    } else {
      console.log(`  ${APPLY ? 'recording' : 'would record'}       ${name} (all ${checks.length} checks present)`);
      toRecord.push(name);
    }
  }

  if (APPLY && toRecord.length) {
    await db.query('BEGIN');
    for (const name of toRecord) {
      await db.query(`INSERT INTO "migrations" ("timestamp", "name") VALUES ($1, $2)`, [Number(name.slice(-13)), name]);
    }
    await db.query('COMMIT');
  }
  console.log(`${APPLY ? 'Recorded' : 'Would record'} ${toRecord.length} of ${MIGRATIONS.length}${missingAny ? '; some migrations are missing pieces (see above)' : ''}.`);
  await db.end();
  if (missingAny) process.exitCode = 1;
}

main().catch((e) => {
  console.error('error:', e.message);
  process.exit(1);
});

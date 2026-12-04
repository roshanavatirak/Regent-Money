#!/usr/bin/env node
// Installs the row_version guard (migration 1730000001000's function and two triggers) and
// ticks that migration, in one transaction.
//
// RUN ONLY AFTER EVERY BACKEND USING THIS DATABASE RUNS CODE WITH SyncService.updateLedgerRow
// (deployed to Render too). Older code changes category, duplicates and transfer links without
// raising row_version, and the guard refuses those updates.
//
//   node scripts/install-row-version-guard.js                   rehearse only (rolled back)
//   node scripts/install-row-version-guard.js --apply --new-code-deployed   install for real
//
// Undo: DROP TRIGGER trg_transactions_row_version ON finance.transactions;
//       DROP TRIGGER trg_income_records_row_version ON finance.income_records;
//       DELETE FROM "migrations" WHERE name = 'AddEncryptionAtRestShadowColumns1730000001000';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const APPLY = process.argv.includes('--apply');
const CONFIRMED = process.argv.includes('--new-code-deployed');

if (!APPLY) {
  console.log('Rehearsing only (nothing will change). Add --apply --new-code-deployed to install.\n');
  execFileSync(process.execPath, [path.join(__dirname, 'rehearse-row-version-guard.js')], { stdio: 'inherit' });
  process.exit(0);
}
if (!CONFIRMED) {
  console.error('Refusing: add --new-code-deployed once every backend on this database (Render too) runs the new code.');
  process.exit(1);
}

for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const { Client } = require(path.join(root, 'node_modules', 'pg'));
const { GUARD_SQL } = require('./rehearse-row-version-guard');

(async () => {
  const ca = process.env.SUPABASE_CA_CERT ? process.env.SUPABASE_CA_CERT.replace(/\\n/g, '\n') : undefined;
  const db = new Client({
    connectionString: process.env.DATABASE_URL.replace(/[?&]sslmode=[^&]*/, ''),
    ssl: ca ? { ca } : { rejectUnauthorized: false },
  });
  await db.connect();
  await db.query('BEGIN');
  try {
    for (const sql of GUARD_SQL) await db.query(sql);
    await db.query(`CREATE TABLE IF NOT EXISTS "migrations" ("id" SERIAL PRIMARY KEY, "timestamp" bigint NOT NULL, "name" varchar NOT NULL)`);
    const name = 'AddEncryptionAtRestShadowColumns1730000001000';
    const has = await db.query(`SELECT 1 FROM "migrations" WHERE name = $1`, [name]);
    if (has.rows.length === 0) await db.query(`INSERT INTO "migrations" ("timestamp", "name") VALUES ($1, $2)`, [1730000001000, name]);
    await db.query('COMMIT');
    console.log('Guard installed and migration 1730000001000 recorded.');
  } catch (e) {
    await db.query('ROLLBACK');
    console.error('Not installed (rolled back):', e.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
})();

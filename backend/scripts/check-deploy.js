#!/usr/bin/env node
// Deploy gate: run with the TARGET environment's settings before traffic moves to a new
// release. Exits 1 (so the pipeline stops) unless all three pass:
//   1. required settings are present (same rules as the server's boot check)
//   2. the database answers
//   3. a stored user key unlocks with this FIELD_MASTER_KEY (the right key, not just any key)
// Needs a build (`npm run build`). Reads only; prints no secrets.
//
//   npm run check:deploy                 uses backend/.env plus the environment
//   ENV_FILE=/path/to/.env npm run check:deploy

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const envFile = process.env.ENV_FILE || path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const { envProblems } = require(path.join(root, 'dist', 'config', 'env.validation.js'));
const { KmsService } = require(path.join(root, 'dist', 'crypto', 'kms.service.js'));
const { Client } = require(path.join(root, 'node_modules', 'pg'));

const ok = (msg) => console.log(`  ok    ${msg}`);
const fail = (msg) => {
  console.log(`  FAIL  ${msg}`);
  process.exitCode = 1;
};

async function main() {
  console.log(`Deploy check (${fs.existsSync(envFile) ? envFile : 'environment only'})`);

  const problems = envProblems(process.env);
  if (problems.length) {
    problems.forEach(fail);
    return;
  }
  ok('required settings present');

  const ca = process.env.SUPABASE_CA_CERT ? process.env.SUPABASE_CA_CERT.replace(/\\n/g, '\n') : undefined;
  const db = new Client({
    connectionString: process.env.DATABASE_URL.replace(/[?&]sslmode=[^&]*/, ''),
    ssl: ca ? { ca } : process.env.DATABASE_URL.includes('supabase') ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 10_000,
  });
  try {
    await db.connect();
    await db.query('SELECT 1');
    ok('database reachable');
  } catch (e) {
    fail(`database unreachable: ${e.message}`);
    return;
  }

  try {
    const r = await db.query(
      `SELECT user_id, edek, kms_key_arn FROM core.user_keys
        WHERE status IN ('active', 'decrypt_only') AND octet_length(edek) > 0
        ORDER BY created_at ASC LIMIT 1`,
    );
    if (!r.rows[0]) {
      ok('no stored user keys yet (nothing to unlock)');
    } else {
      const dek = await new KmsService().unwrapDek(r.rows[0].user_id, Buffer.from(r.rows[0].edek), r.rows[0].kms_key_arn);
      if (!dek || dek.length !== 32) throw new Error('unwrapped key has the wrong length');
      dek.fill(0);
      ok('stored user keys unlock with this FIELD_MASTER_KEY');
    }
  } catch (e) {
    fail(`stored user keys do NOT unlock (wrong or missing FIELD_MASTER_KEY?): ${e.message}`);
  } finally {
    await db.end().catch(() => undefined);
  }
}

main()
  .catch((e) => fail(e.message))
  .finally(() => console.log(process.exitCode ? 'Deploy check FAILED: do not switch traffic.' : 'Deploy check passed.'));

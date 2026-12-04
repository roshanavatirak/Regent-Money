#!/usr/bin/env node
// Moves transactions and income still attached to a DELETED bank account onto the live account
// with the same user, bank and last 4 digits (incident 30 Nov follow-up).
//
//   node scripts/reattach-orphan-rows.js            dry run: lists what would move (default)
//   node scripts/reattach-orphan-rows.js --apply    moves them
//
// A plain UPDATE is not possible: every change must raise row_version by exactly 1, and
// row_version is part of each encrypted field's binding. So each row is decrypted and
// re-encrypted under the next version with the server's own FieldCipherService (build first:
// `npm run build`), and updated only if nobody changed it meanwhile. Balances are not touched.
// Prints ids and counts only, never amounts or names.

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const { Client } = require(path.join(root, 'node_modules', 'pg'));
const { KmsService } = require(path.join(root, 'dist', 'crypto', 'kms.service.js'));
const { FieldCipherService } = require(path.join(root, 'dist', 'crypto', 'field-cipher.service.js'));

const APPLY = process.argv.includes('--apply');

async function main() {
  const ca = process.env.SUPABASE_CA_CERT ? process.env.SUPABASE_CA_CERT.replace(/\\n/g, '\n') : undefined;
  const db = new Client({
    connectionString: process.env.DATABASE_URL.replace(/[?&]sslmode=[^&]*/, ''),
    ssl: ca ? { ca } : { rejectUnauthorized: false },
  });
  await db.connect();

  // The server's cipher, with a minimal key repository on top of this connection
  const keyRepo = {
    findOne: async ({ where, order }) => {
      const params = [where.userId];
      let sql = `SELECT user_id "userId", key_version "keyVersion", status, edek, kms_key_arn "kmsKeyArn" FROM core.user_keys WHERE user_id = $1`;
      if (where.keyVersion != null) { params.push(where.keyVersion); sql += ` AND key_version = $2`; }
      if (where.status) { params.push(where.status); sql += ` AND status = $${params.length}`; }
      sql += order ? ` ORDER BY key_version DESC` : '';
      const r = await db.query(sql + ' LIMIT 1', params);
      return r.rows[0] || null;
    },
    update: async () => undefined, // never rewrap keys from a maintenance script
    create: () => { throw new Error('refusing to create user keys from a maintenance script'); },
    save: async () => { throw new Error('refusing to save user keys from a maintenance script'); },
  };
  const cipher = new FieldCipherService(keyRepo, new KmsService());

  const orphans = await db.query(`
    WITH live AS (
      SELECT user_id, lower(coalesce(bank_name, '')) bank, account_number_suffix sfx, min(id) id, count(*) n
        FROM core.bank_profiles
       WHERE is_deleted = false AND coalesce(account_number_suffix, '') <> ''
       GROUP BY 1, 2, 3
    )
    SELECT 'transactions' AS ledger, t.id, t.user_id, t.row_version, t.enc_amount, t.enc_merchant AS enc_text, t.enc_note,
           d.id AS from_id, live.id AS to_id, live.n AS live_count
      FROM finance.transactions t
      JOIN core.bank_profiles d ON d.id::text = t.bank_profile_id AND d.is_deleted = true
      JOIN live ON live.user_id = d.user_id AND live.bank = lower(coalesce(d.bank_name, '')) AND live.sfx = d.account_number_suffix
     WHERE t.is_deleted = false
    UNION ALL
    SELECT 'income', i.id, i.user_id, i.row_version, i.enc_amount, i.enc_source, i.enc_note,
           d.id, live.id, live.n
      FROM finance.income_records i
      JOIN core.bank_profiles d ON d.id::text = i.bank_profile_id AND d.is_deleted = true
      JOIN live ON live.user_id = d.user_id AND live.bank = lower(coalesce(d.bank_name, '')) AND live.sfx = d.account_number_suffix
     WHERE i.is_deleted = false`);

  const rows = orphans.rows.filter((r) => Number(r.live_count) === 1);
  const ambiguous = orphans.rows.length - rows.length;
  console.log(`${APPLY ? 'APPLY' : 'DRY RUN'}: ${rows.length} rows on deleted accounts can move; ${ambiguous} skipped (more than one live match)`);

  let moved = 0, failed = 0;
  for (const r of rows) {
    const label = `${r.ledger} ${r.id} (user ${String(r.user_id).slice(0, 8)}…): ${r.from_id} -> ${r.to_id}`;
    if (!APPLY) {
      // Prove the row can be read (and so re-encrypted) without writing anything
      try {
        const ver = BigInt(r.row_version);
        if (r.ledger === 'transactions') {
          await cipher.decryptTransactionFields(r.user_id, { id: r.id, encAmount: r.enc_amount, encMerchant: r.enc_text, encNote: r.enc_note, rowVersion: ver });
        } else {
          await cipher.decryptIncomeFields(r.user_id, { id: r.id, encAmount: r.enc_amount, encSource: r.enc_text, encNote: r.enc_note, rowVersion: ver });
        }
        console.log(`  would move ${label} (readable)`);
      } catch (e) {
        failed++;
        console.log(`  CANNOT move ${label}: not readable (${e.message})`);
      }
      continue;
    }
    try {
      const ver = BigInt(r.row_version);
      if (r.ledger === 'transactions') {
        const dec = await cipher.decryptTransactionFields(r.user_id, { id: r.id, encAmount: r.enc_amount, encMerchant: r.enc_text, encNote: r.enc_note, rowVersion: ver });
        const enc = await cipher.encryptTransactionFields(r.user_id, r.id, { amount: dec.amount, merchant: dec.merchant, note: dec.note }, ver);
        const res = await db.query(
          `UPDATE finance.transactions SET bank_profile_id = $2, enc_amount = $3, enc_merchant = $4, enc_note = $5, merchant_idx = $6,
                  row_version = $7, updated_at = $8 WHERE id = $1 AND row_version = $9 RETURNING 1`,
          [r.id, r.to_id, enc.encAmount, enc.encMerchant, enc.encNote, enc.merchantIdx, enc.rowVersion.toString(), Date.now(), ver.toString()],
        );
        if (res.rowCount !== 1) throw new Error('row changed meanwhile; run again');
      } else {
        const dec = await cipher.decryptIncomeFields(r.user_id, { id: r.id, encAmount: r.enc_amount, encSource: r.enc_text, encNote: r.enc_note, rowVersion: ver });
        const enc = await cipher.encryptIncomeFields(r.user_id, r.id, { amount: dec.amount, source: dec.source, note: dec.note }, ver);
        const res = await db.query(
          `UPDATE finance.income_records SET bank_profile_id = $2, enc_amount = $3, enc_source = $4, enc_note = $5, source_idx = $6,
                  row_version = $7, updated_at = $8 WHERE id = $1 AND row_version = $9 RETURNING 1`,
          [r.id, r.to_id, enc.encAmount, enc.encSource, enc.encNote, enc.sourceIdx, enc.rowVersion.toString(), Date.now(), ver.toString()],
        );
        if (res.rowCount !== 1) throw new Error('row changed meanwhile; run again');
      }
      moved++;
      console.log(`  moved ${label}`);
    } catch (e) {
      failed++;
      console.log(`  FAILED ${label}: ${e.message}`);
    }
  }
  if (APPLY) console.log(`moved ${moved}, failed ${failed}`);
  await db.end();
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error('error:', e.message);
  process.exit(1);
});

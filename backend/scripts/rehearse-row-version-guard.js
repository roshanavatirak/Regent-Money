#!/usr/bin/env node
// Rehearses installing the row_version guard (migration 1730000001000's trigger) on the real
// database INSIDE ONE TRANSACTION THAT IS ALWAYS ROLLED BACK, so nothing persists:
//   1. installs the guard function and triggers
//   2. checks an update that doesn't raise row_version is refused
//   3. checks a new row that doesn't start at row_version 1 is refused
//   4. runs SyncService.updateLedgerRow's exact re-encrypting UPDATE on a real row, checks the
//      guard accepts it and the row still decrypts under its new version
// Prints ids and pass/fail only. Needs a build (`npm run build`).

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

const GUARD_SQL = [
  `CREATE OR REPLACE FUNCTION finance.enforce_row_version_rules()
   RETURNS TRIGGER AS $$
   BEGIN
     IF TG_OP = 'INSERT' THEN
       IF NEW.row_version != 1 THEN
         RAISE EXCEPTION 'New row must have row_version = 1 (got %)', NEW.row_version;
       END IF;
       RETURN NEW;
     ELSIF TG_OP = 'UPDATE' THEN
       IF NEW.row_version != OLD.row_version + 1 THEN
         RAISE EXCEPTION 'Concurrency violation: row_version must increment by exactly 1 (expected %, got %)',
           OLD.row_version + 1, NEW.row_version;
       END IF;
       RETURN NEW;
     END IF;
     RETURN NEW;
   END;
   $$ LANGUAGE plpgsql`,
  `DROP TRIGGER IF EXISTS trg_transactions_row_version ON finance.transactions`,
  `CREATE TRIGGER trg_transactions_row_version BEFORE INSERT OR UPDATE ON finance.transactions
     FOR EACH ROW EXECUTE FUNCTION finance.enforce_row_version_rules()`,
  `DROP TRIGGER IF EXISTS trg_income_records_row_version ON finance.income_records`,
  `CREATE TRIGGER trg_income_records_row_version BEFORE INSERT OR UPDATE ON finance.income_records
     FOR EACH ROW EXECUTE FUNCTION finance.enforce_row_version_rules()`,
];

let failures = 0;
const pass = (m) => console.log(`  pass  ${m}`);
const fail = (m) => { console.log(`  FAIL  ${m}`); failures++; };

async function expectRefused(db, label, sql, params) {
  await db.query('SAVEPOINT s');
  try {
    await db.query(sql, params);
    fail(`${label}: was allowed`);
  } catch (e) {
    if (/row_version/.test(e.message)) pass(`${label}: refused (${e.message.split('\n')[0]})`);
    else fail(`${label}: failed for another reason: ${e.message}`);
  }
  await db.query('ROLLBACK TO SAVEPOINT s');
}

async function main() {
  const ca = process.env.SUPABASE_CA_CERT ? process.env.SUPABASE_CA_CERT.replace(/\\n/g, '\n') : undefined;
  const db = new Client({
    connectionString: process.env.DATABASE_URL.replace(/[?&]sslmode=[^&]*/, ''),
    ssl: ca ? { ca } : { rejectUnauthorized: false },
  });
  await db.connect();
  await db.query('BEGIN');
  try {
    for (const sql of GUARD_SQL) await db.query(sql);
    pass('guard installed (inside the rehearsal transaction)');

    const [tx] = (await db.query(
      `SELECT id, user_id, row_version, enc_amount, enc_merchant, enc_note, category FROM finance.transactions
        WHERE enc_amount IS NOT NULL AND is_deleted = false ORDER BY updated_at DESC LIMIT 1`,
    )).rows;

    await expectRefused(db, 'update without raising row_version', `UPDATE finance.transactions SET category = category WHERE id = $1`, [tx.id]);
    await expectRefused(db, 'update raising row_version by 2', `UPDATE finance.transactions SET row_version = row_version + 2 WHERE id = $1`, [tx.id]);
    await expectRefused(
      db,
      'new row starting at row_version 2',
      `INSERT INTO finance.transactions (id, user_id, row_version, updated_at, is_deleted) VALUES ('tx_rehearsal_guard', $1, 2, 0, false)`,
      [tx.user_id],
    );

    // updateLedgerRow's exact path: decrypt, re-encrypt under the next version, one UPDATE
    const keyRepo = {
      findOne: async ({ where }) =>
        (await db.query(
          `SELECT user_id "userId", key_version "keyVersion", status, edek, kms_key_arn "kmsKeyArn" FROM core.user_keys WHERE user_id=$1 AND key_version=$2`,
          [where.userId, where.keyVersion],
        )).rows[0] ||
        (await db.query(
          `SELECT user_id "userId", key_version "keyVersion", status, edek, kms_key_arn "kmsKeyArn" FROM core.user_keys WHERE user_id=$1 AND status='active' ORDER BY key_version DESC`,
          [where.userId],
        )).rows[0],
      update: async () => undefined,
    };
    const cipher = new FieldCipherService(keyRepo, new KmsService());
    const ver = BigInt(tx.row_version);
    const d = await cipher.decryptTransactionFields(tx.user_id, { id: tx.id, encAmount: tx.enc_amount, encMerchant: tx.enc_merchant, encNote: tx.enc_note, rowVersion: ver });
    const e = await cipher.encryptTransactionFields(tx.user_id, tx.id, { amount: d.amount, merchant: d.merchant, note: d.note }, ver);
    await db.query('SAVEPOINT s');
    try {
      const res = await db.query(
        `UPDATE finance.transactions SET row_version = $3, updated_at = $4, enc_amount = $6, enc_merchant = $7, enc_note = $8, merchant_idx = $9, category = $10
          WHERE id = $1 AND user_id = $2 AND row_version = $5 RETURNING 1`,
        [tx.id, tx.user_id, e.rowVersion.toString(), Date.now(), ver.toString(), e.encAmount, e.encMerchant, e.encNote, e.merchantIdx, tx.category],
      );
      if (res.rowCount === 1) pass(`helper's re-encrypting update accepted (row ${tx.id}, version ${ver} -> ${e.rowVersion})`);
      else fail('helper update changed no row');
      const [after] = (await db.query(`SELECT row_version, enc_amount, enc_merchant, enc_note FROM finance.transactions WHERE id = $1`, [tx.id])).rows;
      const back = await cipher.decryptTransactionFields(tx.user_id, { id: tx.id, encAmount: after.enc_amount, encMerchant: after.enc_merchant, encNote: after.enc_note, rowVersion: BigInt(after.row_version) });
      if (back.amount === d.amount && back.merchant === d.merchant) pass('row decrypts under its new version, same amount and merchant');
      else fail('row reads back differently after the update');
    } catch (err) {
      fail(`helper update refused: ${err.message}`);
    }
    await db.query('ROLLBACK TO SAVEPOINT s');
  } finally {
    await db.query('ROLLBACK');
    console.log('  (everything above was rolled back; the database is unchanged)');
    await db.end();
  }
  console.log(failures ? `Rehearsal FAILED (${failures})` : 'Rehearsal passed');
  process.exitCode = failures ? 1 : 0;
}

module.exports = { GUARD_SQL };

if (require.main === module) {
  main().catch((e) => {
    console.error('error:', e.message);
    process.exit(1);
  });
}

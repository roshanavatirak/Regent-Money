#!/usr/bin/env node
// Puts self transfers saved before the linker into the new shape (docs/plans/self-transfer-linking.md,
// step 3; what it does is in src/sync/transfers/transfer-backfill.ts).
//
//   npm run build first (this uses the server's compiled code)
//   node scripts/backfill-transfers.js                  dry run: counts what would change (default)
//   node scripts/backfill-transfers.js --apply          changes it
//   node scripts/backfill-transfers.js --user <uuid>    one user only (dry run or --apply)
//
// Every change goes through the server's own row update (row_version + re-encryption), one row
// or one pair per transaction. Running --apply twice changes nothing the second time. When no
// transfer has two sides in one table any more, the unique indexes are created at the end.
// Prints counts and row ids only, never amounts or names.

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
const { updateLedgerRowIn, adjustBankBalanceIn } = require(path.join(root, 'dist', 'sync', 'ledger-row.js'));
const { TransferLinker } = require(path.join(root, 'dist', 'sync', 'transfers', 'transfer-linker.js'));
const { TransferBackfill } = require(path.join(root, 'dist', 'sync', 'transfers', 'transfer-backfill.js'));

const APPLY = process.argv.includes('--apply');
const userArg = process.argv.indexOf('--user');
const ONE_USER = userArg > 0 ? process.argv[userArg + 1] : undefined;

async function main() {
  const ca = process.env.SUPABASE_CA_CERT ? process.env.SUPABASE_CA_CERT.replace(/\\n/g, '\n') : undefined;
  const client = new Client({
    connectionString: process.env.DATABASE_URL.replace(/[?&]sslmode=[^&]*/, ''),
    ssl: ca ? { ca } : { rejectUnauthorized: false },
  });
  await client.connect();

  // One connection, one transaction at a time
  const q = { query: (sql, params) => client.query(sql, params).then((r) => r.rows) };
  let inTx = false;
  const db = {
    ...q,
    transaction: async (run) => {
      if (inTx) throw new Error('nested transaction');
      inTx = true;
      await client.query('BEGIN');
      try {
        const out = await run(q);
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        inTx = false;
      }
    },
  };

  // The server's cipher, with a read-only key repository on top of this connection
  const keyRepo = {
    findOne: async ({ where, order }) => {
      const params = [where.userId];
      let sql = `SELECT user_id "userId", key_version "keyVersion", status, edek, kms_key_arn "kmsKeyArn" FROM core.user_keys WHERE user_id = $1`;
      if (where.keyVersion != null) { params.push(where.keyVersion); sql += ` AND key_version = $2`; }
      if (where.status) { params.push(where.status); sql += ` AND status = $${params.length}`; }
      sql += order ? ` ORDER BY key_version DESC` : '';
      const r = await client.query(sql + ' LIMIT 1', params);
      return r.rows[0] || null;
    },
    update: async () => undefined, // never rewrap keys from a maintenance script
    insert: async () => { throw new Error('refusing to create user keys from a maintenance script'); },
    create: () => { throw new Error('refusing to create user keys from a maintenance script'); },
    save: async () => { throw new Error('refusing to save user keys from a maintenance script'); },
  };
  const cipher = new FieldCipherService(keyRepo, new KmsService());
  const unreadable = () => { throw new Error('row cannot be read'); };
  const quiet = { log: () => undefined, warn: (m) => console.log(`  ${m}`) };
  const linker = new TransferLinker({
    dataSource: db,
    fieldCipher: cipher,
    updateLedgerRowWith: (m, userId, ledger, id, changes) => updateLedgerRowIn(m, cipher, userId, ledger, id, changes, unreadable),
    adjustBankBalance: (m, userId, bankProfileId, delta) => adjustBankBalanceIn(m, userId, bankProfileId, delta),
    logger: quiet,
  });

  console.log(`${APPLY ? 'APPLY' : 'DRY RUN'}${ONE_USER ? ` (user ${ONE_USER.slice(0, 8)}…)` : ''}`);
  const c = await new TransferBackfill({ db, cipher, linker, log: (l) => console.log(l) }).run({ apply: APPLY, userId: ONE_USER });
  const verb = APPLY ? '' : 'would be ';
  console.log(`users with transfers: ${c.users}`);
  console.log(`1. rows ${verb}taken out of a group: ${c.extraInGroup} extra in the same table, ${c.otherSideGone} whose other side is gone`);
  console.log(`2. sides ${verb}filled in: ${c.filledIn} (${c.markedMirrored} marked as added by the app)`);
  console.log(`3. double counts ${verb}merged: ${c.merged}`);
  console.log(`4. unlinked self transfers: ${c.linked} ${verb}linked, ${c.mirroredNew} ${verb}given their other side, ${c.ambiguous} left (two equally likely matches)`);
  console.log(`rows that could not be read (left alone): ${c.unreadable}; failures: ${c.failed}`);
  if (!APPLY) console.log('Step 4 is judged on the rows as they are now, before steps 1 to 3.');

  if (APPLY && !ONE_USER) {
    for (const table of ['transactions', 'income_records']) {
      const dup = await client.query(
        `SELECT 1 FROM finance.${table} WHERE transfer_group_id IS NOT NULL GROUP BY transfer_group_id HAVING COUNT(*) > 1 LIMIT 1`,
      );
      if (dup.rows.length) {
        console.log(`unique index on finance.${table} not created: a transfer still has two sides there (see failures above)`);
        continue;
      }
      await client.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS uq_${table}_transfer_group ON finance.${table} (transfer_group_id) WHERE transfer_group_id IS NOT NULL`,
      );
      console.log(`unique index on finance.${table}: in place`);
    }
  }

  await client.end();
  if (c.failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error('error:', e.message);
  process.exit(1);
});

// Deleting an account must erase everything stored about the person (Privacy policy: "Your account
// and its data are permanently deleted after 7 days"). These checks run without a database, so they
// run in CI: every table the code creates with a user column must be erased or listed below with
// the reason it stays.
jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));

import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { CASCADE_DELETE_TABLES, cloudinaryPublicId, eraseAccountRows, feedbackMediaIds } from './admin.service';

/** Tables with a user column that deletion leaves on purpose. */
const KEPT_ON_PURPOSE: Record<string, string> = {
  'core.users': 'erased by id, last in CASCADE_DELETE_TABLES',
  'core.security_events': 'one-year security log (DPDP Rules, Rule 6), keyed hashes only, purged yearly',
  'finance.erased_rows': 'ids of erased rows only; removed by the daily purge once the account is gone',
  'core.email_recipients': 'user_id is ON DELETE SET NULL; rows keep only the send status',
  'core.admin_audit_logs': 'records the deletion itself, with a keyed hash of the email',
};

const USER_COLUMN = /\b(user_id|owner_user_id|claimed_by)\b/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [full] : [];
  });
}

/** schema.table for every CREATE TABLE in the backend source whose columns include a user column. */
function tablesWithUserColumn(): Set<string> {
  const found = new Set<string>();
  const createTable = /CREATE TABLE(?: IF NOT EXISTS)?\s+"?([a-z_]+)"?\."?([a-z_]+)"?\s*\(/gi;
  for (const file of sourceFiles(join(__dirname, '..'))) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(createTable)) {
      // The column list runs to the end of the statement (the closing backtick or ");").
      const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 2000);
      const end = Math.min(...['`', ');'].map((s) => rest.indexOf(s)).filter((i) => i >= 0));
      const columns = Number.isFinite(end) ? rest.slice(0, end) : rest;
      if (USER_COLUMN.test(columns)) found.add(`${m[1].toLowerCase()}.${m[2].toLowerCase()}`);
    }
  }
  return found;
}

describe('account deletion', () => {
  const erased = new Set(CASCADE_DELETE_TABLES.map((t) => `${t.schema}.${t.table}`));

  it('erases every table that has a user column, or says why it stays', () => {
    const tables = tablesWithUserColumn();
    expect(tables.size).toBeGreaterThan(20); // the scan really found the schema
    const missing = [...tables].filter((t) => !erased.has(t) && !(t in KEPT_ON_PURPOSE)).sort();
    expect(missing).toEqual([]);
  });

  it('includes the runtime tables that were missed before', () => {
    for (const t of ['finance.cash_wallet_topups', 'finance.scan_account_rules', 'finance.sms_template_rules']) {
      expect(erased.has(t)).toBe(true);
    }
  });

  it('erases the user row last', () => {
    const last = CASCADE_DELETE_TABLES[CASCADE_DELETE_TABLES.length - 1];
    expect(`${last.schema}.${last.table}.${last.column}`).toBe('core.users.id');
  });

  it('deletes every table, clears the email log address and returns the screenshots to remove', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const manager = {
      query: jest.fn(async (sql: string, params: unknown[] = []): Promise<unknown[]> => {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT media_public_ids')) {
          return [
            { media_public_ids: ['regent_feedback/a1', 'regent_feedback/a2'], media_urls: ['https://res.cloudinary.com/x/image/upload/v1/regent_feedback/a1.jpg'] },
            { media_public_ids: [], media_urls: ['https://res.cloudinary.com/x/image/upload/v9/regent_feedback/old.png'] },
          ];
        }
        return [];
      }),
    };

    const media = await eraseAccountRows(manager, 'user-1', 'hmac-1');

    expect(media.sort()).toEqual(['regent_feedback/a1', 'regent_feedback/a2', 'regent_feedback/old']);
    // The screenshots are read before the reports are deleted
    const selectAt = calls.findIndex((c) => c.sql.startsWith('SELECT media_public_ids'));
    const feedbackDeleteAt = calls.findIndex((c) => c.sql.includes('DELETE FROM core.feedback'));
    expect(selectAt).toBeGreaterThanOrEqual(0);
    expect(selectAt).toBeLessThan(feedbackDeleteAt);
    for (const t of CASCADE_DELETE_TABLES) {
      expect(calls).toContainEqual({ sql: `DELETE FROM ${t.schema}.${t.table} WHERE ${t.column} = $1`, params: ['user-1'] });
    }
    const emailLog = calls.find((c) => c.sql.includes('core.auth_email_logs'));
    expect(emailLog?.sql).toMatch(/SET email = ''/);
    expect(emailLog?.params).toEqual(['hmac-1']);
  });

  it('skips the email log when there is no email to match', async () => {
    const query = jest.fn(async (_sql: string, _params?: unknown[]) => [] as unknown[]);
    await eraseAccountRows({ query }, 'user-2', null);
    expect(query.mock.calls.some(([sql]) => sql.includes('auth_email_logs'))).toBe(false);
  });
});

describe('cloudinaryPublicId / feedbackMediaIds', () => {
  it('reads the public id from an address', () => {
    expect(cloudinaryPublicId('https://res.cloudinary.com/demo/image/upload/v1712/regent_feedback/abc.jpg')).toBe('regent_feedback/abc');
    expect(cloudinaryPublicId('https://res.cloudinary.com/demo/image/upload/avatars/u1.png')).toBe('avatars/u1');
    expect(cloudinaryPublicId('https://example.com/a.jpg')).toBeNull();
    expect(cloudinaryPublicId(undefined as unknown as string)).toBeNull();
  });

  it('prefers stored ids, falls back to addresses, and drops duplicates and junk', () => {
    expect(
      feedbackMediaIds([
        { media_public_ids: ['a', 'a', ' ', 7], media_urls: [] },
        { media_public_ids: null, media_urls: ['https://res.cloudinary.com/d/image/upload/v2/f/b.webp', 'not a url'] },
        {},
      ]),
    ).toEqual(['a', 'f/b']);
  });
});

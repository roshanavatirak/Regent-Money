import assert from 'node:assert';
import { test, beforeEach } from 'node:test';
import {
  createFailoverFetch,
  isOnServer,
  isPrimaryMarkedDown,
  markPrimaryUp,
  resolveFallbackUrl,
} from './backendFailover.ts';

const PRIMARY = 'https://regentmoney.duckdns.org';
const BACKUP = 'https://regent-money.onrender.com';

const res = (status: number) => ({ status, ok: status >= 200 && status < 300 }) as Response;

function fakeFetch(answers: Record<string, number | 'down'>) {
  const calls: string[] = [];
  const fn = async (input: any) => {
    calls.push(input);
    const origin = Object.keys(answers).find((o) => String(input).startsWith(o));
    const a = origin ? answers[origin] : 200;
    if (a === 'down') throw new TypeError('Network request failed');
    return res(a);
  };
  return { fn, calls };
}

const urls = () => ({ primary: PRIMARY, fallback: BACKUP });

beforeEach(() => markPrimaryUp());

test('resolveFallbackUrl: unset, invalid or same-as-main means no failover', () => {
  assert.strictEqual(resolveFallbackUrl(PRIMARY, undefined), null);
  assert.strictEqual(resolveFallbackUrl(PRIMARY, '  '), null);
  assert.strictEqual(resolveFallbackUrl(PRIMARY, 'not a url'), null);
  assert.strictEqual(resolveFallbackUrl(PRIMARY, PRIMARY + '/'), null);
  assert.strictEqual(resolveFallbackUrl(PRIMARY, BACKUP + '/'), BACKUP);
});

test('isOnServer does not match a longer host name', () => {
  assert.ok(isOnServer(PRIMARY + '/sync', PRIMARY));
  assert.ok(isOnServer(PRIMARY, PRIMARY));
  assert.ok(!isOnServer(PRIMARY + '.evil.com/sync', PRIMARY));
});

test('main server up: request goes only to the main server', async () => {
  const f = fakeFetch({ [PRIMARY]: 200 });
  const r = await createFailoverFetch(f.fn, urls)(PRIMARY + '/sync/delta?x=1');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(f.calls, [PRIMARY + '/sync/delta?x=1']);
  assert.ok(!isPrimaryMarkedDown());
});

test('main server unreachable: same path goes to backup, then backup directly', async () => {
  const f = fakeFetch({ [PRIMARY]: 'down', [BACKUP]: 200 });
  const failover = createFailoverFetch(f.fn, urls);
  const r = await failover(PRIMARY + '/sync/delta?x=1', { method: 'POST', body: '{}' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(f.calls, [PRIMARY + '/sync/delta?x=1', BACKUP + '/sync/delta?x=1']);
  assert.ok(isPrimaryMarkedDown());

  await failover(PRIMARY + '/auth/me');
  assert.strictEqual(f.calls.at(-1), BACKUP + '/auth/me');
  assert.strictEqual(f.calls.length, 3, 'no slow retry of the main server while it is marked down');
});

test('502 / 504 from the main proxy fail over; 503 (AI busy) and 4xx do not', async () => {
  for (const status of [502, 504]) {
    markPrimaryUp();
    const f = fakeFetch({ [PRIMARY]: status, [BACKUP]: 200 });
    const r = await createFailoverFetch(f.fn, urls)(PRIMARY + '/x');
    assert.strictEqual(r.status, 200, `status ${status}`);
  }
  for (const status of [503, 401, 404, 500]) {
    markPrimaryUp();
    const f = fakeFetch({ [PRIMARY]: status, [BACKUP]: 200 });
    const r = await createFailoverFetch(f.fn, urls)(PRIMARY + '/x');
    assert.strictEqual(r.status, status, `status ${status}`);
    assert.strictEqual(f.calls.length, 1);
  }
});

test('a request the caller cancelled is not treated as an outage', async () => {
  const f = fakeFetch({ [PRIMARY]: 'down', [BACKUP]: 200 });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(createFailoverFetch(f.fn, urls)(PRIMARY + '/x', { signal: controller.signal }));
  assert.strictEqual(f.calls.length, 1);
  assert.ok(!isPrimaryMarkedDown());
});

test('no fallback configured, or other sites: requests pass through untouched', async () => {
  const f = fakeFetch({ [PRIMARY]: 'down' });
  await assert.rejects(createFailoverFetch(f.fn, () => ({ primary: PRIMARY, fallback: null }))(PRIMARY + '/x'));
  const g = fakeFetch({});
  await createFailoverFetch(g.fn, urls)('https://example.com/a');
  assert.deepStrictEqual(g.calls, ['https://example.com/a']);
});

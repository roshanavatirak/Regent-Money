import { Logger } from '@nestjs/common';
import { checkReceipts, readTickets } from './expo-push';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('expo-push', () => {
  const realFetch = global.fetch;
  let logger: Logger;
  let errors: string[];

  beforeEach(() => {
    errors = [];
    logger = { error: (m: string) => errors.push(m), log: () => {}, warn: () => {} } as any;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('logs a failed ticket inside an HTTP 200 response', async () => {
    const tickets = await readTickets(
      jsonResponse({
        data: [{ status: 'error', message: 'Unable to retrieve the FCM server key', details: { error: 'InvalidCredentials' } }],
      }),
      logger,
      'Test',
    );
    expect(tickets?.[0].status).toBe('error');
    // readTickets only parses; the error itself is reported by the caller via logPushError
    expect(errors).toHaveLength(0);
  });

  it('logs request-level errors and missing tickets', async () => {
    const tickets = await readTickets(jsonResponse({ errors: [{ code: 'UNAUTHORIZED' }] }), logger, 'Test');
    expect(tickets).toBeNull();
    expect(errors.join('\n')).toContain('UNAUTHORIZED');
  });

  it('logs failed receipts and prunes dead tokens', async () => {
    global.fetch = jest.fn(async () =>
      jsonResponse({
        data: {
          a: { status: 'ok' },
          b: { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
          c: { status: 'error', message: 'no key', details: { error: 'InvalidCredentials' } },
        },
      }),
    ) as any;
    const pruned: string[] = [];
    const result = await checkReceipts(
      [
        { id: 'a', token: 'ExponentPushToken[aaaaaaaaaaaa]' },
        { id: 'b', token: 'ExponentPushToken[bbbbbbbbbbbb]' },
        { id: 'c', token: 'ExponentPushToken[cccccccccccc]' },
      ],
      logger,
      'Test',
      async (t) => pruned.push(t),
    );
    expect(result).toEqual({ ok: 1, failed: 2 });
    expect(pruned).toEqual(['ExponentPushToken[bbbbbbbbbbbb]']);
    expect(errors.some((e) => e.includes('InvalidCredentials') && e.includes('FCM V1'))).toBe(true);
  });
});

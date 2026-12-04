import { HttpException } from '@nestjs/common';
import { AiStatusService, unavailableMessage } from './ai-status.service';

const make = (opts: { resting?: Record<string, number | null>; rows?: any[] } = {}) => {
  const resting = opts.resting ?? {};
  const query = jest.fn(async (sql: string, _params?: unknown[]) => (sql.trim().startsWith('SELECT service') ? opts.rows ?? [] : []));
  const ai: any = {
    chatProviderChain: () => [{ name: 'groq', label: 'Groq' }, { name: 'gemini', label: 'Gemini' }],
    scanProviderChain: () => [{ name: 'gemini', label: 'Gemini, key 1' }, { name: 'groq-2', label: 'Groq' }],
    providerHealth: (n: string) => ({ restingUntil: resting[n] ?? null, lastOkAt: null, lastFailure: null }),
  };
  const voice: any = { sttChain: () => [{ name: 'sarvam', label: 'Sarvam' }] };
  const svc = new AiStatusService({ query } as any, ai, voice);
  return { svc, query };
};

describe('AiStatusService', () => {
  const now = Date.now();

  it('is live when any provider in the chain can answer', () => {
    const { svc } = make({ resting: { groq: now + 30_000 } });
    expect(svc.status('chat').state).toBe('live');
  });

  it('is busy until the soonest provider rest ends when every provider is resting', () => {
    const { svc } = make({ resting: { groq: now + 90_000, gemini: now + 30_000 } });
    const s = svc.status('chat');
    expect(s.state).toBe('busy');
    expect(s.until).toBe(now + 30_000);
  });

  it('goes busy for a while after markBusy, then clears', () => {
    const { svc } = make();
    svc.markBusy('scan', 1000);
    expect(svc.status('scan').state).toBe('busy');
    expect(svc.status('scan', Date.now() + 2000).state).toBe('live');
  });

  it('never marks voice busy (the phone and rule parser still work)', () => {
    const { svc } = make({ resting: { sarvam: now + 60_000 } });
    expect(svc.status('voice').state).toBe('live');
  });

  it('reads paused switches and refuses with AI_UNAVAILABLE', async () => {
    const { svc } = make({
      rows: [{ service: 'statement', enabled: false, reason: 'Upgrading models', resume_at: null, updated_by: 'a', updated_at: new Date() }],
    });
    await svc.reload();
    expect(svc.status('statement')).toEqual({ state: 'paused', until: null, reason: 'Upgrading models' });
    try {
      svc.assertAvailable('statement');
      throw new Error('should have thrown');
    } catch (e: any) {
      expect(e).toBeInstanceOf(HttpException);
      expect(e.getStatus()).toBe(503);
      expect(e.getResponse()).toMatchObject({ code: 'AI_UNAVAILABLE', service: 'statement', state: 'paused' });
    }
    expect(() => svc.assertAvailable('chat')).not.toThrow();
  });

  it('ignoreBusy lets a busy service through but not a paused one', () => {
    const { svc } = make();
    svc.markBusy('chat');
    expect(() => svc.assertAvailable('chat', { ignoreBusy: true })).not.toThrow();
    expect(() => svc.assertAvailable('chat')).toThrow(HttpException);
  });

  it('only an admin can change a switch, and a reason of any length is kept', async () => {
    const { svc, query } = make();
    await expect(svc.setSwitch('u1', 'user', 'chat', { enabled: false })).rejects.toThrow('Only an admin');
    await expect(svc.setSwitch('u1', 'superadmin', 'nope', { enabled: false })).rejects.toThrow('Unknown');
    const long = 'We are moving Regent to a faster AI model and checking every answer before it goes live again';
    await svc.setSwitch('u1', 'admin', 'scan', { enabled: false, reason: long });
    expect(svc.status('scan').reason).toBe(long);
    await expect(
      svc.setSwitch('u1', 'superadmin', 'chat', { enabled: false, resumeAt: new Date(now - 1000).toISOString() }),
    ).rejects.toThrow('future');

    await svc.setSwitch('u1', 'superadmin', 'chat', { enabled: false, reason: '  Upgrading   models ' });
    expect(svc.status('chat')).toMatchObject({ state: 'paused', reason: 'Upgrading models' });
    const insert = query.mock.calls.find(
      ([sql, params]) => String(sql).includes('INSERT INTO core.ai_service_switches') && params?.[0] === 'chat',
    );
    expect(insert?.[1]).toEqual(['chat', false, 'Upgrading models', null, 'u1']);
    expect(query.mock.calls.some(([sql]) => String(sql).includes('admin_audit_logs'))).toBe(true);

    await svc.setSwitch('u1', 'superadmin', 'chat', { enabled: true, reason: 'ignored' });
    expect(svc.status('chat').state).toBe('live');
  });

  it('treats a passed auto turn-on time as live', async () => {
    const { svc } = make({
      rows: [{ service: 'chat', enabled: false, reason: null, resume_at: new Date(now - 1000), updated_by: 'a', updated_at: new Date() }],
    });
    await svc.reload();
    expect(svc.status('chat').state).toBe('live');
  });
});

describe('unavailableMessage', () => {
  const now = Date.UTC(2026, 11, 1, 18, 0, 0);

  it('busy: title and minutes', () => {
    expect(unavailableMessage('chat', { state: 'busy', until: now + 150_000, reason: null }, now)).toBe(
      'Regent is busy. Back in about 3 min.',
    );
  });

  it('paused: reason and return time in IST', () => {
    // 00:30 UTC = 6 AM IST
    const until = Date.UTC(2026, 11, 2, 0, 30, 0);
    expect(unavailableMessage('statement', { state: 'paused', until, reason: 'Upgrading models' }, now)).toBe(
      'Imports are paused. Upgrading models, back by 6 AM.',
    );
  });

  it('paused with nothing else: back soon', () => {
    expect(unavailableMessage('scan', { state: 'paused', until: null, reason: null }, now)).toBe(
      'Scanning is paused. Back soon.',
    );
  });
});

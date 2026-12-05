import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AiService, istDay } from './ai.service';
import { VoiceService } from './voice.service';
import { RedisService } from '../redis/redis.service';
import { extractQueryRows } from '../common/query-rows';

/**
 * Whether each AI feature can be used right now, and why not.
 *
 * Two reasons a feature stops:
 * - busy: every provider in its chain is resting after a rate limit, quota or outage
 *   (worked out live from AiService's cooldowns, so it clears by itself).
 * - paused: an admin turned it off. Stays off until an admin turns it
 *   back on, or until the time they chose.
 *
 * The server refuses the call itself (503 AI_UNAVAILABLE), so old app versions are covered.
 * Switches live in Postgres (four rows) and in this process's memory; phones read
 * GET /ai-status, which never touches the database.
 */

export type AiServiceKey = 'chat' | 'scan' | 'statement' | 'voice';
export type AiServiceState = 'live' | 'busy' | 'paused';

export const AI_SERVICES: { key: AiServiceKey; name: string; title: string; verb: 'is' | 'are' }[] = [
  { key: 'chat', name: 'Regent chat', title: 'Regent', verb: 'is' },
  { key: 'scan', name: 'Screenshot scan', title: 'Scanning', verb: 'is' },
  { key: 'statement', name: 'Statement import', title: 'Imports', verb: 'are' },
  { key: 'voice', name: 'Voice add', title: 'Voice', verb: 'is' },
];

export const isAiServiceKey = (k: unknown): k is AiServiceKey =>
  typeof k === 'string' && AI_SERVICES.some((s) => s.key === k);

/** Furthest ahead an automatic turn-back-on can be set. */
export const MAX_RESUME_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;
/** Busy window used when every provider failed but none is resting (for example empty answers). */
export const DEFAULT_BUSY_MS = 60_000;

const RELOAD_MS = 60_000;
const AUDIT_TARGET = 'system:ai';

interface ServiceSwitch {
  enabled: boolean;
  reason: string | null;
  resumeAt: number | null;
  updatedBy: string | null;
  updatedAt: number | null;
}

export interface ServiceStatus {
  state: AiServiceState;
  /** When it should be back (busy: providers' rest ends; paused: the admin's auto turn-on time). */
  until: number | null;
  /** Admin's short reason, paused only. */
  reason: string | null;
}

const OFF_SWITCH: ServiceSwitch = { enabled: true, reason: null, resumeAt: null, updatedBy: null, updatedAt: null };

const istTime = (ms: number) =>
  new Date(ms)
    .toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(':00', '')
    .toUpperCase();

/** One-line message in the same shape the app shows; old app versions show it as is. */
export function unavailableMessage(key: AiServiceKey, s: ServiceStatus, now = Date.now()): string {
  const svc = AI_SERVICES.find((x) => x.key === key)!;
  const head = `${svc.title} ${svc.verb} ${s.state === 'paused' ? 'paused' : 'busy'}.`;
  if (s.state === 'busy') {
    const min = Math.max(1, Math.ceil(((s.until ?? now + DEFAULT_BUSY_MS) - now) / 60_000));
    return `${head} Back in about ${min} min.`;
  }
  const parts = [s.reason?.replace(/[.\s]+$/, ''), s.until ? `back by ${istTime(s.until)}` : 'back soon'].filter(Boolean);
  const tail = parts.join(', ');
  return `${head} ${tail.charAt(0).toUpperCase()}${tail.slice(1)}.`;
}

@Injectable()
export class AiStatusService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiStatusService.name);
  private readonly switches = new Map<AiServiceKey, ServiceSwitch>();
  /** Busy windows set when a call failed on every provider without leaving them resting. */
  private readonly busyUntil = new Map<AiServiceKey, number>();
  /** Used only when Redis can't be reached. */
  private readonly localUses = new Map<string, number>();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly dataSource: DataSource,
    private readonly ai: AiService,
    private readonly voice: VoiceService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private usesKey(key: AiServiceKey, day = istDay()) {
    return `ai:uses:${key}:${day}`;
  }

  /** Counts one successful use of a feature today (IST day). Never throws. */
  async recordUse(key: AiServiceKey) {
    const k = this.usesKey(key);
    try {
      const n = await this.redis?.executeCommand(['INCR', k]);
      if (typeof n === 'number') {
        if (n === 1) await this.redis?.executeCommand(['EXPIRE', k, 2 * 24 * 60 * 60]);
        return;
      }
    } catch {
      // fall through to the in-memory count
    }
    this.localUses.set(k, (this.localUses.get(k) || 0) + 1);
    if (this.localUses.size > 100) this.localUses.clear();
  }

  private async usesToday(key: AiServiceKey): Promise<number> {
    const k = this.usesKey(key);
    try {
      const v = await this.redis?.executeCommand(['GET', k]);
      if (v !== undefined && v !== null) return Number(v) || 0;
    } catch {
      // fall through
    }
    return this.localUses.get(k) || 0;
  }

  async onModuleInit() {
    await this.ensureSchema();
    await this.reload();
    this.timer = setInterval(() => void this.reload(), RELOAD_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async ensureSchema() {
    try {
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS core.ai_service_switches (
          service     text PRIMARY KEY,
          enabled     boolean NOT NULL DEFAULT true,
          reason      text,
          resume_at   timestamptz,
          updated_by  text,
          updated_at  timestamptz NOT NULL DEFAULT now()
        )`);
    } catch (err: any) {
      this.logger.warn(`Could not create the AI service switch table: ${err?.message}`);
    }
  }

  /** Reads the switches, and turns back on any whose auto turn-on time has passed. */
  async reload(): Promise<void> {
    try {
      const rows: any[] = await this.dataSource.query(
        `SELECT service, enabled, reason, resume_at, updated_by, updated_at FROM core.ai_service_switches`,
      );
      const next = new Map<AiServiceKey, ServiceSwitch>();
      for (const r of rows) {
        if (!isAiServiceKey(r.service)) continue;
        next.set(r.service, {
          enabled: !!r.enabled,
          reason: r.reason || null,
          resumeAt: r.resume_at ? new Date(r.resume_at).getTime() : null,
          updatedBy: r.updated_by || null,
          updatedAt: r.updated_at ? new Date(r.updated_at).getTime() : null,
        });
      }
      this.switches.clear();
      for (const [k, v] of next) this.switches.set(k, v);
      await this.resumeDue();
    } catch (err: any) {
      // Keep the last known switches: a database blip must not turn paused services back on
      this.logger.warn(`Could not read AI service switches: ${err?.message}`);
    }
  }

  private async resumeDue() {
    const now = Date.now();
    for (const [key, sw] of this.switches) {
      if (sw.enabled || !sw.resumeAt || sw.resumeAt > now) continue;
      try {
        // UPDATE ... RETURNING gives [rows, rowCount]: count the rows, not the pair
        const done = extractQueryRows(await this.dataSource.query(
          `UPDATE core.ai_service_switches
             SET enabled = true, reason = NULL, resume_at = NULL, updated_by = 'system', updated_at = now()
           WHERE service = $1 AND enabled = false AND resume_at <= now()
           RETURNING service`,
          [key],
        ));
        this.switches.set(key, { ...OFF_SWITCH, updatedBy: 'system', updatedAt: now });
        if (done?.length) await this.audit('system', key, 'ADMIN_AI_SERVICE_AUTO_ON', 'Turned back on at the chosen time', {});
      } catch (err: any) {
        this.logger.warn(`Could not turn ${key} back on: ${err?.message}`);
      }
    }
  }

  private chain(key: AiServiceKey): { name: string; label: string }[] {
    if (key === 'chat') return this.ai.chatProviderChain();
    if (key === 'scan') return this.ai.scanProviderChain('image');
    if (key === 'statement') return this.ai.scanProviderChain('text');
    return this.voice.sttChain();
  }

  status(key: AiServiceKey, now = Date.now()): ServiceStatus {
    const sw = this.switches.get(key) ?? OFF_SWITCH;
    if (!sw.enabled && !(sw.resumeAt && sw.resumeAt <= now)) {
      return { state: 'paused', until: sw.resumeAt, reason: sw.reason };
    }
    // Voice never goes busy: when every speech service is down the phone's own recogniser
    // and the rule parser still add the transaction.
    if (key === 'voice') return { state: 'live', until: null, reason: null };

    const marked = this.busyUntil.get(key) || 0;
    const chain = this.chain(key);
    const resting = chain.map((p) => this.ai.providerHealth(p.name).restingUntil);
    const allResting = chain.length > 0 && resting.every((u) => u !== null);
    if (allResting || marked > now) {
      const soonest = allResting ? Math.min(...(resting as number[])) : 0;
      return { state: 'busy', until: Math.max(soonest, marked > now ? marked : 0), reason: null };
    }
    return { state: 'live', until: null, reason: null };
  }

  /** Called when a call failed on every provider, so the next ones get a clear answer at once. */
  markBusy(key: AiServiceKey, ms = DEFAULT_BUSY_MS) {
    this.busyUntil.set(key, Date.now() + ms);
  }

  /** Throws 503 AI_UNAVAILABLE when the service is busy or paused. */
  assertAvailable(key: AiServiceKey, opts: { ignoreBusy?: boolean } = {}) {
    const s = this.status(key);
    if (s.state === 'live' || (s.state === 'busy' && opts.ignoreBusy)) return;
    throw this.unavailable(key, s);
  }

  unavailable(key: AiServiceKey, s: ServiceStatus = this.status(key)): HttpException {
    return new HttpException(
      {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'AI_UNAVAILABLE',
        service: key,
        state: s.state === 'live' ? 'busy' : s.state,
        until: s.until ? new Date(s.until).toISOString() : null,
        reason: s.reason,
        message: unavailableMessage(key, s.state === 'live' ? { ...s, state: 'busy' } : s),
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  /** What phones read. No user data, same for everyone. */
  publicStatus() {
    const now = Date.now();
    const services: Record<string, { state: AiServiceState; until: string | null; reason: string | null }> = {};
    for (const { key } of AI_SERVICES) {
      const s = this.status(key, now);
      services[key] = { state: s.state, until: s.until ? new Date(s.until).toISOString() : null, reason: s.reason };
    }
    return { services, at: new Date(now).toISOString() };
  }

  async adminState() {
    const now = Date.now();
    const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);
    const uses = await Promise.all(AI_SERVICES.map((svc) => this.usesToday(svc.key)));
    const services = AI_SERVICES.map((svc, i) => {
      const sw = this.switches.get(svc.key) ?? OFF_SWITCH;
      const s = this.status(svc.key, now);
      return {
        key: svc.key,
        name: svc.name,
        usedToday: uses[i],
        enabled: sw.enabled,
        state: s.state,
        until: iso(s.until),
        reason: sw.enabled ? null : sw.reason,
        resumeAt: sw.enabled ? null : iso(sw.resumeAt),
        updatedAt: iso(sw.updatedAt),
        updatedBy: sw.updatedBy,
        message: s.state === 'live' ? null : unavailableMessage(svc.key, s, now),
        providers: this.chain(svc.key).map((p) => {
          const h = this.ai.providerHealth(p.name);
          return {
            name: p.name,
            label: p.label,
            restingUntil: iso(h.restingUntil),
            lastOkAt: iso(h.lastOkAt),
            lastFailureAt: iso(h.lastFailure?.at ?? null),
            lastFailureStatus: h.lastFailure?.status ?? null,
          };
        }),
      };
    });

    let changes: any[] = [];
    try {
      const rows: any[] = await this.dataSource.query(
        `SELECT l.admin_id, l.action, l.reason, l.metadata, l.created_at, u.name AS admin_name
           FROM core.admin_audit_logs l
           LEFT JOIN core.users u ON u.id::text = l.admin_id
          WHERE l.target_user_id = $1
          ORDER BY l.created_at DESC
          LIMIT 10`,
        [AUDIT_TARGET],
      );
      changes = rows.map((r) => ({
        action: r.action,
        reason: r.reason,
        service: r.metadata?.service ?? null,
        by: r.admin_id === 'system' ? 'System' : r.admin_name || 'Admin',
        at: new Date(Number(r.created_at)).toISOString(),
      }));
    } catch (err: any) {
      this.logger.warn(`Could not read AI service changes: ${err?.message}`);
    }
    return { services, changes, at: new Date(now).toISOString() };
  }

  async setSwitch(
    adminId: string,
    adminRole: string,
    key: string,
    body: { enabled?: unknown; reason?: unknown; resumeAt?: unknown },
  ) {
    if (adminRole !== 'admin' && adminRole !== 'superadmin') {
      throw new ForbiddenException('Only an admin can turn AI services on or off.');
    }
    if (!isAiServiceKey(key)) throw new BadRequestException('Unknown AI service.');
    if (typeof body?.enabled !== 'boolean') throw new BadRequestException('enabled must be true or false.');
    const enabled = body.enabled;

    let reason: string | null = null;
    let resumeAt: number | null = null;
    if (!enabled) {
      if (body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') {
        throw new BadRequestException('reason must be text.');
      }
      // Any length: the app wraps long messages
      reason = (typeof body.reason === 'string' ? body.reason : '').replace(/\s+/g, ' ').trim() || null;
      if (body.resumeAt !== undefined && body.resumeAt !== null) {
        const t = typeof body.resumeAt === 'string' ? Date.parse(body.resumeAt) : NaN;
        if (!Number.isFinite(t)) throw new BadRequestException('resumeAt must be a date.');
        if (t <= Date.now()) throw new BadRequestException('Pick a time in the future.');
        if (t > Date.now() + MAX_RESUME_AHEAD_MS) throw new BadRequestException('Pick a time within 7 days.');
        resumeAt = t;
      }
    }

    await this.dataSource.query(
      `INSERT INTO core.ai_service_switches (service, enabled, reason, resume_at, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (service) DO UPDATE
         SET enabled = EXCLUDED.enabled, reason = EXCLUDED.reason, resume_at = EXCLUDED.resume_at,
             updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [key, enabled, reason, resumeAt ? new Date(resumeAt) : null, adminId],
    );
    this.switches.set(key, { enabled, reason, resumeAt, updatedBy: adminId, updatedAt: Date.now() });

    const name = AI_SERVICES.find((s) => s.key === key)!.name;
    await this.audit(
      adminId,
      key,
      enabled ? 'ADMIN_AI_SERVICE_ON' : 'ADMIN_AI_SERVICE_OFF',
      enabled ? `${name} turned on` : `${name} turned off${reason ? ` · ${reason}` : ''}`,
      { enabled, reason, resumeAt: resumeAt ? new Date(resumeAt).toISOString() : null },
    );
    return this.adminState();
  }

  private async audit(adminId: string, key: AiServiceKey, action: string, reason: string, meta: Record<string, unknown>) {
    try {
      await this.dataSource.query(
        `INSERT INTO core.admin_audit_logs (admin_id, target_user_id, target_email_hmac, action, reason, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [adminId, AUDIT_TARGET, null, action, reason, JSON.stringify({ service: key, ...meta }), Date.now()],
      );
    } catch (err: any) {
      this.logger.warn(`Could not log AI service change: ${err?.message}`);
    }
  }
}

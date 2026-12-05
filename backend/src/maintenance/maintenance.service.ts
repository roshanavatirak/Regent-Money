import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * Maintenance mode: blocks the app for everyone except admins (docs/plans/maintenance-mode.md).
 *
 * On when either switch is on:
 *  - the admin switch (Admin → Settings → App status), stored in core.app_settings; instant
 *  - MAINTENANCE_MODE=1 in the server's environment; the backup if the admin console is broken
 *    (Render restarts the server when it changes)
 *
 * Read on every request, so it is cached in memory for a few seconds; it never adds a database
 * read per request, even under heavy traffic.
 */

export const DEFAULT_MAINTENANCE_MESSAGE = 'Regent is being upgraded. Nothing for you to do.';
export const MAINTENANCE_CACHE_MS = 10_000;
/** How long the app waits before asking again (seconds). */
export const MAINTENANCE_RETRY_AFTER = 30;
const SETTING_KEY = 'maintenance';

export interface MaintenanceSwitch {
  on: boolean;
  message: string | null;
  /** ISO time it is expected to end, or null. */
  until: string | null;
  changedAt: number | null;
  changedBy: string | null;
}

export interface MaintenanceState {
  on: boolean;
  message: string;
  until: string | null;
  /** The admin switch. */
  admin: MaintenanceSwitch;
  /** MAINTENANCE_MODE in the environment. */
  envOn: boolean;
}

/** What the app is told (no admin details). */
export interface PublicMaintenance {
  on: boolean;
  message: string;
  until: string | null;
}

const OFF: MaintenanceSwitch = { on: false, message: null, until: null, changedAt: null, changedBy: null };

export function envMaintenanceOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|true|on|yes)$/i.test(String(env.MAINTENANCE_MODE || '').trim());
}

/** An ISO time, or null if missing or not a real date. */
export function cleanUntil(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Combines the admin switch and the environment into what applies now. */
export function combineMaintenance(admin: MaintenanceSwitch, env: NodeJS.ProcessEnv = process.env): MaintenanceState {
  const envOn = envMaintenanceOn(env);
  const on = admin.on || envOn;
  // The admin's words win while their switch is on; otherwise the environment's
  const message =
    (admin.on && admin.message?.trim()) ||
    (envOn && String(env.MAINTENANCE_MESSAGE || '').trim()) ||
    DEFAULT_MAINTENANCE_MESSAGE;
  const until = admin.on ? admin.until : envOn ? cleanUntil(env.MAINTENANCE_UNTIL) : null;
  return { on, message: message.slice(0, 160), until, admin, envOn };
}

@Injectable()
export class MaintenanceService implements OnModuleInit {
  private readonly logger = new Logger(MaintenanceService.name);
  private cached: { at: number; admin: MaintenanceSwitch } | null = null;
  private loading: Promise<MaintenanceSwitch> | null = null;

  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit() {
    try {
      await this.dataSource.query(
        `CREATE TABLE IF NOT EXISTS core.app_settings (
           key text PRIMARY KEY,
           value jsonb NOT NULL,
           updated_at bigint NOT NULL,
           updated_by text
         )`,
      );
    } catch (e: any) {
      this.logger.warn(`Could not create core.app_settings: ${e.message}`);
    }
  }

  /** The state now; cached for MAINTENANCE_CACHE_MS. */
  async state(): Promise<MaintenanceState> {
    return combineMaintenance(await this.adminSwitch());
  }

  async publicState(): Promise<PublicMaintenance> {
    const s = await this.state();
    return { on: s.on, message: s.on ? s.message : '', until: s.on ? s.until : null };
  }

  private async adminSwitch(): Promise<MaintenanceSwitch> {
    if (this.cached && Date.now() - this.cached.at < MAINTENANCE_CACHE_MS) return this.cached.admin;
    // One database read at a time, however many requests are waiting
    if (!this.loading) {
      this.loading = this.readAdminSwitch().finally(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }

  private async readAdminSwitch(): Promise<MaintenanceSwitch> {
    try {
      const rows = await this.dataSource.query(`SELECT value FROM core.app_settings WHERE key = $1`, [SETTING_KEY]);
      const v = rows?.[0]?.value || {};
      const admin: MaintenanceSwitch = {
        on: v.on === true,
        message: typeof v.message === 'string' ? v.message : null,
        until: cleanUntil(v.until),
        changedAt: Number(v.changedAt) || null,
        changedBy: typeof v.changedBy === 'string' ? v.changedBy : null,
      };
      this.cached = { at: Date.now(), admin };
      return admin;
    } catch (e: any) {
      // Database trouble: keep the last known switch rather than flipping it
      this.logger.warn(`Could not read maintenance switch: ${e.message}`);
      const last = this.cached?.admin || OFF;
      this.cached = { at: Date.now(), admin: last };
      return last;
    }
  }

  /** Saves the admin switch and records it in the admin audit log. */
  async setAdminSwitch(
    adminId: string,
    input: { on: boolean; message?: string | null; until?: string | null },
  ): Promise<MaintenanceState> {
    const now = Date.now();
    const value: MaintenanceSwitch = {
      on: !!input.on,
      message: (input.message || '').trim().slice(0, 160) || null,
      until: cleanUntil(input.until),
      changedAt: now,
      changedBy: adminId,
    };
    await this.dataSource.query(
      `INSERT INTO core.app_settings (key, value, updated_at, updated_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`,
      [SETTING_KEY, JSON.stringify(value), now, adminId],
    );
    this.cached = { at: now, admin: value };
    try {
      await this.dataSource.query(
        `INSERT INTO core.admin_audit_logs (admin_id, target_user_id, target_email_hmac, action, reason, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          adminId,
          'app:maintenance',
          null,
          value.on ? 'ADMIN_MAINTENANCE_ON' : 'ADMIN_MAINTENANCE_OFF',
          value.message,
          JSON.stringify({ until: value.until }),
          now,
        ],
      );
    } catch (e: any) {
      this.logger.warn(`Could not log maintenance audit trail: ${e.message}`);
    }
    this.logger.warn(`Maintenance mode turned ${value.on ? 'ON' : 'OFF'} by admin ${adminId}`);
    return combineMaintenance(value);
  }
}

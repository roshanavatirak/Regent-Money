import { BadRequestException, ConflictException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DEFAULT_STEPS, LIMITS, RULES, TARGETS, TourStep, validateSteps } from './tour.schema';

export interface TourRelease {
  /** 0 = the built-in default, never published. */
  version: number;
  steps: TourStep[];
  updatedAt: string | null;
}

/**
 * The welcome tour. One row in Postgres; the live copy sits in memory, so phones never cause
 * a database call. Publishing bumps the version, which phones use to show only new steps.
 */
@Injectable()
export class TourService implements OnModuleInit {
  private readonly logger = new Logger(TourService.name);
  private live: TourRelease = { version: 0, steps: DEFAULT_STEPS, updatedAt: null };

  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit() {
    try {
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS core.onboarding_tour (
          id          smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          version     int NOT NULL,
          steps       jsonb NOT NULL,
          updated_by  text,
          updated_at  timestamptz NOT NULL DEFAULT now()
        )`);
      await this.load();
    } catch (err: any) {
      this.logger.warn(`Could not load the welcome tour, using the default: ${err?.message}`);
    }
  }

  private async load() {
    const rows = await this.dataSource.query(`SELECT version, steps, updated_at FROM core.onboarding_tour WHERE id = 1`);
    const row = rows?.[0];
    if (!row) return;
    const { steps } = validateSteps(row.steps);
    this.live = { version: Number(row.version), steps, updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null };
  }

  /** What phones get: only switched-on steps. */
  forPhones() {
    return { version: this.live.version, steps: this.live.steps.filter((s) => s.enabled) };
  }

  forAdmin() {
    return { ...this.live, targets: TARGETS, rules: RULES, limits: LIMITS };
  }

  /** Saves and makes live. `baseVersion` must be the version the admin edited, so two admins can't overwrite each other. */
  async publish(adminId: string, input: unknown, baseVersion: number) {
    const { steps, errors } = validateSteps(input);
    if (errors.length) throw new BadRequestException({ message: errors, code: 'INVALID_TOUR' });
    if (baseVersion !== this.live.version) {
      throw new ConflictException({ message: 'Someone published the tour while you were editing. Reload and try again.', code: 'STALE' });
    }
    const version = this.live.version + 1;
    const rows = await this.dataSource.query(
      `INSERT INTO core.onboarding_tour (id, version, steps, updated_by, updated_at)
         VALUES (1, $1, $2::jsonb, $3, now())
       ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, steps = EXCLUDED.steps,
         updated_by = EXCLUDED.updated_by, updated_at = now()
         WHERE core.onboarding_tour.version = $4
       RETURNING updated_at`,
      [version, JSON.stringify(steps), adminId, baseVersion],
    );
    if (!rows?.length) throw new ConflictException({ message: 'Someone published the tour while you were editing. Reload and try again.', code: 'STALE' });
    this.live = { version, steps, updatedAt: new Date(rows[0].updated_at).toISOString() };
    this.logger.log(`Welcome tour v${version} published by ${adminId} (${steps.length} steps)`);
    return this.forAdmin();
  }
}

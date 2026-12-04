// How often people have to fix each field of a voice entry, per day. Only yes/no answers per
// field arrive (see reportVoiceCorrections in the app): never the words, amounts, payees or
// accounts. Admins read the rates to see whether a change to the reader helped.

import { Controller, Get, Header, HttpCode, HttpStatus, Injectable, Logger, OnModuleInit, Post, Body, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../admin/admin.guard';

import { VOICE_FIELDS, cleanCorrections, type VoiceField } from './voice-feedback.logic';
export { VOICE_FIELDS, cleanCorrections };

@Injectable()
export class VoiceFeedbackService implements OnModuleInit {
  private readonly logger = new Logger(VoiceFeedbackService.name);
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit() {
    try {
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS core.voice_feedback (
          day        date NOT NULL,
          field      text NOT NULL,
          corrected  int  NOT NULL DEFAULT 0,
          total      int  NOT NULL DEFAULT 0,
          PRIMARY KEY (day, field)
        )`);
    } catch (err: any) {
      this.logger.warn(`Could not create voice_feedback: ${err?.message}`);
    }
  }

  /** Adds one saved voice entry: every field counted, the corrected ones marked. */
  async record(fields: Record<VoiceField, boolean>) {
    const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const values = VOICE_FIELDS.map((_f, i) => `($1::date, $${i * 2 + 2}, $${i * 2 + 3}::int, 1)`).join(', ');
    const params: unknown[] = [day];
    for (const f of VOICE_FIELDS) params.push(f, fields[f] ? 1 : 0);
    await this.dataSource.query(
      `INSERT INTO core.voice_feedback (day, field, corrected, total) VALUES ${values}
       ON CONFLICT (day, field) DO UPDATE SET corrected = core.voice_feedback.corrected + EXCLUDED.corrected,
                                              total = core.voice_feedback.total + 1`,
      params,
    );
  }

  /** Correction rate per field over the last `days` days, and per day for a trend. */
  async summary(days = 30) {
    const rows: { day: string; field: string; corrected: number; total: number }[] = await this.dataSource.query(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, field, corrected, total FROM core.voice_feedback
        WHERE day >= (now() AT TIME ZONE 'Asia/Kolkata')::date - $1::int ORDER BY day`,
      [days],
    );
    const fields = VOICE_FIELDS.map((f) => {
      const mine = rows.filter((r) => r.field === f);
      const corrected = mine.reduce((a, r) => a + Number(r.corrected), 0);
      const total = mine.reduce((a, r) => a + Number(r.total), 0);
      return { field: f, corrected, total, rate: total ? Math.round((corrected / total) * 1000) / 10 : null };
    });
    return { days, entries: fields[0]?.total ?? 0, fields };
  }
}

@UseGuards(JwtAuthGuard)
@Controller('ai')
export class VoiceFeedbackController {
  constructor(private readonly feedback: VoiceFeedbackService) {}

  @Post('voice-feedback')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async post(@Body('fields') raw: unknown) {
    const fields = cleanCorrections(raw);
    if (fields) await this.feedback.record(fields).catch(() => {});
  }
}

@Controller('admin/ai/voice-accuracy')
@UseGuards(JwtAuthGuard, AdminGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class AdminVoiceAccuracyController {
  constructor(private readonly feedback: VoiceFeedbackService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get() {
    return this.feedback.summary(30);
  }
}

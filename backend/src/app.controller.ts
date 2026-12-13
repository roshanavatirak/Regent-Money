import { Controller, Get, Query, Optional, ServiceUnavailableException } from '@nestjs/common';
import { AppService, AppVersionResponse } from './app.service';
import { CryptoHealthService } from './crypto/crypto-health.service';
import { DataHealthService } from './health/data-health.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    @Optional() private readonly cryptoHealth?: CryptoHealthService,
    @Optional() private readonly dataHealth?: DataHealthService,
  ) {}

  /** Data-integrity problems since this server started: kinds and counts only, no user data. */
  @Get('health/data')
  async getDataHealth() {
    const problems = this.dataHealth?.summary() ?? [];
    return {
      status: problems.length === 0 ? 'clean' : 'problems',
      problems: problems.map(({ kind, count, users, lastAt }) => ({ kind, count, users, lastAt })),
      // Self transfers: what the linker did each day, and how many are still unlinked
      transfers: (await this.dataHealth?.transferHealth()) ?? null,
    };
  }

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  getHealth() {
    return {
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Readiness: 200 only when this server can unlock user keys (the crypto canary passed).
   * Point the host's health check and deploys here, so traffic never reaches a server that
   * would answer with unreadable data. /health stays a plain liveness check.
   */
  @Get('health/ready')
  getReady() {
    const crypto = this.cryptoHealth?.health() ?? { ready: false, checkedAt: null, problem: 'crypto check not loaded' };
    const body = { status: crypto.ready ? 'ready' : 'not_ready', crypto };
    if (!crypto.ready) throw new ServiceUnavailableException(body);
    return body;
  }

  @Get('app/version-check')
  async checkAppVersion(
    @Query('platform') platform?: string,
    @Query('currentVersion') currentVersion?: string,
  ): Promise<AppVersionResponse> {
    return this.appService.checkAppVersion(platform, currentVersion);
  }
}

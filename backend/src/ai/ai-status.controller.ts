import { Body, Controller, Get, Header, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../admin/admin.guard';
import { AiStatusService } from './ai-status.service';

/**
 * Which AI features work right now. No sign-in needed: it's the same for everyone and holds
 * no user data. Phones read it when a screen that uses AI opens and after a 503.
 */
@Controller('ai-status')
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class AiStatusController {
  constructor(private readonly status: AiStatusService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get() {
    return this.status.publicStatus();
  }
}

/** Master switches for each AI feature. Admins only; every change goes to Audit logs. */
@Controller('admin/ai-services')
@UseGuards(JwtAuthGuard, AdminGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class AdminAiServicesController {
  constructor(private readonly status: AiStatusService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get() {
    return this.status.adminState();
  }

  @Patch(':service')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  set(@Req() req: any, @Param('service') service: string, @Body() body: any) {
    return this.status.setSwitch(req.user.id, req.user.role, service, body ?? {});
  }
}

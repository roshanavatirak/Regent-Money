import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../admin/admin.guard';
import { PrivacyService } from './privacy.service';
import type { BreachInput } from './privacy.service';

/** The person's own data rights (DPDP Act s.11–14). */
@Controller('privacy')
@UseGuards(JwtAuthGuard)
@Throttle({ default: { limit: 30, ttl: 60000 } })
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('summary')
  summary(@Req() req: any) {
    return this.privacy.summary(req.user.id);
  }

  @Get('requests')
  listRequests(@Req() req: any) {
    return this.privacy.listRequests(req.user.id);
  }

  @Post('requests')
  @Throttle({ default: { limit: 5, ttl: 60 * 60 * 1000 } })
  createRequest(@Req() req: any, @Body() body: { kind?: string; details?: string }) {
    return this.privacy.createRequest(req.user.id, body);
  }

  @Get('nominee')
  async getNominee(@Req() req: any) {
    return { nominee: await this.privacy.getNominee(req.user.id) };
  }

  @Put('nominee')
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  setNominee(@Req() req: any, @Body() body: { name?: string; contact?: string; relation?: string }) {
    return this.privacy.setNominee(req.user.id, body);
  }

  @Delete('nominee')
  removeNominee(@Req() req: any) {
    return this.privacy.removeNominee(req.user.id);
  }
}

/** Answering requests and sending breach notices. */
@Controller('admin/privacy')
@UseGuards(JwtAuthGuard, AdminGuard)
@Throttle({ default: { limit: 30, ttl: 60000 } })
export class AdminPrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('requests')
  listRequests(@Query('status') status?: string) {
    return this.privacy.adminListRequests(status);
  }

  @Patch('requests/:id')
  updateRequest(@Param('id') id: string, @Body() body: { status?: string; response?: string }) {
    return this.privacy.adminUpdateRequest(id, body);
  }

  @Get('breaches')
  listBreaches() {
    return this.privacy.adminListBreaches();
  }

  @Post('breaches')
  @Throttle({ default: { limit: 3, ttl: 60 * 60 * 1000 } })
  startBreachNotice(@Req() req: any, @Body() body: BreachInput) {
    return this.privacy.adminStartBreachNotice(req.user.id, body);
  }

  @Post('breaches/:id/board-reported')
  markBoardReported(@Param('id') id: string, @Body() body: { reference?: string }) {
    return this.privacy.adminMarkBoardReported(id, body);
  }
}

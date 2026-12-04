import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsArray, IsInt, Min, ArrayMaxSize } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../admin/admin.guard';
import { TourService } from './tour.service';
import { LIMITS } from './tour.schema';

class PublishTourDto {
  // Steps are checked field by field in validateSteps(); here only the envelope
  @IsArray()
  @ArrayMaxSize(LIMITS.maxSteps)
  steps: unknown[];

  @IsInt()
  @Min(0)
  baseVersion: number;
}

/** The tour is the same for everyone and holds no user data. */
@Controller('onboarding-tour')
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class TourController {
  constructor(private readonly tour: TourService) {}

  @Get()
  get() {
    return this.tour.forPhones();
  }
}

@Controller('admin/onboarding-tour')
@UseGuards(JwtAuthGuard, AdminGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class AdminTourController {
  constructor(private readonly tour: TourService) {}

  @Get()
  get() {
    return this.tour.forAdmin();
  }

  @Put()
  @Throttle({ default: { limit: 5, ttl: 30_000 } })
  publish(@Req() req: any, @Body() dto: PublishTourDto) {
    return this.tour.publish(req.user.id, dto.steps, dto.baseVersion);
  }
}

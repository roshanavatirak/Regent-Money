import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminModule } from '../admin/admin.module';
import { AdminTourController, TourController } from './tour.controller';
import { TourService } from './tour.service';

@Module({
  imports: [AuthModule, AdminModule],
  controllers: [TourController, AdminTourController],
  providers: [TourService],
})
export class OnboardingTourModule {}

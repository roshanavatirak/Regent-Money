import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminModule } from '../admin/admin.module';
import { MaintenanceService } from './maintenance.service';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceMiddleware } from './maintenance.middleware';

@Module({
  imports: [AuthModule, AdminModule],
  controllers: [MaintenanceController],
  providers: [MaintenanceService, MaintenanceMiddleware],
  exports: [MaintenanceService, MaintenanceMiddleware],
})
export class MaintenanceModule {}

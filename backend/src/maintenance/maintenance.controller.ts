import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../admin/admin.guard';
import { AdminService } from '../admin/admin.service';
import { MaintenanceService } from './maintenance.service';
import { SetMaintenanceDto } from './dto/set-maintenance.dto';

@Controller()
export class MaintenanceController {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly adminService: AdminService,
  ) {}

  /** Public and cheap: the app asks on launch, on return to the foreground, and every 30 s while blocked. */
  @Get('app/status')
  async status() {
    return { maintenance: await this.maintenance.publicState() };
  }

  @Get('admin/maintenance')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async get() {
    return this.maintenance.state();
  }

  @Put('admin/maintenance')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async set(@Req() req: any, @Body() dto: SetMaintenanceDto) {
    const state = await this.maintenance.setAdminSwitch(req.user.id, dto);
    let notified = false;
    if (dto.on && dto.notify) {
      try {
        await this.adminService.sendBroadcast(req.user.id, req.user.role, {
          title: 'Regent is under maintenance',
          body: state.message,
          type: 'alert',
          idempotencyKey: `maintenance_${state.admin.changedAt}`,
        });
        notified = true;
      } catch {
        notified = false;
      }
    }
    return { ...state, notified };
  }
}

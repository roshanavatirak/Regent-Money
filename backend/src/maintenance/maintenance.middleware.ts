import { Injectable, NestMiddleware } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { MaintenanceService, MAINTENANCE_RETRY_AFTER } from './maintenance.service';

/**
 * While maintenance is on, every request gets 503 { code: 'MAINTENANCE' } except:
 *  - health checks and the app's status / version checks
 *  - sign-in and token refresh, so an admin can get in (anyone else is stopped at the next call)
 *  - requests signed by an admin's token
 * Background SMS / payment workers retry on 503, so nothing they carry is lost.
 */
export const MAINTENANCE_OPEN_PATHS: RegExp[] = [
  /^\/$/,
  /^\/health(\/.*)?$/,
  /^\/app\/(status|version-check)$/,
  /^\/auth\/(login|refresh|google|logout)$/,
];

export function isOpenDuringMaintenance(path: string): boolean {
  const p = (path || '/').replace(/\/+$/, '') || '/';
  return MAINTENANCE_OPEN_PATHS.some((re) => re.test(p));
}

@Injectable()
export class MaintenanceMiddleware implements NestMiddleware {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly jwt: JwtService,
  ) {}

  async use(req: any, res: any, next: (error?: any) => void) {
    const path = String(req.originalUrl || req.url || '/').split('?')[0];
    if (req.method === 'OPTIONS' || isOpenDuringMaintenance(path)) return next();
    let state;
    try {
      state = await this.maintenance.state();
    } catch {
      return next();
    }
    if (!state.on || this.isAdmin(req)) return next();

    res.setHeader('Retry-After', String(MAINTENANCE_RETRY_AFTER));
    res.status(503).json({
      statusCode: 503,
      error: 'Service Unavailable',
      code: 'MAINTENANCE',
      message: state.message,
      until: state.until,
      retryAfter: MAINTENANCE_RETRY_AFTER,
    });
  }

  /** A valid token (signature checked) whose role is admin. No database read. */
  private isAdmin(req: any): boolean {
    const header = String(req.headers?.authorization || '');
    const [type, token] = header.split(' ');
    if (type !== 'Bearer' || !token) return false;
    try {
      const payload: any = this.jwt.verify(token);
      return payload?.role === 'admin' || payload?.role === 'superadmin';
    } catch {
      return false;
    }
  }
}

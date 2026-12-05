import { JwtService } from '@nestjs/jwt';
import { MaintenanceMiddleware, isOpenDuringMaintenance } from './maintenance.middleware';
import {
  MaintenanceService,
  combineMaintenance,
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_CACHE_MS,
} from './maintenance.service';

const OFF = { on: false, message: null, until: null, changedAt: null, changedBy: null };

describe('maintenance mode', () => {
  describe('switches', () => {
    it('is off when both switches are off', () => {
      expect(combineMaintenance(OFF, {}).on).toBe(false);
    });

    it('the environment switch alone turns it on, with its own message and time', () => {
      const s = combineMaintenance(OFF, {
        MAINTENANCE_MODE: '1',
        MAINTENANCE_MESSAGE: 'Fixing sync',
        MAINTENANCE_UNTIL: '2026-12-05T11:00:00Z',
      });
      expect(s).toMatchObject({ on: true, envOn: true, message: 'Fixing sync', until: '2026-12-05T11:00:00.000Z' });
    });

    it('the admin switch alone turns it on; empty message falls back to the default', () => {
      const s = combineMaintenance({ ...OFF, on: true, message: '  ' }, {});
      expect(s.on).toBe(true);
      expect(s.message).toBe(DEFAULT_MAINTENANCE_MESSAGE);
    });

    it('ignores a bad "until" time', () => {
      expect(combineMaintenance(OFF, { MAINTENANCE_MODE: 'true', MAINTENANCE_UNTIL: 'soon' }).until).toBeNull();
    });
  });

  describe('service', () => {
    const make = (value: any) => {
      const query = jest.fn(async (sql: string) => (sql.startsWith('SELECT') ? (value ? [{ value }] : []) : []));
      return { svc: new MaintenanceService({ query } as any), query };
    };

    it('reads the database at most once per cache window, however many requests', async () => {
      const { svc, query } = make({ on: true, message: 'Back soon' });
      await Promise.all([svc.state(), svc.state(), svc.state()]);
      await svc.state();
      expect(query.mock.calls.filter(([sql]) => sql.startsWith('SELECT'))).toHaveLength(1);
    });

    it('keeps the last known switch if the database fails', async () => {
      const { svc, query } = make({ on: true });
      expect((await svc.state()).on).toBe(true);
      query.mockImplementation(async () => {
        throw new Error('db down');
      });
      jest.spyOn(Date, 'now').mockReturnValue(Date.now() + MAINTENANCE_CACHE_MS + 1);
      expect((await svc.state()).on).toBe(true);
      jest.restoreAllMocks();
    });

    it('saving takes effect at once and writes the audit log', async () => {
      const { svc, query } = make(null);
      const s = await svc.setAdminSwitch('admin-1', { on: true, message: 'Upgrading', until: '2026-12-05T11:00:00Z' });
      expect(s.on).toBe(true);
      expect((await svc.publicState()).message).toBe('Upgrading');
      expect(query.mock.calls.some(([sql]) => sql.includes('admin_audit_logs'))).toBe(true);
    });
  });

  describe('middleware', () => {
    const jwt = new JwtService({ secret: 'test-secret' });
    const run = async (on: boolean, path: string, token?: string) => {
      const mw = new MaintenanceMiddleware({ state: async () => combineMaintenance({ ...OFF, on }, {}) } as any, jwt);
      const res: any = { headers: {} as any, statusCode: 200, body: null };
      res.setHeader = (k: string, v: string) => (res.headers[k] = v);
      res.status = (c: number) => ((res.statusCode = c), res);
      res.json = (b: any) => ((res.body = b), res);
      const next = jest.fn();
      await mw.use({ method: 'GET', originalUrl: path, headers: token ? { authorization: `Bearer ${token}` } : {} }, res, next);
      return { res, passed: next.mock.calls.length === 1 };
    };

    it('lets everything through when off', async () => {
      expect((await run(false, '/sync')).passed).toBe(true);
    });

    it('answers 503 MAINTENANCE for users when on', async () => {
      const user = jwt.sign({ sub: 'u1', role: 'user', typ: 'access' });
      const { res, passed } = await run(true, '/sync?since=1', user);
      expect(passed).toBe(false);
      expect(res.statusCode).toBe(503);
      expect(res.body).toMatchObject({ code: 'MAINTENANCE', retryAfter: 30 });
      expect(res.headers['Retry-After']).toBe('30');
    });

    it('lets admins through, but not a forged admin token', async () => {
      expect((await run(true, '/admin/stats', jwt.sign({ sub: 'a1', role: 'admin' }))).passed).toBe(true);
      expect((await run(true, '/admin/stats', jwt.sign({ sub: 'a2', role: 'superadmin' }))).passed).toBe(true);
      const forged = new JwtService({ secret: 'other' }).sign({ sub: 'x', role: 'admin' });
      expect((await run(true, '/admin/stats', forged)).passed).toBe(false);
    });

    it('keeps health, status, version check and sign-in open', async () => {
      for (const p of ['/', '/health', '/health/ready', '/app/status', '/app/version-check', '/auth/login', '/auth/refresh', '/auth/google']) {
        expect(isOpenDuringMaintenance(p)).toBe(true);
      }
      for (const p of ['/auth/signup', '/auth/profile', '/sync', '/admin/maintenance', '/app/statusx']) {
        expect(isOpenDuringMaintenance(p)).toBe(false);
      }
    });
  });
});

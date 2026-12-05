import { Controller, Get, INestApplication, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { MaintenanceMiddleware } from './maintenance.middleware';
import { MaintenanceService, combineMaintenance } from './maintenance.service';

/** The middleware runs in front of real routes, registered the same way as in AppModule. */
@Controller()
class DummyController {
  @Get('sync') sync() { return { ok: true }; }
  @Get('app/status') status() { return { ok: true }; }
  @Get() root() { return 'hi'; }
}

let on = true;
@Module({
  controllers: [DummyController],
  providers: [
    MaintenanceMiddleware,
    { provide: MaintenanceService, useValue: { state: async () => combineMaintenance({ on, message: null, until: null, changedAt: null, changedBy: null }, {}) } },
    { provide: JwtService, useValue: new JwtService({ secret: 's' }) },
  ],
})
class DummyModule implements NestModule {
  configure(c: MiddlewareConsumer) {
    c.apply(MaintenanceMiddleware).forRoutes('{*splat}');
  }
}

describe('maintenance middleware wiring', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [DummyModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());

  it('blocks routes, keeps open paths open, and lets admins in', async () => {
    on = true;
    const blocked = await request(app.getHttpServer()).get('/sync');
    expect(blocked.status).toBe(503);
    expect(blocked.body.code).toBe('MAINTENANCE');
    expect((await request(app.getHttpServer()).get('/app/status')).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/')).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/nope')).status).toBe(503);
    const admin = new JwtService({ secret: 's' }).sign({ sub: 'a', role: 'admin' });
    expect((await request(app.getHttpServer()).get('/sync').set('Authorization', `Bearer ${admin}`)).status).toBe(200);
    on = false;
    expect((await request(app.getHttpServer()).get('/sync')).status).toBe(200);
  });
});

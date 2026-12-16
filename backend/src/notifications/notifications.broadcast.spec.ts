jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));
jest.mock('./expo-push', () => ({
  ...jest.requireActual('./expo-push'),
  scheduleReceiptCheck: jest.fn(),
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Not } from 'typeorm';
import { NotificationsService } from './notifications.service';
import { Notification } from './entities/notification.entity';
import { NotificationLog } from './entities/notification-log.entity';
import { UserSignals } from './entities/user-signals.entity';
import { Broadcast } from './entities/broadcast.entity';
import { User } from '../users/entities/user.entity';
import { SignalsService } from './signals.service';
import { FieldCipherService } from '../crypto/field-cipher.service';

/** Stand-in for the user-key cipher: reversible, and plainly not the readable text. */
const fakeCipher = {
  encryptText: jest.fn(async (_u: string, _t: string, _c: string, _id: string, text: string) =>
    Buffer.from(Buffer.from(text, 'utf8').toString('base64')),
  ),
  decryptText: jest.fn(async (_u: string, _t: string, _c: string, _id: string, env: Buffer) =>
    Buffer.from(env.toString(), 'base64').toString('utf8'),
  ),
};

describe('NotificationsService - Live Broadcast Engine', () => {
  let service: NotificationsService;
  let broadcastRepo: any;
  let userRepo: any;
  let notificationRepo: any;
  let logRepo: any;
  let dataSource: any;

  beforeEach(async () => {
    broadcastRepo = {
      create: jest.fn((dto) => ({ ...dto })),
      save: jest.fn((item) => Promise.resolve({ id: 'bcast_test1', ...item })),
      findOne: jest.fn(),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          {
            id: 'bcast_101',
            title: 'Global Announcement',
            body: 'Hello everyone!',
            type: 'announcement',
            payload: {},
            createdAt: 1000,
            completedAt: 1005,
          },
        ]),
      })),
    };

    userRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'user_1',
        createdAt: 500,
        lastReadBroadcastAt: 0,
        pushToken: 'ExponentPushToken[abc12345]',
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      save: jest.fn(),
      createQueryBuilder: jest.fn(() => ({
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      })),
    };

    notificationRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      save: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 0 }),
    };

    logRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    dataSource = {
      query: jest.fn().mockImplementation((query: string) => {
        if (query.includes('COUNT(*)::int as total_users')) {
          return Promise.resolve([{ total_users: 1500, push_enabled_users: 1200 }]);
        }
        if (query.includes('UPDATE core.broadcasts SET status = \'processing\'')) {
          return Promise.resolve([
            {
              id: 'bcast_test1',
              title: 'Test Broadcast',
              body: 'Test Body',
              type: 'announcement',
              status: 'processing',
              last_processed_user_id: null,
            },
          ]);
        }
        if (query.includes('SELECT id, push_token FROM core.users')) {
          return Promise.resolve([]);
        }
        return Promise.resolve([]);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: getRepositoryToken(Notification), useValue: notificationRepo },
        { provide: getRepositoryToken(NotificationLog), useValue: logRepo },
        { provide: getRepositoryToken(User), useValue: userRepo },
        { provide: getRepositoryToken(Broadcast), useValue: broadcastRepo },
        {
          provide: SignalsService,
          useValue: {
            runSignalsDispatchJob: jest.fn(),
            evaluateUserSignals: jest.fn(),
            triggerUserDispatch: jest.fn(),
            withoutDeletedGoals: jest.fn(async (_u: string, list: any[]) => list),
          },
        },
        { provide: DataSource, useValue: dataSource },
        { provide: FieldCipherService, useValue: fakeCipher },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('calculates audience estimate without Redis commands', async () => {
    const estimate = await service.getAudienceEstimate();
    expect(estimate.totalUsers).toBe(1500);
    expect(estimate.pushEnabledUsers).toBe(1200);
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('COUNT(*)::int as total_users'),
    );
  });

  it('creates broadcast with idempotency and prevents duplicate sends', async () => {
    const existingBcast = { id: 'bcast_existing', title: 'Already sent' };
    broadcastRepo.findOne.mockResolvedValueOnce(existingBcast);

    const result = await service.createBroadcast({
      title: 'Hello',
      body: 'World',
      idempotencyKey: 'key_123',
    });

    expect(result).toBe(existingBcast);
    expect(broadcastRepo.save).not.toHaveBeenCalled();
  });

  it('creates a single database row for global broadcasts (protects Supabase quota)', async () => {
    broadcastRepo.findOne.mockResolvedValueOnce(null);

    const broadcast = await service.createBroadcast({
      title: 'Breaking Update',
      body: 'Important message for all users',
      type: 'announcement',
      createdBy: 'admin_1',
    });

    expect(broadcastRepo.save).toHaveBeenCalledTimes(1);
    expect(broadcast.title).toBe('Breaking Update');
    expect(broadcast.totalTargeted).toBe(1500);
  });

  it('merges global broadcasts with personal inbox and marks read status correctly', async () => {
    userRepo.findOne.mockResolvedValueOnce({
      id: 'user_1',
      createdAt: 500,
      lastReadBroadcastAt: 0,
    });

    const notifs = await service.getNotifications('user_1');
    expect(notifs.length).toBe(1);
    expect(notifs[0].id).toBe('bcast_101');
    expect(notifs[0].readStatus).toBe(false);
  });

  it('marks broadcast as read by bumping user lastReadBroadcastAt', async () => {
    broadcastRepo.findOne.mockResolvedValueOnce({
      id: 'bcast_101',
      createdAt: 1000,
      type: 'announcement',
      title: 'Test',
      body: 'Test',
      payload: {},
    });

    const res = await service.markAsRead('user_1', 'bcast_101');
    expect(res.id).toBe('bcast_101');
    expect(res.readStatus).toBe(true);
    expect(userRepo.createQueryBuilder).toHaveBeenCalled();
  });

  it('updates both personal notifications and broadcast watermark on markAllAsRead', async () => {
    const res = await service.markAllAsRead('user_1');
    expect(res.success).toBe(true);
    expect(notificationRepo.update).toHaveBeenCalled();
    expect(userRepo.update).toHaveBeenCalledWith(
      { id: 'user_1' },
      expect.objectContaining({ lastReadBroadcastAt: expect.any(Number) }),
    );
  });

  it('takes a push token off every other account when a phone registers it', async () => {
    userRepo.findOne.mockResolvedValueOnce({ id: 'user_b', pushToken: null });

    await service.registerPushToken('user_b', 'ExponentPushToken[phone1]');

    expect(userRepo.update).toHaveBeenCalledWith(
      { pushToken: 'ExponentPushToken[phone1]', id: Not('user_b') },
      { pushToken: null },
    );
    expect(userRepo.save).toHaveBeenCalledWith(expect.objectContaining({ pushToken: 'ExponentPushToken[phone1]' }));
  });

  it('clearing a token does not touch other accounts', async () => {
    userRepo.findOne.mockResolvedValueOnce({ id: 'user_b', pushToken: 'ExponentPushToken[phone1]' });

    await service.registerPushToken('user_b', null);

    expect(userRepo.update).not.toHaveBeenCalled();
    expect(userRepo.save).toHaveBeenCalledWith(expect.objectContaining({ pushToken: null }));
  });

  it('sends a broadcast once per phone even when two accounts hold the same token', async () => {
    dataSource.query.mockImplementation((query: string) => {
      if (query.includes("SET status = 'processing'")) {
        // Like the real driver: UPDATE ... RETURNING answers [rows, rowCount]
        return Promise.resolve([[{ id: 'bcast_dup', title: 'Hi', body: 'There', payload: {}, last_processed_user_id: null }], 1]);
      }
      if (query.includes('SELECT id, push_token')) {
        return Promise.resolve([
          { id: 'user_a', push_token: 'ExponentPushToken[shared]' },
          { id: 'user_b', push_token: 'ExponentPushToken[shared]' },
          { id: 'user_c', push_token: 'ExponentPushToken[other]' },
        ]);
      }
      return Promise.resolve([]);
    });
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ status: 'ok', id: 't1' }, { status: 'ok', id: 't2' }] }),
    });
    const realFetch = global.fetch;
    (global as any).fetch = fetchMock;
    try {
      await service.dispatchBroadcast('bcast_dup');
    } finally {
      (global as any).fetch = realFetch;
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body).map((m: any) => m.to);
    expect(sent).toEqual(['ExponentPushToken[shared]', 'ExponentPushToken[other]']);
  });

  it('sends the broadcast title, text and data to Expo (UPDATE ... RETURNING gives [rows, rowCount])', async () => {
    dataSource.query.mockImplementation((query: string) => {
      if (query.includes("SET status = 'processing'")) {
        return Promise.resolve([
          [{ id: 'bcast_t', title: 'Big update', body: 'New insights are here', payload: { screen: 'Home' }, last_processed_user_id: null }],
          1,
        ]);
      }
      if (query.includes('SELECT id, push_token')) {
        return Promise.resolve([{ id: 'user_a', push_token: 'ExponentPushToken[a]' }]);
      }
      return Promise.resolve([]);
    });
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ status: 'ok', id: 't1' }] }),
    });
    const realFetch = global.fetch;
    (global as any).fetch = fetchMock;
    try {
      await service.dispatchBroadcast('bcast_t');
    } finally {
      (global as any).fetch = realFetch;
    }

    const [msg] = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(msg).toEqual(
      expect.objectContaining({ title: 'Big update', body: 'New insights are here', data: { screen: 'Home' } }),
    );
  });

  it('does not send when another run already holds the broadcast', async () => {
    dataSource.query.mockImplementation((query: string) =>
      Promise.resolve(query.includes("SET status = 'processing'") ? [[], 0] : []),
    );
    const fetchMock = jest.fn();
    const realFetch = global.fetch;
    (global as any).fetch = fetchMock;
    try {
      await service.dispatchBroadcast('bcast_busy');
    } finally {
      (global as any).fetch = realFetch;
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(dataSource.query).not.toHaveBeenCalledWith(expect.stringContaining('SELECT id, push_token'), expect.anything());
  });
});

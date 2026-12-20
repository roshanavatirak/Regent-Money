jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));
jest.mock('pdf.js-extract', () => ({
  PDFExtract: class {
    extract = jest.fn();
  },
}));

jest.mock('../notifications/notifications.service', () => ({
  NotificationsService: class {
    sendNotification = jest.fn();
    resolveNotification = jest.fn();
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { SyncService, RejectOp } from './sync.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BankProfile } from './entities/bank-profile.entity';
import { Transaction } from './entities/transaction.entity';
import { BudgetDeclaration } from './entities/budget-declaration.entity';
import { SavingsGoal } from './entities/savings-goal.entity';
import { GoalHistory } from './entities/goal-history.entity';
import { NetWorthSnapshot } from './entities/net-worth-snapshot.entity';
import { IncomeRecord } from './entities/income-record.entity';
import { UserMerchantTag } from './entities/user-merchant-tag.entity';
import { BudgetTransactionExclusion } from './entities/budget-exclusion.entity';
import { User } from '../users/entities/user.entity';
import { AiService } from '../ai/ai.service';
import { RedisService } from '../redis/redis.service';
import { NotificationsService } from '../notifications/notifications.service';
import { FieldCipherService } from '../crypto/field-cipher.service';
import { setErasedRowsReady } from './erased-rows.util';

describe('SyncService - Offline Outbox (applyOutbox)', () => {
  let service: SyncService;
  let appliedOps: Map<string, { userId: string; appliedAt: Date }>;
  let mockTransactions: Map<string, any>;
  let mockIncomeRecords: Map<string, any>;
  let mockBankProfiles: Map<string, any>;
  let invalidateCacheCalls: string[];
  let erasedIds: Set<string>;
  let templateRules: Map<string, string>;

  beforeEach(async () => {
    appliedOps = new Map();
    mockTransactions = new Map();
    mockIncomeRecords = new Map();
    mockBankProfiles = new Map();
    invalidateCacheCalls = [];
    erasedIds = new Set();
    templateRules = new Map();

    // Pre-populate bank profile for tests
    mockBankProfiles.set('bank_hdfc_123', {
      id: 'bank_hdfc_123',
      user_id: 'user_A',
    });

    const mockEntityManager = {
      query: jest.fn(async (sql: string, params: any[] = []) => {
        const cleanSql = sql.replace(/\s+/g, ' ').trim();

        // Template answers ("remember for messages like this")
        if (cleanSql.includes('SELECT template_key FROM finance.')) {
          const table = cleanSql.includes('finance.transactions') ? mockTransactions : mockIncomeRecords;
          const row = table.get(params[0]);
          return row ? [{ template_key: row.template_key ?? null }] : [];
        }
        if (cleanSql.includes('INSERT INTO finance.sms_template_rules')) {
          templateRules.set(`${params[0]}:${params[1]}`, params[2]);
          return [];
        }

        // 0. Erased-row lookup (30-day purge)
        if (cleanSql.includes('FROM finance.erased_rows')) {
          return erasedIds.has(params[1]) ? [{ '?column?': 1 }] : [];
        }

        // 1. applied_ops INSERT
        if (cleanSql.includes('INSERT INTO finance.applied_ops')) {
          const [idemKey, userId] = params;
          if (appliedOps.has(idemKey)) {
            return []; // Conflict: DO NOTHING RETURNING 1 returns empty
          }
          appliedOps.set(idemKey, { userId, appliedAt: new Date() });
          return [{ '?column?': 1 }];
        }

        // 2. Lock row check (SELECT user_id, updated_at FROM ... WHERE id=$1 FOR UPDATE)
        if (cleanSql.includes('FOR UPDATE')) {
          const [id] = params;
          const table = cleanSql.includes('finance.transactions')
            ? mockTransactions
            : mockIncomeRecords;
          const row = table.get(id);
          return row ? [row] : [];
        }

        // 3. Bank profile check
        if (cleanSql.includes('SELECT 1 FROM core.bank_profiles')) {
          const [id, userId] = params;
          const bank = mockBankProfiles.get(id);
          if (bank && bank.user_id === userId) {
            return [{ '?column?': 1 }];
          }
          return [];
        }

        // 4. DELETE (tombstone)
        if (cleanSql.includes('SET is_deleted=true')) {
          const [id, userId, updatedAt, nextVer] = params;
          const table = cleanSql.includes('finance.transactions')
            ? mockTransactions
            : mockIncomeRecords;
          const row = table.get(id);
          if (row && row.user_id === userId) {
            row.is_deleted = true;
            row.updated_at = updatedAt;
            row.row_version = nextVer;
            return [{ '?column?': 1 }];
          }
          return [];
        }

        // 5. INSERT
        if (cleanSql.includes('INSERT INTO finance.transactions') || cleanSql.includes('INSERT INTO finance.income_records')) {
          const isTx = cleanSql.includes('finance.transactions');
          const table = isTx ? mockTransactions : mockIncomeRecords;
          const [id, userId, updatedAt, encAmount, encText, textIdx, ...vals] = params;
          if (table.has(id)) {
            return []; // insert race
          }
          const match = cleanSql.match(/\(([^)]+)\)\s+VALUES/i);
          const colNames = match ? match[1].split(',').map((c) => c.trim()) : [];
          const row: any = { is_deleted: false, id, user_id: userId, updated_at: updatedAt, enc_amount: encAmount };
          if (isTx) {
            row.enc_merchant = encText;
            row.merchant_idx = textIdx;
          } else {
            row.enc_source = encText;
            row.source_idx = textIdx;
          }
          // Map remaining dynamic values to dbCols (skipping the first 7 fixed columns in SQL)
          for (let i = 0; i < vals.length; i++) {
            const col = colNames[7 + i];
            if (col && col !== 'is_deleted' && col !== 'sms_id') {
              row[col] = vals[i];
            }
          }
          table.set(id, row);
          return [{ '?column?': 1 }];
        }

        // 6. UPDATE
        if (cleanSql.includes('UPDATE finance.transactions') || cleanSql.includes('UPDATE finance.income_records')) {
          const [id, userId, updatedAt, nextVer, encAmount, encText, textIdx, ...rest] = params;
          const isTx = cleanSql.includes('finance.transactions');
          const table = isTx ? mockTransactions : mockIncomeRecords;
          const row = table.get(id);
          const vals = rest.slice(0, rest.length - 1); // last is expectedRowVersion
          if (row && row.user_id === userId) {
            row.updated_at = updatedAt;
            row.row_version = nextVer;
            row.is_deleted = false;
            // Like the real table: an update writes the new encrypted copy
            if (encAmount) row.enc_amount = encAmount;
            row.amount = vals[0] ?? row.amount;
            row.category = vals[1] ?? row.category;
            if (isTx) {
              row.merchant = vals[2] ?? row.merchant;
              row.timestamp = vals[3] ?? row.timestamp;
            } else {
              row.source = vals[2] ?? row.source;
              row.timestamp = vals[3] ?? row.timestamp;
            }
            // Columns the positional mapping above doesn't know, read from "col=$n" in SET
            const setPart = cleanSql.split(/\bSET\b/i)[1]?.split(/\bWHERE\b/i)[0] || '';
            for (const m of setPart.matchAll(/(\w+)=\$(\d+)/g)) {
              if (m[1] === 'counterparty_id') row.counterparty_id = params[Number(m[2]) - 1];
              if (m[1] === 'bank_profile_id') row.bank_profile_id = params[Number(m[2]) - 1];
              if (m[1] === 'transfer_group_id') row.transfer_group_id = params[Number(m[2]) - 1];
            }
            if (setPart.includes('balance_moved=true')) row.balance_moved = true;
            return [{ '?column?': 1 }];
          }
          return [];
        }

        // 7. Account balance change from a manual entry
        if (cleanSql.includes('UPDATE core.bank_profiles')) {
          const [id, userId, delta] = params;
          const bank = mockBankProfiles.get(id);
          // Like the real query: a balance the bank stated at or after this time wins
          if (cleanSql.includes('balance_as_of < $4') && bank?.balance_as_of != null && bank.balance_as_of >= params[3]) {
            return [];
          }
          if (bank && bank.user_id === userId) {
            bank.current_balance = Math.round(((Number(bank.current_balance) || 0) + Number(delta)) * 100) / 100;
            return [{ '?column?': 1 }];
          }
          return [];
        }

        return [];
      }),
    };

    const mockDataSource = {
      transaction: jest.fn(async (cb: (m: any) => Promise<any>) => {
        const snapshotApplied = new Map(appliedOps);
        const snapshotTx = new Map(mockTransactions);
        const snapshotInc = new Map(mockIncomeRecords);
        try {
          return await cb(mockEntityManager);
        } catch (err) {
          appliedOps = snapshotApplied;
          mockTransactions = snapshotTx;
          mockIncomeRecords = snapshotInc;
          throw err;
        }
      }),
      query: jest.fn(),
    };

    const mockRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn(),
      create: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SyncService,
        { provide: DataSource, useValue: mockDataSource },
        { provide: getRepositoryToken(BankProfile), useValue: mockRepo },
        { provide: getRepositoryToken(Transaction), useValue: mockRepo },
        { provide: getRepositoryToken(BudgetDeclaration), useValue: mockRepo },
        { provide: getRepositoryToken(SavingsGoal), useValue: mockRepo },
        { provide: getRepositoryToken(GoalHistory), useValue: mockRepo },
        { provide: getRepositoryToken(NetWorthSnapshot), useValue: mockRepo },
        { provide: getRepositoryToken(IncomeRecord), useValue: mockRepo },
        { provide: getRepositoryToken(UserMerchantTag), useValue: mockRepo },
        { provide: getRepositoryToken(BudgetTransactionExclusion), useValue: mockRepo },
        { provide: getRepositoryToken(User), useValue: mockRepo },
        { provide: AiService, useValue: { parseStatement: jest.fn() } },
        {
          provide: RedisService,
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
            del: jest.fn(async (key: string) => {
              invalidateCacheCalls.push(key);
            }),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            sendNotification: jest.fn(),
            resolveNotification: jest.fn(),
          },
        },
        {
          provide: FieldCipherService,
          useValue: {
            // Reading a stored row back: the server now refuses instead of guessing ₹0 when a
            // row can't be decrypted, so the fake cipher must be able to read what it wrote.
            decryptTransactionFields: jest.fn().mockImplementation((_u, tx) =>
              Promise.resolve({ amount: Number(mockTransactions.get(tx.id)?.amount ?? 4000), paise: 0n, merchant: 'mock merchant', note: null }),
            ),
            decryptIncomeFields: jest.fn().mockImplementation((_u, inc) =>
              Promise.resolve({ amount: Number(mockIncomeRecords.get(inc.id)?.amount ?? 4000), paise: 0n, source: 'mock source', note: null }),
            ),
            encryptTransactionFields: jest.fn().mockImplementation((userId, id, data, currentVer) => {
              const rowVersion = currentVer != null ? currentVer + 1n : 1n;
              return Promise.resolve({
                encAmount: Buffer.from('mock_enc_amount'),
                encMerchant: Buffer.from('mock_enc_merchant'),
                encNote: null,
                merchantIdx: Buffer.from('mock_merchant_idx'),
                rowVersion,
              });
            }),
            encryptIncomeFields: jest.fn().mockImplementation((userId, id, data, currentVer) => {
              const rowVersion = currentVer != null ? currentVer + 1n : 1n;
              return Promise.resolve({
                encAmount: Buffer.from('mock_enc_amount'),
                encSource: Buffer.from('mock_enc_source'),
                encNote: null,
                sourceIdx: Buffer.from('mock_source_idx'),
                rowVersion,
              });
            }),
          },
        },
      ],
    }).compile();

    service = module.get<SyncService>(SyncService);
  });

  // Test 1: Replay
  it('1. Replay: POST the same batch twice returns duplicate on second pass and keeps 1 DB row', async () => {
    const op = {
      idemKey: 'op_replay_test_001',
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_manual_uuid_101',
      payload: {
        amount: 250.5,
        category: 'food',
        merchant: 'Swiggy',
        timestamp: Date.now(),
        bankProfileId: 'bank_hdfc_123',
      },
    };

    const first = await service.applyOutbox('user_A', [op]);
    expect(first.results).toEqual([{ idemKey: 'op_replay_test_001', status: 'applied' }]);
    expect(mockTransactions.has('tx_manual_uuid_101')).toBe(true);

    const second = await service.applyOutbox('user_A', [op]);
    expect(second.results).toEqual([{ idemKey: 'op_replay_test_001', status: 'duplicate' }]);
    expect(mockTransactions.size).toBe(1);
  });

  // Test 2: Foreign ID
  it('2. Foreign ID: Token A updating row owned by User B returns rejected: forbidden', async () => {
    // Seed User B's transaction
    mockTransactions.set('tx_manual_userB_row', {
      id: 'tx_manual_userB_row',
      user_id: 'user_B',
      amount: 1000,
      updated_at: 1000000,
      is_deleted: false,
    });

    const op = {
      idemKey: 'op_foreign_steal_002',
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_manual_userB_row',
      payload: {
        amount: 50,
        category: 'hacked',
        merchant: 'Attacker',
        timestamp: Date.now(),
      },
    };

    const res = await service.applyOutbox('user_A', [op]);
    expect(res.results).toEqual([{
      idemKey: 'op_foreign_steal_002',
      status: 'rejected',
      reason: 'forbidden',
    }]);

    // B's row remains untouched
    const bRow = mockTransactions.get('tx_manual_userB_row');
    expect(bRow.amount).toBe(1000);
    expect(bRow.user_id).toBe('user_B');
    // Rejected op must roll back applied_ops insertion
    expect(appliedOps.has('op_foreign_steal_002')).toBe(false);
  });

  // Test 3: Order preservation on error
  it('3. Order: If op 2 of 3 throws system error, returns [applied, retry, retry] and stops', async () => {
    let callCount = 0;
    (service as any).dataSource.transaction = jest.fn(async (cb) => {
      callCount++;
      if (callCount === 2) {
        throw new Error('Database connection lost');
      }
      return cb({
        query: jest.fn(async (sql, params) => {
          if (sql.includes('applied_ops')) {
            return [{ '?column?': 1 }];
          }
          if (sql.includes('FOR UPDATE')) return [];
          return [{ '?column?': 1 }];
        }),
      });
    });

    const ops = [
      { idemKey: 'op_batch_1', entity: 'transaction', op: 'upsert', entityId: 'tx_manual_01', payload: { amount: 10, category: 'food', merchant: 'A', timestamp: Date.now() } },
      { idemKey: 'op_batch_2', entity: 'transaction', op: 'upsert', entityId: 'tx_manual_02', payload: { amount: 20, category: 'food', merchant: 'B', timestamp: Date.now() } },
      { idemKey: 'op_batch_3', entity: 'transaction', op: 'upsert', entityId: 'tx_manual_03', payload: { amount: 30, category: 'food', merchant: 'C', timestamp: Date.now() } },
    ];

    const res = await service.applyOutbox('user_A', ops);
    expect(res.results).toEqual([
      { idemKey: 'op_batch_1', status: 'applied' },
      { idemKey: 'op_batch_2', status: 'retry' },
      { idemKey: 'op_batch_3', status: 'retry' },
    ]);
  });

  // Test 4: Stale update
  it('4. Stale: Older update on row with newer updatedAt is applied as a no-op', async () => {
    mockTransactions.set('tx_manual_row_stale', {
      id: 'tx_manual_row_stale',
      user_id: 'user_A',
      amount: 500,
      category: 'dining',
      merchant: 'Zomato',
      updated_at: 2000000,
      is_deleted: false,
    });

    const staleOp = {
      idemKey: 'op_stale_update_004',
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_manual_row_stale',
      payload: {
        amount: 250,
        category: 'food',
        merchant: 'Old Edit',
        updatedAt: 1500000, // Older than 2000000
      },
    };

    const res = await service.applyOutbox('user_A', [staleOp]);
    expect(res.results).toEqual([{ idemKey: 'op_stale_update_004', status: 'applied' }]);

    const row = mockTransactions.get('tx_manual_row_stale');
    expect(row.amount).toBe(500); // Unchanged
    expect(row.merchant).toBe('Zomato');
  });

  // Test 5: Future clock clamping
  it('5. Future clock: updatedAt set to year 2030 is clamped to <= now + 30s', async () => {
    const futureTime = Date.now() + 1000 * 60 * 60 * 24 * 365 * 4; // ~4 years ahead
    const nowBefore = Date.now();

    const op = {
      idemKey: 'op_future_clock_005',
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_manual_future_005',
      payload: {
        amount: 99,
        category: 'tech',
        merchant: 'Gadget',
        timestamp: Date.now(),
        updatedAt: futureTime,
      },
    };

    const res = await service.applyOutbox('user_A', [op]);
    expect(res.results).toEqual([{ idemKey: 'op_future_clock_005', status: 'applied' }]);

    const row = mockTransactions.get('tx_manual_future_005');
    expect(row.updated_at).toBeLessThanOrEqual(Date.now() + 30000);
    expect(row.updated_at).toBeGreaterThanOrEqual(nowBefore);
  });

  // Test 6: Bad data validation without 400
  it('6. Bad data: Rejects bad amount, bad string amount, future timestamp, bad prefix without 400', async () => {
    const now = Date.now();
    const badOps = [
      // 3 decimals
      { idemKey: 'bad_op_1', entity: 'transaction', op: 'upsert', entityId: 'tx_manual_b1', payload: { amount: 1.005, category: 'food', merchant: 'M', timestamp: now } },
      // string amount
      { idemKey: 'bad_op_2', entity: 'transaction', op: 'upsert', entityId: 'tx_manual_b2', payload: { amount: '250', category: 'food', merchant: 'M', timestamp: now } },
      // timestamp 1 year ahead
      { idemKey: 'bad_op_3', entity: 'transaction', op: 'upsert', entityId: 'tx_manual_b3', payload: { amount: 100, category: 'food', merchant: 'M', timestamp: now + 86400000 * 365 } },
      // bad prefix on insert
      { idemKey: 'bad_op_4', entity: 'transaction', op: 'upsert', entityId: 'sms_hijack_123', payload: { amount: 100, category: 'food', merchant: 'M', timestamp: now } },
      // missing category on insert
      { idemKey: 'bad_op_5', entity: 'transaction', op: 'upsert', entityId: 'tx_manual_b5', payload: { amount: 100, merchant: 'M', timestamp: now } },
    ];

    const res = await service.applyOutbox('user_A', badOps);
    expect(res.results).toEqual([
      { idemKey: 'bad_op_1', status: 'rejected', reason: 'bad_amount' },
      { idemKey: 'bad_op_2', status: 'rejected', reason: 'bad_amount' },
      { idemKey: 'bad_op_3', status: 'rejected', reason: 'bad_timestamp' },
      { idemKey: 'bad_op_4', status: 'rejected', reason: 'bad_id_prefix' },
      { idemKey: 'bad_op_5', status: 'rejected', reason: 'missing_category' },
    ]);
  });

  // Test 7: Delete then older upsert
  it('7. Delete then older upsert: Tombstone wins over older upsert', async () => {
    // 1. Insert row at T = 1000
    mockTransactions.set('tx_manual_del_test', {
      id: 'tx_manual_del_test',
      user_id: 'user_A',
      amount: 200,
      category: 'dining',
      merchant: 'Cafe',
      updated_at: 1000,
      is_deleted: false,
    });

    // 2. Delete row at T = 2000
    const deleteOp = {
      idemKey: 'op_delete_007',
      entity: 'transaction',
      op: 'delete',
      entityId: 'tx_manual_del_test',
      payload: { updatedAt: 2000 },
    };
    const delRes = await service.applyOutbox('user_A', [deleteOp]);
    expect(delRes.results[0].status).toBe('applied');
    expect(mockTransactions.get('tx_manual_del_test').is_deleted).toBe(true);

    // 3. Older upsert arrives with updatedAt = 1500
    const olderUpsertOp = {
      idemKey: 'op_older_upsert_007',
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_manual_del_test',
      payload: {
        amount: 300,
        category: 'dining',
        merchant: 'Cafe Renamed',
        updatedAt: 1500,
      },
    };
    const olderRes = await service.applyOutbox('user_A', [olderUpsertOp]);
    expect(olderRes.results[0].status).toBe('applied');

    // The row must remain tombstoned with original delete timestamp
    const finalRow = mockTransactions.get('tx_manual_del_test');
    expect(finalRow.is_deleted).toBe(true);
    expect(finalRow.updated_at).toBe(2000);
    expect(finalRow.amount).toBe(200); // Not updated
  });

  // Test 8: Concurrency with identical idemKey
  it('8. Concurrency: Parallel calls with same idemKey result in exactly 1 applied and 1 duplicate', async () => {
    const op = {
      idemKey: 'op_concurrent_key_008',
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_manual_conc_008',
      payload: {
        amount: 75,
        category: 'coffee',
        merchant: 'Starbucks',
        timestamp: Date.now(),
      },
    };

    const [res1, res2] = await Promise.all([
      service.applyOutbox('user_A', [op]),
      service.applyOutbox('user_A', [op]),
    ]);

    const statuses = [res1.results[0].status, res2.results[0].status].sort();
    expect(statuses).toEqual(['applied', 'duplicate']);
    expect(mockTransactions.size).toBe(1);
  });

  // Test 9: Income entity support
  it('9. Income entity: Inserts income record and sets source field properly', async () => {
    const op = {
      idemKey: 'op_income_009',
      entity: 'income',
      op: 'upsert',
      entityId: 'inc_manual_uuid_009',
      payload: {
        amount: 50000,
        category: 'salary',
        source: 'Acme Corp',
        timestamp: Date.now(),
        bankProfileId: 'bank_hdfc_123',
      },
    };

    const res = await service.applyOutbox('user_A', [op]);
    expect(res.results).toEqual([{ idemKey: 'op_income_009', status: 'applied' }]);
    expect(mockIncomeRecords.has('inc_manual_uuid_009')).toBe(true);

    const inc = mockIncomeRecords.get('inc_manual_uuid_009');
    expect(inc.enc_amount).toEqual(Buffer.from('mock_enc_amount'));
    expect(inc.enc_source).toEqual(Buffer.from('mock_enc_source'));
    expect(inc.category).toBe('salary');
    expect(inc.amount).toBeUndefined(); // Zero plaintext in DB
  });

  it('keeps "added by voice", ignores other sources, and an edit never changes it', async () => {
    const add = (n: number, detectedFrom: unknown) => ({
      idemKey: `op_voice_add_${n}`,
      entity: 'transaction',
      op: 'upsert',
      entityId: `tx_manual_voice_${n}`,
      payload: { amount: 50, category: 'food', merchant: 'Tea', timestamp: Date.now(), detectedFrom },
    });
    const res = await service.applyOutbox('user_A', [add(1, 'voice'), add(2, 'app:com.phonepe.app')]);
    expect(res.results.map((r: any) => r.status)).toEqual(['applied', 'applied']);
    expect(mockTransactions.get('tx_manual_voice_1').detected_from).toBe('voice');
    expect(mockTransactions.get('tx_manual_voice_2').detected_from).toBeUndefined();

    const spec = { table: 'finance.transactions', textField: 'merchant' };
    const edit = (service as any).validateOutboxPayload(spec, { category: 'food', detectedFrom: 'manual' }, false, Date.now());
    expect(edit).not.toHaveProperty('detectedFrom');
  });

  it('10. Balance: a manual spend and a manual income move the account balance once', async () => {
    mockBankProfiles.get('bank_hdfc_123').current_balance = 1000;
    const spend = {
      idemKey: 'op_balance_spend_010',
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_manual_balance_010',
      payload: { amount: 120, category: 'food', merchant: 'Chai', timestamp: Date.now(), bankProfileId: 'bank_hdfc_123' },
    };
    const income = {
      idemKey: 'op_balance_income_010',
      entity: 'income',
      op: 'upsert',
      entityId: 'inc_manual_balance_010',
      payload: { amount: 500, category: 'gift', source: 'Gift', timestamp: Date.now(), bankProfileId: 'bank_hdfc_123' },
    };

    await service.applyOutbox('user_A', [spend, income]);
    expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1380);

    // Replaying the same ops must not move the balance again
    await service.applyOutbox('user_A', [spend, income]);
    expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1380);
  });

  describe('A credit held back for review', () => {
    const T = 1_764_000_000_000;
    const held = () =>
      mockIncomeRecords.set('income_sms_rev', {
        id: 'income_sms_rev',
        user_id: 'user_A',
        amount: 270.4,
        updated_at: 1000,
        row_version: 1,
        bank_profile_id: 'bank_hdfc_123',
        is_deleted: false,
        status: 'needs_review',
        timestamp: T,
      });
    const answer = (key: string, op: 'upsert' | 'delete', payload: Record<string, unknown> = {}) => ({
      idemKey: key,
      entity: 'income',
      op,
      entityId: 'income_sms_rev',
      payload: { ...payload, updatedAt: Date.now() },
    });

    it('"Money in" adds its amount to the balance once', async () => {
      mockBankProfiles.get('bank_hdfc_123').current_balance = 1000;
      held();
      await service.applyOutbox('user_A', [answer('op_rev_in_1', 'upsert', { status: 'cleared', category: 'money_received' })]);
      expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1270.4);
      // The row is no longer under review: a later edit doesn't add it again
      mockIncomeRecords.get('income_sms_rev').status = 'cleared';
      await service.applyOutbox('user_A', [answer('op_rev_in_2', 'upsert', { status: 'cleared', category: 'salary' })]);
      expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1270.4);
    });

    it('"Money in" leaves a balance the bank stated at or after that SMS alone', async () => {
      Object.assign(mockBankProfiles.get('bank_hdfc_123'), { current_balance: 5400, balance_as_of: T });
      held();
      await service.applyOutbox('user_A', [answer('op_rev_in_3', 'upsert', { status: 'cleared' })]);
      expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(5400);
    });

    it('a remembered answer is saved for the SMS template', async () => {
      held();
      mockIncomeRecords.get('income_sms_rev').template_key = 'tpl_0a1b2c3d';
      await service.applyOutbox('user_A', [answer('op_rev_rule_1', 'delete', { rememberTemplate: true })]);
      expect(templateRules.get('user_A:tpl_0a1b2c3d')).toBe('not_money_in');

      held();
      mockIncomeRecords.get('income_sms_rev').template_key = 'tpl_0a1b2c3d';
      await service.applyOutbox('user_A', [answer('op_rev_rule_2', 'upsert', { status: 'cleared', rememberTemplate: true })]);
      expect(templateRules.get('user_A:tpl_0a1b2c3d')).toBe('money_in');
    });

    it('an older row flagged by the phone comes off the balance when it is not money in', async () => {
      mockBankProfiles.get('bank_hdfc_123').current_balance = 1270.4;
      held();
      mockIncomeRecords.get('income_sms_rev').status = 'needs_review_counted';
      await service.applyOutbox('user_A', [answer('op_rev_old_1', 'delete')]);
      expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1000);
    });

    it('"Not money in" deletes it without touching the balance', async () => {
      mockBankProfiles.get('bank_hdfc_123').current_balance = 1000;
      held();
      await service.applyOutbox('user_A', [answer('op_rev_out_1', 'delete')]);
      expect(mockIncomeRecords.get('income_sms_rev').is_deleted).toBe(true);
      expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1000);
    });
  });

  describe('A spend the phone doubted', () => {
    const doubted = () =>
      mockTransactions.set('tx_sms_rev', {
        id: 'tx_sms_rev',
        user_id: 'user_A',
        amount: 499,
        updated_at: 1000,
        row_version: 1,
        bank_profile_id: 'bank_hdfc_123',
        is_deleted: false,
        status: 'needs_review_counted',
        template_key: 'tpl_5e6f7a8b',
      });
    const answer = (key: string, op: 'upsert' | 'delete', payload: Record<string, unknown> = {}) => ({
      idemKey: key,
      entity: 'transaction',
      op,
      entityId: 'tx_sms_rev',
      payload: { ...payload, updatedAt: Date.now() },
    });

    it('"Not money out", remembered: the money comes back and the template is saved', async () => {
      mockBankProfiles.get('bank_hdfc_123').current_balance = 501;
      doubted();
      await service.applyOutbox('user_A', [answer('op_tx_rev_1', 'delete', { rememberTemplate: true })]);
      expect(mockTransactions.get('tx_sms_rev').is_deleted).toBe(true);
      expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1000);
      expect(templateRules.get('user_A:tpl_5e6f7a8b')).toBe('not_money_out');
    });

    it('"Money out", remembered: saved as money out, balance unchanged', async () => {
      mockBankProfiles.get('bank_hdfc_123').current_balance = 501;
      doubted();
      await service.applyOutbox('user_A', [answer('op_tx_rev_2', 'upsert', { status: 'cleared', rememberTemplate: true })]);
      expect(templateRules.get('user_A:tpl_5e6f7a8b')).toBe('money_out');
      expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(501);
    });

    it('without the box ticked nothing is saved', async () => {
      doubted();
      await service.applyOutbox('user_A', [answer('op_tx_rev_3', 'delete')]);
      expect(templateRules.size).toBe(0);
    });
  });

  it.each([
    ['income', false, 800],
    ['income', true, 1000],
    ['transaction', false, 1200],
    ['transaction', true, 1000],
  ] as const)('deletes a 200 %s with keepBalance=%s', async (entity, keepBalance, expected) => {
    const rows = entity === 'income' ? mockIncomeRecords : mockTransactions;
    const bank = mockBankProfiles.get('bank_hdfc_123');
    bank.current_balance = 1000;
    const entityId = 'manual_delete_toggle_001';
    rows.set(entityId, {
      id: entityId, user_id: 'user_A', amount: 200, updated_at: 1000,
      row_version: 1, bank_profile_id: 'bank_hdfc_123', is_deleted: false,
    });
    await service.applyOutbox('user_A', [{
      idemKey: 'op_delete_toggle_001', entity, op: 'delete', entityId,
      payload: { updatedAt: Date.now(), ...(keepBalance ? { keepBalance: true } : {}) },
    }]);
    expect(rows.get(entityId).is_deleted).toBe(true);
    expect(bank.current_balance).toBe(expected);
  });

  it('11. Balance: deleting a manual spend puts the money back, deleting it twice does not', async () => {
    mockBankProfiles.get('bank_hdfc_123').current_balance = 880;
    mockTransactions.set('tx_manual_del_011', {
      id: 'tx_manual_del_011',
      user_id: 'user_A',
      amount: 120,
      updated_at: 1000,
      row_version: 1,
      bank_profile_id: 'bank_hdfc_123',
      is_deleted: false,
    });
    const del = (key: string) => ({
      idemKey: key,
      entity: 'transaction',
      op: 'delete',
      entityId: 'tx_manual_del_011',
      payload: { updatedAt: Date.now() },
    });

    await service.applyOutbox('user_A', [del('op_balance_delete_011a')]);
    expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1000);

    await service.applyOutbox('user_A', [del('op_balance_delete_011b')]);
    expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(1000);
  });

  it('11b. Balance: editing the amount moves the balance by the difference, a category-only edit does not', async () => {
    mockBankProfiles.get('bank_hdfc_123').current_balance = 880;
    mockTransactions.set('tx_manual_edit_011', {
      id: 'tx_manual_edit_011',
      user_id: 'user_A',
      amount: 120,
      updated_at: 1000,
      row_version: 1,
      bank_profile_id: 'bank_hdfc_123',
      is_deleted: false,
    });
    const edit = (key: string, payload: Record<string, unknown>) => ({
      idemKey: key,
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_manual_edit_011',
      payload: { ...payload, updatedAt: Date.now() },
    });

    // 120 was spent; it is corrected to 50, so 70 goes back to the account
    await service.applyOutbox('user_A', [edit('op_balance_edit_011a', { amount: 50, category: 'food', merchant: 'Chai' })]);
    expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(950);

    // (this test's fake database doesn't keep the saved amount, so set what the real one holds)
    mockTransactions.get('tx_manual_edit_011').amount = 50;

    // Same amount, new category: the balance stays where it is
    await service.applyOutbox('user_A', [edit('op_balance_edit_011b', { amount: 50, category: 'travel', merchant: 'Chai' })]);
    expect(mockBankProfiles.get('bank_hdfc_123').current_balance).toBe(950);
  });

  it('12. Erased: an old offline edit for a row the 30-day purge erased does not bring it back', async () => {
    setErasedRowsReady(true);
    try {
      erasedIds.add('tx_manual_erased_012');
      const staleEdit = {
        idemKey: 'op_erased_edit_012',
        entity: 'transaction',
        op: 'upsert',
        entityId: 'tx_manual_erased_012',
        payload: { amount: 500, category: 'food', merchant: 'Old edit', timestamp: Date.now() - 40 * 86400000 },
      };
      const res = await service.applyOutbox('user_A', [staleEdit]);
      expect(res.results).toEqual([{ idemKey: 'op_erased_edit_012', status: 'applied' }]);
      expect(mockTransactions.has('tx_manual_erased_012')).toBe(false);

      // A genuinely new offline transaction (new ID) is still saved
      const newOffline = {
        idemKey: 'op_new_offline_012',
        entity: 'transaction',
        op: 'upsert',
        entityId: 'tx_manual_brand_new_012',
        payload: { amount: 120, category: 'food', merchant: 'Added offline', timestamp: Date.now() - 40 * 86400000 },
      };
      const res2 = await service.applyOutbox('user_A', [newOffline]);
      expect(res2.results[0].status).toBe('applied');
      expect(mockTransactions.has('tx_manual_brand_new_012')).toBe(true);
    } finally {
      setErasedRowsReady(false);
    }
  });

  it('Counterparty: linking an SMS row to a person stores the id, null unlinks it', async () => {
    mockTransactions.set('tx_sms_link01', {
      id: 'tx_sms_link01',
      user_id: 'user_A',
      amount: 4000,
      updated_at: 1000,
      row_version: 1,
      bank_profile_id: 'bank_hdfc_123',
      is_deleted: false,
    });
    const link = (key: string, counterpartyId: string | null) => ({
      idemKey: key,
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_sms_link01',
      payload: { counterpartyId, updatedAt: Date.now() },
    });

    const res = await service.applyOutbox('user_A', [link('op_cp_link_0001', 'contact_1731000000000_ab12c')]);
    expect(res.results).toEqual([{ idemKey: 'op_cp_link_0001', status: 'applied' }]);
    expect(mockTransactions.get('tx_sms_link01').counterparty_id).toBe('contact_1731000000000_ab12c');

    const unlink = await service.applyOutbox('user_A', [link('op_cp_unlink_002', null)]);
    expect(unlink.results).toEqual([{ idemKey: 'op_cp_unlink_002', status: 'applied' }]);
    expect(mockTransactions.get('tx_sms_link01').counterparty_id).toBeNull();
  });

  it('Counterparty: a malformed id is rejected', async () => {
    mockTransactions.set('tx_sms_link02', {
      id: 'tx_sms_link02',
      user_id: 'user_A',
      amount: 10,
      updated_at: 1000,
      row_version: 1,
      is_deleted: false,
    });
    const res = await service.applyOutbox('user_A', [
      {
        idemKey: 'op_cp_bad_00003',
        entity: 'transaction',
        op: 'upsert',
        entityId: 'tx_sms_link02',
        payload: { counterpartyId: "x'; DROP TABLE users;--", updatedAt: Date.now() },
      },
    ]);
    expect(res.results).toEqual([{ idemKey: 'op_cp_bad_00003', status: 'rejected', reason: 'bad_counterparty' }]);
  });

  it('Self transfer: tagging an SMS row stores its transfer group, null unlinks, junk is rejected', async () => {
    mockTransactions.set('tx_sms_xfer01', {
      id: 'tx_sms_xfer01',
      user_id: 'user_A',
      amount: 5000,
      updated_at: 1000,
      row_version: 1,
      bank_profile_id: 'bank_hdfc_123',
      is_deleted: false,
    });
    const op = (key: string, transferGroupId: string | null) => ({
      idemKey: key,
      entity: 'transaction',
      op: 'upsert',
      entityId: 'tx_sms_xfer01',
      payload: { category: 'self_transfer', transferGroupId, updatedAt: Date.now() },
    });

    const res = await service.applyOutbox('user_A', [op('op_xfer_link_01', 'xfer_mf3k2a9x7q')]);
    expect(res.results).toEqual([{ idemKey: 'op_xfer_link_01', status: 'applied' }]);
    expect(mockTransactions.get('tx_sms_xfer01').transfer_group_id).toBe('xfer_mf3k2a9x7q');

    await service.applyOutbox('user_A', [op('op_xfer_unlink2', null)]);
    expect(mockTransactions.get('tx_sms_xfer01').transfer_group_id).toBeNull();

    const bad = await service.applyOutbox('user_A', [op('op_xfer_bad_003', 'not a group')]);
    expect(bad.results).toEqual([{ idemKey: 'op_xfer_bad_003', status: 'rejected', reason: 'bad_transfer_group' }]);
  });

  describe('A row made from a payment notification', () => {
    const seed = (over: any = {}) => {
      mockBankProfiles.set('bank_hdfc_123', { id: 'bank_hdfc_123', user_id: 'user_A', current_balance: 1000 });
      mockBankProfiles.set('bank_sbi', { id: 'bank_sbi', user_id: 'user_A', current_balance: 500 });
      mockTransactions.set('tx_notif_1', {
        id: 'tx_notif_1', user_id: 'user_A', updated_at: 1, row_version: 1, amount: 4, category: 'misc', timestamp: 1,
        sms_id: 'notif_1', notif_id: 'notif_1', bank_profile_id: 'bank_hdfc_123', is_deleted: false, balance_moved: null, ...over,
      });
    };
    const run = (op: 'delete' | 'upsert', payload: any = {}) =>
      service.applyOutbox('user_A', [
        { idemKey: `op_notif_${Math.random()}`.slice(0, 40), entity: 'transaction', op, entityId: 'tx_notif_1', payload: { updatedAt: Date.now(), ...payload } },
      ]);
    const bal = (id: string) => mockBankProfiles.get(id).current_balance;

    it('delete gives back an amount that was counted', async () => {
      seed({ balance_moved: true });
      expect((await run('delete')).results[0].status).toBe('applied');
      expect(bal('bank_hdfc_123')).toBe(1004);
    });

    it('delete gives back nothing when it was never counted', async () => {
      seed();
      expect((await run('delete')).results[0].status).toBe('applied');
      expect(bal('bank_hdfc_123')).toBe(1000);
    });

    it('delete still gives back once its SMS completed it', async () => {
      seed({ content_id: 'sms_5', sms_id: 'sms_5' });
      await run('delete');
      expect(bal('bank_hdfc_123')).toBe(1004);
    });

    it('moving an uncounted row to another account takes it off that one only, and marks it', async () => {
      seed();
      await run('upsert', { amount: 4, bankProfileId: 'bank_sbi' });
      expect(bal('bank_hdfc_123')).toBe(1000);
      expect(bal('bank_sbi')).toBe(496);
      expect(mockTransactions.get('tx_notif_1').balance_moved).toBe(true);
    });

    it('moving a counted row gives it back to the old account', async () => {
      seed({ balance_moved: true });
      await run('upsert', { amount: 4, bankProfileId: 'bank_sbi' });
      expect(bal('bank_hdfc_123')).toBe(1004);
      expect(bal('bank_sbi')).toBe(496);
    });

    it('editing an uncounted row in place leaves the balance alone', async () => {
      seed();
      await run('upsert', { amount: 10 });
      expect(bal('bank_hdfc_123')).toBe(1000);
    });
  });
});

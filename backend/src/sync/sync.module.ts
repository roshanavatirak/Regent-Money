import { SyncVersionInterceptor } from './sync-version.interceptor';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SyncService } from './sync.service';
import { SyncController } from './sync.controller';
import { TombstonePurgeService } from './tombstone-purge.service';
import { SyncCanaryService } from './sync-canary.service';
import { BankProfile } from './entities/bank-profile.entity';
import { Transaction } from './entities/transaction.entity';
import { BudgetDeclaration } from './entities/budget-declaration.entity';
import { SavingsGoal } from './entities/savings-goal.entity';
import { GoalHistory } from './entities/goal-history.entity';
import { NetWorthSnapshot } from './entities/net-worth-snapshot.entity';
import { IncomeRecord } from './entities/income-record.entity';
import { UserMerchantTag } from './entities/user-merchant-tag.entity';
import { BudgetTransactionExclusion } from './entities/budget-exclusion.entity';
import { ScanAccountRule } from './entities/scan-account-rule.entity';
import { GlobalScanService } from './global-scan/global-scan.service';
import { AuthModule } from '../auth/auth.module';
import { User } from '../users/entities/user.entity';
import { AiModule } from '../ai/ai.module';
import { RedisModule } from '../redis/redis.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CryptoModule } from '../crypto/crypto.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      BankProfile,
      Transaction,
      BudgetDeclaration,
      SavingsGoal,
      GoalHistory,
      NetWorthSnapshot,
      IncomeRecord,
      UserMerchantTag,
      BudgetTransactionExclusion,
      ScanAccountRule,
      User,
    ]),
    AuthModule,
    AiModule,
    RedisModule,
    NotificationsModule,
    CryptoModule,
  ],
  providers: [SyncService, GlobalScanService, TombstonePurgeService, SyncVersionInterceptor, SyncCanaryService],
  controllers: [SyncController],
})
export class SyncModule {}

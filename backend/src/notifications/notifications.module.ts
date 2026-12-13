import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { KeepAliveService } from './keep-alive.service';
import { SignalsService } from './signals.service';
import { Notification } from './entities/notification.entity';
import { NotificationLog } from './entities/notification-log.entity';
import { UserSignals } from './entities/user-signals.entity';
import { Broadcast } from './entities/broadcast.entity';
import { User } from '../users/entities/user.entity';
import { Transaction } from '../sync/entities/transaction.entity';
import { BudgetDeclaration } from '../sync/entities/budget-declaration.entity';
import { SavingsGoal } from '../sync/entities/savings-goal.entity';
import { BankProfile } from '../sync/entities/bank-profile.entity';
import { IncomeRecord } from '../sync/entities/income-record.entity';
import { AuthModule } from '../auth/auth.module';
import { CryptoModule } from '../crypto/crypto.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Notification,
      NotificationLog,
      UserSignals,
      Broadcast,
      User,
      Transaction,
      BudgetDeclaration,
      SavingsGoal,
      BankProfile,
      IncomeRecord,
    ]),
    AuthModule,
    CryptoModule,
  ],
  providers: [NotificationsService, KeepAliveService, SignalsService],
  controllers: [NotificationsController],
  exports: [NotificationsService, SignalsService],
})
export class NotificationsModule {}


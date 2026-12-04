import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserKey } from './entities/user-key.entity';
import { Transaction } from '../sync/entities/transaction.entity';
import { IncomeRecord } from '../sync/entities/income-record.entity';
import { KmsService } from './kms.service';
import { FieldCipherService } from './field-cipher.service';
import { CryptoHealthService } from './crypto-health.service';
import { DataHealthService } from '../health/data-health.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserKey, Transaction, IncomeRecord]),
  ],
  // DataHealthService lives here because every module that reads amounts already imports this one
  providers: [KmsService, FieldCipherService, CryptoHealthService, DataHealthService],
  exports: [FieldCipherService, KmsService, CryptoHealthService, DataHealthService],
})
export class CryptoModule {}


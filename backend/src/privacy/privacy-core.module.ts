import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConsentService } from './consent.service';
import { SecurityLogService } from './security-log.service';
import { SecurityLogInterceptor } from './security-log.interceptor';

/**
 * The parts of the privacy duties that sign-in needs: consent records and the security log.
 * Depends on nothing but the database, so AuthModule can import it without a cycle.
 */
@Module({
  providers: [
    ConsentService,
    SecurityLogService,
    SecurityLogInterceptor,
    { provide: APP_INTERCEPTOR, useExisting: SecurityLogInterceptor },
  ],
  exports: [ConsentService, SecurityLogService],
})
export class PrivacyCoreModule {}

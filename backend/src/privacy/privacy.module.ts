import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminModule } from '../admin/admin.module';
import { MailModule } from '../mail/mail.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CryptoModule } from '../crypto/crypto.module';
import { PrivacyCoreModule } from './privacy-core.module';
import { PrivacyService } from './privacy.service';
import { AdminPrivacyController, PrivacyController } from './privacy.controller';

/** Data rights, nominee and breach notices. Sign-in's consent records live in PrivacyCoreModule. */
@Module({
  imports: [AuthModule, AdminModule, MailModule, NotificationsModule, CryptoModule, PrivacyCoreModule],
  controllers: [PrivacyController, AdminPrivacyController],
  providers: [PrivacyService],
})
export class PrivacyModule {}

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { VoiceService } from './voice.service';
import { AiStatusService } from './ai-status.service';
import { AdminAiServicesController, AiStatusController } from './ai-status.controller';
import { AuthModule } from '../auth/auth.module';
import { AdminModule } from '../admin/admin.module';
import { AdminVoiceAccuracyController, VoiceFeedbackController, VoiceFeedbackService } from './voice-feedback';

@Module({
  imports: [ConfigModule, AuthModule, AdminModule],
  controllers: [AiController, AiStatusController, AdminAiServicesController, VoiceFeedbackController, AdminVoiceAccuracyController],
  providers: [AiService, VoiceService, AiStatusService, VoiceFeedbackService],
  exports: [AiService, AiStatusService],
})
export class AiModule {}

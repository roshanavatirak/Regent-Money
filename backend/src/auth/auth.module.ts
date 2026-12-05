import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { User } from '../users/entities/user.entity';
import { MailModule } from '../mail/mail.module';
import { PrivacyCoreModule } from '../privacy/privacy-core.module';

import { TurnstileService } from './turnstile.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { TokenService } from './token.service';
import { RefreshToken } from './entities/refresh-token.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, RefreshToken]),
    MailModule,
    PrivacyCoreModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.get<string>('JWT_SECRET');
        const isProd = config.get<string>('NODE_ENV') === 'production';
        if (!secret || secret === 'default-jwt-secret-key-1234') {
          if (isProd) {
            throw new Error('FATAL: JWT_SECRET environment variable is missing or insecure. Refusing to boot in production.');
          }
        }
        return {
          secret: secret || 'default-jwt-secret-key-1234',
          // Default for older app versions: one 30-day token. Apps that support refresh get
          // 15-minute access tokens from TokenService instead.
          signOptions: { expiresIn: '30d' },
        };
      },
    }),
  ],
  providers: [AuthService, TurnstileService, JwtAuthGuard, TokenService],
  controllers: [AuthController],
  exports: [AuthService, TurnstileService, JwtModule, JwtAuthGuard, TokenService],
})
export class AuthModule {}

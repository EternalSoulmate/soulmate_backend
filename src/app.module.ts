import { Module } from '@nestjs/common';
import { HealthController } from './common/health/health.controller';
import { BullModule } from '@nestjs/bull';
import { DatabaseModule } from './common/databases/database.module';
import { AuthModule } from './auth/auth.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { EmotionModule } from './emotion/emotion.module';
import { UsersModule } from './users/users.module';
import { DiariesModule } from './diaries/diaries.module';
import { EmailModule } from './common/email/email.module';
import emailConfig from './common/email/email.config';
import { ConfigModule } from '@nestjs/config';
import { VideoSocketModule } from './socket/video/video.module';
import { LlmModule } from './socket/llm/llm.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import envConfig from './common/config/env.config';
import { SecurityModule } from './common/security/security.module';
import { getIntEnv } from './common/config/env.util';

@Module({
  imports: [
    EventEmitterModule.forRoot(),
    ConfigModule.forRoot({
      load: [emailConfig, envConfig],
      isGlobal: true,
    }),
    BullModule.forRoot({
      redis: {
        host: process.env.REDIS_HOST || 'localhost',
        port: getIntEnv('REDIS_PORT', 6379),
        password: process.env.REDIS_PASSWORD,
      },
    }),
    DatabaseModule,
    AuthModule,
    UsersModule,
    DiariesModule,
    EmailModule,
    EmotionModule,
    VideoSocketModule,
    LlmModule,
    SecurityModule,
  ],
  controllers: [AppController, HealthController],
  // RedisConnection은 DatabaseModule(@Global())이 이미 전역으로 제공하므로
  // 여기서 다시 provider로 등록하지 않는다 — 예전엔 AppModule/AuthModule이
  // 각자 별도로 등록해서 프로세스당 최소 3개의 독립 Redis 커넥션 풀이 열렸다.
  providers: [AppService],
})
export class AppModule {}

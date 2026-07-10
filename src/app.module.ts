import { Module } from '@nestjs/common';
import { HealthController } from './common/health/health.controller';
import { BullModule } from '@nestjs/bull';
import { DatabaseModule } from './common/databases/database.module';
import { FiltersModule } from './common/filters/filters.module';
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
import { RedisConnection } from './common/databases/redis/redisConnect';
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
    FiltersModule,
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
  providers: [AppService, RedisConnection],
})
export class AppModule {}

import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bull";
import { DatabaseModule } from "./common/databases/database.module";
import { FiltersModule } from "./common/filters/filters.module";
import { AuthModule } from "./auth/auth.module";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { EmotionModule } from "./emotion/emotion.module";
import { UsersModule } from "./users/users.module";
import { DiariesModule } from "./diaries/diaries.module";
import { EmailModule } from "./common/email/email.module";
import emailConfig from "./common/email/email.config";
import { ConfigModule } from "@nestjs/config";
import { VideoSocketModule } from "./socket/video/video.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [emailConfig],
    }),
    // Bull Queue Redis 연결
    BullModule.forRoot({
      redis: {
        host: process.env.REDIS_HOST || 'localhost',
        port: parseInt(process.env.REDIS_PORT) || 6379,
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
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

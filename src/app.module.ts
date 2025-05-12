import { Module } from "@nestjs/common";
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

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [emailConfig],
    }),
    DatabaseModule,
    FiltersModule,
    AuthModule,
    UsersModule,
    DiariesModule,
    EmailModule,
    EmotionModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

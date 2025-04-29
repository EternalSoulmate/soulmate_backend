import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { DatabaseModule } from "./common/databases/database.module";
import { FiltersModule } from "./common/filters/filters.module";
import { AuthModule } from "./auth/auth.module";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { UsersModule } from "./users/users.module";
import { EmailModule } from "./common/email/email.module";
import emailConfig from "./common/email/email.config";
import { BullMQModule } from "./bullmq/bullmq.module";
@Module({
  imports: [
    ConfigModule.forRoot({
      load: [emailConfig],
    }),
    DatabaseModule,
    FiltersModule,
    AuthModule,
    UsersModule,
    EmailModule,
    BullMQModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

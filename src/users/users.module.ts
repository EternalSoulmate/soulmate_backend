import { forwardRef, Module } from "@nestjs/common";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";
import { User } from "../common/databases/postgre/entity/user.entity";
import { TypeOrmModule } from "@nestjs/typeorm";
import { UsersRepository } from "./users.repository";
import { EmailModule } from "../common/email/email.module";
import { RedisConnection } from "../common/databases/redis/redisConnect";
import { AuthModule } from "../auth/auth.module";
import { ConfigModule } from "@nestjs/config";
@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    EmailModule,
    forwardRef(() => AuthModule),
    ConfigModule,
  ],
  controllers: [UsersController],
  providers: [UsersService, UsersRepository, RedisConnection],
  exports: [UsersService],
})
export class UsersModule {}

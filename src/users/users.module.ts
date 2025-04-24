import { forwardRef, Module } from "@nestjs/common";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";
import { User } from "../common/databases/postgre/entity/user.entity";
import { TypeOrmModule } from "@nestjs/typeorm";
import { UsersRepository } from "./users.repository";
import { EmailModule } from "../common/email/email.module";
import { AuthModule } from "../auth/auth.module";
import { ConfigModule } from "@nestjs/config";
import { LocalAuth } from "../common/databases/postgre/entity/localAuth.entity";
import { SocialAuth } from "../common/databases/postgre/entity/socialAuth.entity";
@Module({
  imports: [
    TypeOrmModule.forFeature([User]),

    EmailModule,
    forwardRef(() => AuthModule),
    ConfigModule,
    TypeOrmModule.forFeature([LocalAuth, SocialAuth]),
  ],
  controllers: [UsersController],
  providers: [UsersService, UsersRepository],
  exports: [UsersService],
})
export class UsersModule {}

import { forwardRef, Module, NestModule } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { AuthRepository } from "./repository/auth.repository";
import { AuthGuard } from "./common/auth.guard";
import { AuthKakaoService } from "./service/auth.kakao.service";
import { AuthGoogleService } from "./service/auth.google.service";
import { AuthAppleService } from "./service/auth.apple.service";
import { AuthJwtService } from "./service/auth.jwt.service";
import { AuthRedisService } from "./service/auth.redis.service";
import { UsersModule } from "../users/users.module";
import { User } from "../common/databases/postgre/entity/user.entity";

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    forwardRef(() => UsersModule),
    ConfigModule.forRoot(),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>("JWT_SECRET"),
        signOptions: {
          expiresIn: config.get<string>("JWT_ACCESS_EXPIRY", "1h"),
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    { provide: "IAuthRepository", useClass: AuthRepository },
    { provide: "IJwtService", useClass: AuthJwtService },
    AuthGuard,
    AuthJwtService,
    AuthKakaoService,
    AuthGoogleService,
    AuthAppleService,
    AuthRedisService,
  ],
  exports: [AuthService, AuthGuard, "IJwtService", AuthJwtService],
})
export class AuthModule {}


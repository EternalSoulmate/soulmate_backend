import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthRepository } from './repository/auth.repository';
import { AuthGuard } from './common/auth.guard';
import { AuthKakaoService } from './service/auth.kakao.service';
import { AuthGoogleService } from './service/auth.google.service';
import { AuthAppleService } from './service/auth.apple.service';
import { AuthJwtService } from './service/auth.jwt.service';
import { AuthRedisService } from './service/auth.redis.service';
import { User } from '../common/databases/postgre/entity/user.entity';
import { RedisConnection } from '../common/databases/redis/redisConnect';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    ConfigModule.forRoot(),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: config.get<string>('JWT_ACCESS_EXPIRY', '1h'),
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    { provide: 'IAuthRepository', useClass: AuthRepository },
    { provide: 'IJwtService', useClass: AuthJwtService },
    AuthGuard,
    AuthKakaoService,
    AuthGoogleService,
    AuthAppleService,
    AuthJwtService,
    AuthRedisService,
    RedisConnection,
  ],
  exports: [
    AuthService,
    AuthGuard,
    { provide: 'IJwtService', useClass: AuthJwtService },
  ],
})
export class AuthModule {}

import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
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

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    ConfigModule.forRoot(),
    // AuthJwtService는 access/refresh 토큰마다 서로 다른 secret/expiresIn을
    // sign()/verify() 호출 시점에 명시적으로 넘기므로(JWT_SECRET, 만료시간은
    // JWT_ACCESS_EXPIRES_IN/JWT_REFRESH_EXPIRES_IN), 여기서 모듈 레벨 기본값을
    // 설정해도 실제로는 전혀 쓰이지 않는다 — @nestjs/jwt의 JwtService(sign/verify
    // 메서드) DI만 필요하므로 옵션 없이 등록한다. (과거엔 여기에 실제로 쓰이지도
    // 않는 데다 이름마저 틀린 JWT_ACCESS_EXPIRY 환경변수를 읽는 죽은 설정이 있었다.)
    JwtModule.register({}),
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
  ],
  exports: [
    AuthService,
    AuthGuard,
    { provide: 'IJwtService', useClass: AuthJwtService },
  ],
})
export class AuthModule {}

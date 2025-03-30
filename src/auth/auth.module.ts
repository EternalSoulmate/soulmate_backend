import { Module, DynamicModule, NestModule } from '@nestjs/common';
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
import { UsersModule } from '../users/users.module';
import { User } from '../common/databases/postgre/entity/user.entity';
//import { CsrfMiddleware } from './middleware/csrf.middleware';

@Module({})
export class AuthModule implements NestModule {
  /**
   * 인증 모듈을 애플리케이션에서 사용하기 위한 설정을 반환합니다.
   * 소셜 로그인(카카오, 구글, 애플), JWT 인증, 보안 미들웨어 등을 포함한
   * 모든 인증 관련 기능(로그인, 토큰 관리)을 제공합니다.
   * @returns 동적 모듈 설정
   */
  static forRoot(): DynamicModule {
    return {
      module: AuthModule,
      imports: [
        TypeOrmModule.forFeature([User]),
        UsersModule,
        ConfigModule.forRoot(),
        JwtModule.registerAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({
            secret: config.get<string>('JWT_SECRET'),
            signOptions: { expiresIn: config.get<string>('JWT_ACCESS_EXPIRY', '1h') }
          })
        })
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
        AuthRedisService
      ],
      exports: [AuthService, AuthGuard]
    };
  }

  //configure(consumer: MiddlewareConsumer) {
  //  consumer.apply(CsrfMiddleware).forRoutes(AuthController);
  //}
} 
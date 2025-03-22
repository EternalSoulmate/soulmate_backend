import { MiddlewareConsumer, Module, DynamicModule, Provider, NestModule } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthRepository } from './repository/auth.repository';
import { AuthGuard } from './common/auth.guard';
import { AuthKakaoService } from './service/auth.kakao.service';
import { AuthGoogleService } from './service/auth.google.service';
import { AuthAppleService } from './service/auth.apple.service';
import { AuthJwtService } from './service/auth.jwt.service';
import { AuthRedisService } from './service/auth.redis.service';
import { IAuthSocialProvider } from './service/auth.service.interface';
import { SocialType } from './dto/common.dto';
import { CsrfMiddleware } from './middleware/csrf.middleware';

// 소셜 로그인 프로바이더 설정
const createSocialProvidersFactory = (): Provider => ({
  provide: 'SOCIAL_PROVIDERS',
  useFactory: (kakao: AuthKakaoService, google: AuthGoogleService, apple: AuthAppleService) => ({
    kakao, google, apple
  } as Record<SocialType, IAuthSocialProvider>),
  inject: [AuthKakaoService, AuthGoogleService, AuthAppleService]
});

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
        createSocialProvidersFactory(),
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

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CsrfMiddleware).forRoutes(AuthController);
  }
} 
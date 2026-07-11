import { Inject, Injectable, Logger } from '@nestjs/common';
import { IAuthRepository } from './repository/auth.repository.interface';
import {
  InvalidPasswordException,
  RefreshTokenEmailNotFoundException,
  RefreshTokenInvalidException,
  SocialLoginRequireCodeException,
  UnsupportedProviderException,
  EmailNotVerifiedException,
  UserNotFoundException,
  EmailRequiredException,
} from './common/auth.exception';
import { LoginDto, TokenInfo } from './dto/login.dto';
import { compare } from 'bcryptjs';
import { createHash } from 'crypto';
import { TokenProvider } from './dto/common.dto';
import { AuthKakaoService } from './service/auth.kakao.service';
import { AuthGoogleService } from './service/auth.google.service';
import { AuthAppleService } from './service/auth.apple.service';
import { AuthJwtService } from './service/auth.jwt.service';
import { IAuthService } from './service/auth.service.interface';
import { RedisConnection } from '../common/databases/redis/redisConnect';
import { AuthRedisService } from './service/auth.redis.service';
import { getIntEnv } from '../common/config/env.util';

@Injectable()
export class AuthService implements IAuthService {
  private readonly logger = new Logger(AuthService.name);

  private readonly loginLockoutSeconds = getIntEnv('LOGIN_LOCKOUT_TIME_SECONDS', 15 * 60);

  constructor(
    @Inject('IAuthRepository') private readonly authRepository: IAuthRepository,
    private readonly kakaoService: AuthKakaoService,
    private readonly googleService: AuthGoogleService,
    private readonly appleService: AuthAppleService,
    private readonly jwtService: AuthJwtService,
    private readonly redisConnection: RedisConnection,
    private readonly authRedisService: AuthRedisService,
  ) {}

  async login(loginDto: LoginDto): Promise<TokenInfo> {
    const rawEmail =
      loginDto.provider === 'email'
        ? loginDto.email
        : await this.getSocialEmail(loginDto.provider, loginDto.code);

    if (!rawEmail) {
      throw new EmailRequiredException();
    }

    // login-attempts:${email} rate-limit 키가 대소문자를 그대로 쓰면, 같은
    // 계정을 Test@a.com/test@a.com/TEST@a.com처럼 케이스만 바꿔가며 시도해
    // 잠금 임계값을 우회할 수 있다. User.email 저장/조회가 전부 소문자로
    // 정규화되어 있는 것과 짝을 맞춘다.
    const email = rawEmail.trim().toLowerCase();

    // Rate limiting: check failed login attempts
    const maxAttempts = getIntEnv('MAX_LOGIN_ATTEMPTS', 5);

    let lockoutTtl: number | null = null;
    try {
      const redis = this.redisConnection.getConnection();
      const attemptKey = `login-attempts:${email}`;
      const attempts = await redis.get(attemptKey);

      if (attempts && parseInt(attempts) >= maxAttempts) {
        lockoutTtl = await redis.ttl(attemptKey);
      }
    } catch (redisError) {
      this.logger.warn('Redis login attempt check failed, continuing:', redisError);
    }

    // 잠금 여부는 위 try/catch 밖에서 던진다. Redis 실패를 흡수하는 catch 안에서 던지면
    // 잠금 예외까지 "Redis 실패, 계속 진행"으로 함께 삼켜져 잠금 자체가 무력화된다.
    if (lockoutTtl !== null) {
      this.logger.warn(`Login blocked for ${email}: too many attempts. TTL: ${lockoutTtl}s`);
      throw new InvalidPasswordException(
        `로그인 시도 횟수 초과로 ${Math.ceil(lockoutTtl / 60)}분 동안 차단되었습니다.`,
      );
    }

    const user = await this.authRepository.findUserbyEmail(email);
    if (!user) {
      await this.recordFailedLoginAttempt(email);
      this.logger.warn(`Login failed: User not found for email ${email}`);
      throw new UserNotFoundException();
    }

    // 이메일 로그인인 경우 비밀번호 검증. password가 `@IsOptional()`인 DTO라
    // `&& loginDto.password`로 truthy 체크만 하면 password를 아예 안 보낸 요청은
    // 이 블록 전체를 건너뛰어 검증 없이 토큰이 발급되는 인증 우회가 있었다
    // (이메일만 알면 그 계정으로 로그인 가능했음). provider가 email이면 password
    // 존재 여부와 무관하게 항상 이 블록에 들어오도록 고쳤다.
    if (loginDto.provider === 'email') {
      if (!loginDto.password) {
        await this.recordFailedLoginAttempt(email);
        this.logger.warn(`Login failed: No password provided for ${email}`);
        throw new InvalidPasswordException();
      }
      if (!user.localAccount || !user.localAccount.password) {
        await this.recordFailedLoginAttempt(email);
        this.logger.warn(`Login failed: No local account found for ${email}`);
        throw new InvalidPasswordException();
      }
      try {
        await this.validatePassword(user.localAccount.password, loginDto.password);
      } catch (error) {
        await this.recordFailedLoginAttempt(email);
        throw error;
      }
    }

    if (!user.isVerified) {
      await this.recordFailedLoginAttempt(email);
      this.logger.warn(`Login failed: Email not verified for ${email}`);
      throw new EmailNotVerifiedException();
    }

    // Clear failed login attempts on successful login
    try {
      const redis = this.redisConnection.getConnection();
      await redis.del(`login-attempts:${email}`);
    } catch (redisError) {
      this.logger.warn('Failed to clear login attempts:', redisError);
    }

    const tokenInfo = await this.jwtService.getJwtToken(
      email,
      user.id,
      loginDto.provider,
    );

    await this.authRedisService.saveRefreshToken(
      user.id,
      tokenInfo.refreshToken,
      this.jwtService.getRefreshTokenTtlSeconds(),
    );

    this.logger.log(`User logged in successfully: ${email}`);
    return tokenInfo;
  }

  private async recordFailedLoginAttempt(email: string): Promise<void> {
    try {
      const redis = this.redisConnection.getConnection();
      const attemptKey = `login-attempts:${email}`;
      const attempts = await redis.incr(attemptKey);
      
      if (attempts === 1) {
        // First attempt, set expiry
        await redis.expire(attemptKey, this.loginLockoutSeconds);
      }
      
      this.logger.warn(`Failed login attempt ${attempts} for ${email}`);
    } catch (redisError) {
      this.logger.warn('Failed to record login attempt:', redisError);
    }
  }

  async validatePassword(
    findPassword: string,
    loginPassword: string,
  ): Promise<void> {
    const firstHash: string = createHash('sha256')
      .update(loginPassword)
      .digest('hex');

    const isMatch = await compare(
      Buffer.from(firstHash, 'utf8').toString(),
      findPassword,
    );
    if (!isMatch) {
      throw new InvalidPasswordException();
    }
  }

  async checkAuth(userId: string): Promise<boolean> {
    try {
      const user = await this.authRepository.findUserbyEmail(userId);
      return !!user;
    } catch (error) {
      return false;
    }
  }

  async getSocialEmail(provider: TokenProvider, code: string | undefined): Promise<string> {
    if (!code) {
      throw new SocialLoginRequireCodeException();
    }

    // 코드 재사용 방지: 블랙리스트 체크
    let codeAlreadyUsed = false;
    try {
      const redis = this.redisConnection.getConnection();
      const isUsed = await redis.get(`social-code:${code}`);
      if (isUsed) {
        codeAlreadyUsed = true;
      }
    } catch (redisError) {
      // Redis 실패 시 계속 진행 (데그레이디드 모드)
      this.logger.warn('Redis code check failed, continuing:', redisError);
    }

    // 재사용 거부는 위 try/catch 밖에서 던진다. catch 안에서 던지면 "Redis 실패, 계속 진행"
    // 처리에 함께 흡수되어 코드 재사용 방지 자체가 무력화된다.
    if (codeAlreadyUsed) {
      this.logger.warn(`Social login code already used: ${code}`);
      throw new SocialLoginRequireCodeException();
    }

    let email: string;
    switch (provider) {
      case 'kakao':
        email = await this.kakaoService.getSocialEmail(code);
        break;
      case 'google':
        email = await this.googleService.getSocialEmail(code);
        break;
      case 'apple':
        email = await this.appleService.getSocialEmail(code);
        break;
      default:
        throw new UnsupportedProviderException();
    }

    // 코드 사용 후 블랙리스트에 추가 (5분간 유효)
    try {
      const redis = this.redisConnection.getConnection();
      await redis.set(`social-code:${code}`, '1', 'EX', 300);
    } catch (redisError) {
      this.logger.warn('Failed to blacklist social code:', redisError);
    }

    return email;
  }

  async refresh(refreshToken: string): Promise<TokenInfo> {
    let email: string;

    try {
      const payload = await this.jwtService.verifyToken(refreshToken);
      if (payload.type !== 'refresh') {
        this.logger.warn('Access token was used as a refresh token');
        throw new RefreshTokenInvalidException();
      }
      email = payload.email;
    } catch (error) {
      if (error instanceof RefreshTokenInvalidException) {
        throw error;
      }
      this.logger.warn('Refresh token verification failed');
      throw new RefreshTokenInvalidException();
    }

    if (!email) {
      this.logger.warn('Refresh token missing email');
      throw new RefreshTokenEmailNotFoundException();
    }

    const isBlacklisted = await this.authRedisService.isTokenBlacklisted(refreshToken);
    if (isBlacklisted) {
      this.logger.warn(`Refresh failed: token is blacklisted for ${email}`);
      throw new RefreshTokenInvalidException();
    }

    // 유효성 확인(GET)과 폐기(DEL)를 원자적으로 묶는다 — 예전엔 별개의
    // getUserIdByRefreshToken(GET) 후 removeRefreshToken(DEL) 두 단계였는데,
    // 그 사이 시간차 동안 같은 토큰으로 거의 동시에 두 번 요청하면 둘 다 GET을
    // 통과해 각각 새 토큰 쌍을 발급받을 수 있었다(토큰 회전이 도난 탐지 수단으로
    // 기능하지 못함). 먼저 도착한 요청만 userId를 받고, 나중 요청은 null을 받아
    // 거부되도록 고쳤다.
    const trackedUserId = await this.authRedisService.getUserIdByRefreshTokenAndInvalidate(refreshToken);
    if (!trackedUserId) {
      this.logger.warn(`Refresh failed: token is not tracked/already used for ${email}`);
      throw new RefreshTokenInvalidException();
    }

    const user = await this.authRepository.findUserbyEmail(email);
    if (!user) {
      this.logger.warn(`Refresh failed: User not found for ${email}`);
      throw new UserNotFoundException();
    }

    // 위에서 이미 원자적으로 폐기됐으므로 별도 removeRefreshToken 호출이 필요 없다.
    const tokenInfo = await this.jwtService.getJwtToken(email, user.id, 'email');
    await this.authRedisService.saveRefreshToken(
      user.id,
      tokenInfo.refreshToken,
      this.jwtService.getRefreshTokenTtlSeconds(),
    );

    this.logger.log(`Token refreshed successfully for ${email}`);
    return tokenInfo;
  }

  async logout(accessToken: string, refreshToken: string): Promise<void> {
    try {
      const payload = await this.jwtService.verifyToken(accessToken);

      try {
        // Access token을 블랙리스트에 추가 (만료 시간까지)
        const ttl = payload.exp ? payload.exp - Math.floor(Date.now() / 1000) : 0;
        if (ttl > 0) {
          await this.authRedisService.addTokenToBlacklist(accessToken, ttl);
        }

        // Refresh token은 추적 목록에서 제거해 재사용을 막는다.
        await this.authRedisService.removeRefreshToken(refreshToken);

        this.logger.log('User logged out successfully');
      } catch (redisError) {
        this.logger.error(`Redis error during logout: ${redisError}`);
        // Redis 실패 시에도 로그아웃은 성공한 것으로 처리 (데그레이디드 모드)
      }
    } catch (error) {
      // 토큰이 이미 만료된 경우 무시
      this.logger.warn(`Logout token verification failed: ${error}`);
    }
  }
}

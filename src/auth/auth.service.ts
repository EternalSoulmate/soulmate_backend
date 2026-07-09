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

@Injectable()
export class AuthService implements IAuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject('IAuthRepository') private readonly authRepository: IAuthRepository,
    private readonly kakaoService: AuthKakaoService,
    private readonly googleService: AuthGoogleService,
    private readonly appleService: AuthAppleService,
    private readonly jwtService: AuthJwtService,
    private readonly redisConnection: RedisConnection,
  ) {}

  async login(loginDto: LoginDto): Promise<TokenInfo> {
    const email =
      loginDto.provider === 'email'
        ? loginDto.email
        : await this.getSocialEmail(loginDto.provider, loginDto.code);

    // Rate limiting: check failed login attempts
    const maxAttempts = Number(process.env.MAX_LOGIN_ATTEMPTS) || 5;
    const lockoutTime = Number(process.env.LOGIN_LOCKOUT_TIME) || 15 * 60 * 1000; // 15 minutes

    try {
      const redis = this.redisConnection.getConnection();
      const attemptKey = `login-attempts:${email}`;
      const attempts = await redis.get(attemptKey);
      
      if (attempts && parseInt(attempts) >= maxAttempts) {
        const ttl = await redis.ttl(attemptKey);
        this.logger.warn(`Login blocked for ${email}: too many attempts (${attempts}). TTL: ${ttl}s`);
        throw new InvalidPasswordException(`로그인 시도 횟수 초과로 ${Math.ceil(ttl / 60)}분 동안 차단되었습니다.`);
      }
    } catch (redisError) {
      this.logger.warn('Redis login attempt check failed, continuing:', redisError);
    }

    const user = await this.authRepository.findUserbyEmail(email);
    if (!user) {
      await this.recordFailedLoginAttempt(email);
      this.logger.warn(`Login failed: User not found for email ${email}`);
      throw new UserNotFoundException();
    }

    // 이메일 로그인인 경우 비밀번호 검증
    if (loginDto.provider === 'email' && loginDto.password) {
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
        await redis.expire(attemptKey, 15 * 60); // 15 minutes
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

  async getSocialEmail(provider: TokenProvider, code: string): Promise<string> {
    if (!code) {
      throw new SocialLoginRequireCodeException();
    }

    // 코드 재사용 방지: 블랙리스트 체크
    try {
      const redis = this.redisConnection.getConnection();
      const isUsed = await redis.get(`social-code:${code}`);
      if (isUsed) {
        this.logger.warn(`Social login code already used: ${code}`);
        throw new SocialLoginRequireCodeException();
      }
    } catch (redisError) {
      // Redis 실패 시 계속 진행 (데그레이디드 모드)
      this.logger.warn('Redis code check failed, continuing:', redisError);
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
      email = payload.email;
    } catch (error) {
      this.logger.warn('Refresh token verification failed');
      throw new RefreshTokenInvalidException();
    }

    if (!email) {
      this.logger.warn('Refresh token missing email');
      throw new RefreshTokenEmailNotFoundException();
    }

    const user = await this.authRepository.findUserbyEmail(email);
    if (!user) {
      this.logger.warn(`Refresh failed: User not found for ${email}`);
      throw new UserNotFoundException();
    }

    this.logger.log(`Token refreshed successfully for ${email}`);
    return this.jwtService.getJwtToken(email, user.id, 'email');
  }

  async logout(accessToken: string, refreshToken: string): Promise<void> {
    try {
      const payload = await this.jwtService.verifyToken(accessToken);

      try {
        const redis = this.redisConnection.getConnection();

        // Access token을 블랙리스트에 추가 (만료 시간까지)
        const ttl = payload.exp ? payload.exp - Math.floor(Date.now() / 1000) : 0;
        if (ttl > 0) {
          await redis.set(`blacklist:${accessToken}`, '1', 'EX', ttl);
        }

        // Refresh token을 블랙리스트에 추가 (7일)
        await redis.set(`blacklist:${refreshToken}`, '1', 'EX', 7 * 24 * 60 * 60);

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

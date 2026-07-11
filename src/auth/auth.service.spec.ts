import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { AuthKakaoService } from './service/auth.kakao.service';
import { AuthGoogleService } from './service/auth.google.service';
import { AuthAppleService } from './service/auth.apple.service';
import { AuthJwtService } from './service/auth.jwt.service';
import { AuthRedisService } from './service/auth.redis.service';
import { RedisConnection } from '../common/databases/redis/redisConnect';
import {
  InvalidPasswordException,
  RefreshTokenInvalidException,
  RefreshTokenEmailNotFoundException,
  UserNotFoundException,
  EmailNotVerifiedException,
  SocialLoginRequireCodeException,
  UnsupportedProviderException,
} from './common/auth.exception';

describe('AuthService', () => {
  let authService: AuthService;

  const mockAuthRepository = {
    findUserbyEmail: jest.fn(),
  };

  const mockRedis = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
    incr: jest.fn(),
    expire: jest.fn(),
    ttl: jest.fn(),
  };

  const mockRedisConnection = {
    getConnection: jest.fn().mockReturnValue(mockRedis),
  };

  const mockJwtService = {
    getJwtToken: jest.fn(),
    verifyToken: jest.fn(),
    getRefreshTokenTtlSeconds: jest.fn().mockReturnValue(604800),
  };

  const mockAuthRedisService = {
    saveRefreshToken: jest.fn(),
    removeRefreshToken: jest.fn(),
    isTokenBlacklisted: jest.fn().mockResolvedValue(false),
    getUserIdByRefreshToken: jest.fn(),
    getUserIdByRefreshTokenAndInvalidate: jest.fn(),
    addTokenToBlacklist: jest.fn(),
  };

  const mockKakaoService = { getSocialEmail: jest.fn() };
  const mockGoogleService = { getSocialEmail: jest.fn() };
  const mockAppleService = { getSocialEmail: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedisConnection.getConnection.mockReturnValue(mockRedis);
    mockAuthRedisService.isTokenBlacklisted.mockResolvedValue(false);
    mockRedis.get.mockResolvedValue(null);
    mockRedis.incr.mockResolvedValue(1);
    mockRedis.ttl.mockResolvedValue(-1);

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: 'IAuthRepository', useValue: mockAuthRepository },
        { provide: AuthKakaoService, useValue: mockKakaoService },
        { provide: AuthGoogleService, useValue: mockGoogleService },
        { provide: AuthAppleService, useValue: mockAppleService },
        { provide: AuthJwtService, useValue: mockJwtService },
        { provide: RedisConnection, useValue: mockRedisConnection },
        { provide: AuthRedisService, useValue: mockAuthRedisService },
      ],
    }).compile();

    authService = moduleRef.get(AuthService);
  });

  describe('login', () => {
    // 회귀 테스트: localAccount relation이 로드된 경우, 정상적인 비밀번호로 로그인이 성공해야 한다.
    // (과거 버그: 리포지토리가 localAccount를 로드하지 않아 이 케이스가 항상 실패했음)
    it('logs in successfully with a correctly loaded local account and matching password', async () => {
      const plainPassword = 'P@ssword123';
      const firstHash = createHash('sha256').update(plainPassword).digest('hex');
      const storedHash = await bcrypt.hash(firstHash, 4);

      mockRedis.get.mockResolvedValue(null);
      mockAuthRepository.findUserbyEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        isVerified: true,
        localAccount: { password: storedHash },
      });
      mockJwtService.getJwtToken.mockResolvedValue({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        tokenProvider: 'email',
      });

      const result = await authService.login({
        provider: 'email',
        email: 'test@example.com',
        password: plainPassword,
      } as never);

      expect(result.accessToken).toBe('access-token');
      expect(mockAuthRedisService.saveRefreshToken).toHaveBeenCalledWith(
        'user-1',
        'refresh-token',
        604800,
      );
    });

    // 회귀 테스트: password 필드를 아예 안 보내면(옵셔널 DTO 필드) 서비스의
    // `provider === 'email' && loginDto.password` truthy 체크가 false가 되어
    // 비밀번호 검증 블록 전체를 건너뛰고 그냥 토큰을 발급해주던 인증 우회 버그가 있었다.
    it('rejects an email-provider login with no password instead of skipping verification', async () => {
      mockRedis.get.mockResolvedValue(null);
      mockAuthRepository.findUserbyEmail.mockResolvedValue({
        id: 'user-1',
        email: 'victim@example.com',
        isVerified: true,
        localAccount: { password: 'some-hash' },
      });

      await expect(
        authService.login({
          provider: 'email',
          email: 'victim@example.com',
        } as never),
      ).rejects.toThrow(InvalidPasswordException);
      expect(mockJwtService.getJwtToken).not.toHaveBeenCalled();
    });

    it('rejects login when the local account has no password set', async () => {
      mockRedis.get.mockResolvedValue(null);
      mockAuthRepository.findUserbyEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        isVerified: true,
        localAccount: undefined,
      });

      await expect(
        authService.login({
          provider: 'email',
          email: 'test@example.com',
          password: 'whatever',
        } as never),
      ).rejects.toThrow(InvalidPasswordException);
    });

    it('rejects login when the password does not match', async () => {
      const storedHash = await bcrypt.hash('some-other-hash', 4);
      mockRedis.get.mockResolvedValue(null);
      mockAuthRepository.findUserbyEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        isVerified: true,
        localAccount: { password: storedHash },
      });

      await expect(
        authService.login({
          provider: 'email',
          email: 'test@example.com',
          password: 'wrong-password',
        } as never),
      ).rejects.toThrow(InvalidPasswordException);
    });

    // 회귀 테스트: 잠금 예외를 redis try/catch 안에서 던지면 "Redis 실패, 계속 진행" 처리에
    // 흡수되어 잠금 자체가 무력화되는 버그가 있었다 (수정: 판정을 try/catch 밖으로 분리).
    it('rejects login once the failed-attempt count reaches the max, without checking the password', async () => {
      mockRedis.get.mockResolvedValue('5');
      mockRedis.ttl.mockResolvedValue(300);

      await expect(
        authService.login({
          provider: 'email',
          email: 'test@example.com',
          password: 'whatever',
        } as never),
      ).rejects.toThrow(InvalidPasswordException);
      expect(mockAuthRepository.findUserbyEmail).not.toHaveBeenCalled();
    });

    it('still allows login when the Redis attempt-count check itself fails (degraded mode)', async () => {
      mockRedis.get.mockRejectedValue(new Error('redis down'));
      const plainPassword = 'P@ssword123';
      const firstHash = createHash('sha256').update(plainPassword).digest('hex');
      const storedHash = await bcrypt.hash(firstHash, 4);
      mockAuthRepository.findUserbyEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        isVerified: true,
        localAccount: { password: storedHash },
      });
      mockJwtService.getJwtToken.mockResolvedValue({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        tokenProvider: 'email',
      });

      const result = await authService.login({
        provider: 'email',
        email: 'test@example.com',
        password: plainPassword,
      } as never);

      expect(result.accessToken).toBe('access-token');
    });

    it('throws UserNotFoundException and records a failed attempt when the user does not exist', async () => {
      mockAuthRepository.findUserbyEmail.mockResolvedValue(null);

      await expect(
        authService.login({
          provider: 'email',
          email: 'ghost@example.com',
          password: 'whatever',
        } as never),
      ).rejects.toThrow(UserNotFoundException);
      expect(mockRedis.incr).toHaveBeenCalledWith('login-attempts:ghost@example.com');
      expect(mockRedis.expire).toHaveBeenCalled();
    });

    it('throws EmailNotVerifiedException when the user has not verified their email', async () => {
      const plainPassword = 'P@ssword123';
      const firstHash = createHash('sha256').update(plainPassword).digest('hex');
      const storedHash = await bcrypt.hash(firstHash, 4);
      mockAuthRepository.findUserbyEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        isVerified: false,
        localAccount: { password: storedHash },
      });

      await expect(
        authService.login({
          provider: 'email',
          email: 'test@example.com',
          password: plainPassword,
        } as never),
      ).rejects.toThrow(EmailNotVerifiedException);
    });

    it('still succeeds when clearing failed attempts on success fails (degraded mode)', async () => {
      const plainPassword = 'P@ssword123';
      const firstHash = createHash('sha256').update(plainPassword).digest('hex');
      const storedHash = await bcrypt.hash(firstHash, 4);
      mockAuthRepository.findUserbyEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        isVerified: true,
        localAccount: { password: storedHash },
      });
      mockRedis.del.mockRejectedValue(new Error('redis down'));
      mockJwtService.getJwtToken.mockResolvedValue({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        tokenProvider: 'email',
      });

      const result = await authService.login({
        provider: 'email',
        email: 'test@example.com',
        password: plainPassword,
      } as never);

      expect(result.accessToken).toBe('access-token');
    });
  });

  describe('checkAuth', () => {
    it('returns true when the user exists', async () => {
      mockAuthRepository.findUserbyEmail.mockResolvedValue({ id: 'user-1' });

      await expect(authService.checkAuth('user-1')).resolves.toBe(true);
    });

    it('returns false when the user does not exist', async () => {
      mockAuthRepository.findUserbyEmail.mockResolvedValue(null);

      await expect(authService.checkAuth('ghost')).resolves.toBe(false);
    });

    it('returns false when the lookup throws', async () => {
      mockAuthRepository.findUserbyEmail.mockRejectedValue(new Error('db down'));

      await expect(authService.checkAuth('user-1')).resolves.toBe(false);
    });
  });

  describe('getSocialEmail', () => {
    it('throws SocialLoginRequireCodeException when no code is provided', async () => {
      await expect(authService.getSocialEmail('kakao', undefined)).rejects.toThrow(
        SocialLoginRequireCodeException,
      );
    });

    // 회귀 테스트: 재사용 거부 예외를 redis try/catch 안에서 던지면 "Redis 실패, 계속 진행" 처리에
    // 흡수되어 코드 재사용 방지가 무력화되는 버그가 있었다.
    it('throws SocialLoginRequireCodeException when the code was already used (blacklisted)', async () => {
      mockRedis.get.mockResolvedValue('1');

      await expect(authService.getSocialEmail('kakao', 'used-code')).rejects.toThrow(
        SocialLoginRequireCodeException,
      );
      expect(mockKakaoService.getSocialEmail).not.toHaveBeenCalled();
    });

    it('still proceeds to the provider when the Redis reuse-check itself fails (degraded mode)', async () => {
      mockRedis.get.mockRejectedValue(new Error('redis down'));
      mockKakaoService.getSocialEmail.mockResolvedValue('social@kakao.com');

      await expect(authService.getSocialEmail('kakao', 'code-1')).resolves.toBe('social@kakao.com');
    });

    it('dispatches to the kakao provider and blacklists the code after use', async () => {
      mockKakaoService.getSocialEmail.mockResolvedValue('social@kakao.com');

      const result = await authService.getSocialEmail('kakao', 'code-1');

      expect(result).toBe('social@kakao.com');
      expect(mockRedis.set).toHaveBeenCalledWith('social-code:code-1', '1', 'EX', 300);
    });

    it('dispatches to the google provider', async () => {
      mockGoogleService.getSocialEmail.mockResolvedValue('social@google.com');

      await expect(authService.getSocialEmail('google', 'code-1')).resolves.toBe('social@google.com');
      expect(mockGoogleService.getSocialEmail).toHaveBeenCalledWith('code-1');
    });

    it('dispatches to the apple provider', async () => {
      mockAppleService.getSocialEmail.mockResolvedValue('social@apple.com');

      await expect(authService.getSocialEmail('apple', 'code-1')).resolves.toBe('social@apple.com');
      expect(mockAppleService.getSocialEmail).toHaveBeenCalledWith('code-1');
    });

    it('throws UnsupportedProviderException for an unknown provider', async () => {
      await expect(authService.getSocialEmail('unknown' as never, 'code-1')).rejects.toThrow(
        UnsupportedProviderException,
      );
    });

    it('still returns the email when blacklisting the used code fails (degraded mode)', async () => {
      mockKakaoService.getSocialEmail.mockResolvedValue('social@kakao.com');
      mockRedis.set.mockRejectedValue(new Error('redis down'));

      await expect(authService.getSocialEmail('kakao', 'code-1')).resolves.toBe('social@kakao.com');
    });
  });

  describe('refresh', () => {
    // 회귀 테스트: access 토큰으로 refresh를 시도하면 거부되어야 한다 (토큰 타입 미구분 버그).
    it('rejects an access-type token used at the refresh endpoint', async () => {
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'test@example.com',
        id: 'user-1',
        type: 'access',
      });

      await expect(authService.refresh('some-access-token')).rejects.toThrow(
        RefreshTokenInvalidException,
      );
    });

    it('rejects a blacklisted refresh token', async () => {
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'test@example.com',
        id: 'user-1',
        type: 'refresh',
      });
      mockAuthRedisService.isTokenBlacklisted.mockResolvedValue(true);

      await expect(authService.refresh('blacklisted-refresh-token')).rejects.toThrow(
        RefreshTokenInvalidException,
      );
    });

    it('rotates the refresh token on success', async () => {
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'test@example.com',
        id: 'user-1',
        type: 'refresh',
      });
      mockAuthRedisService.getUserIdByRefreshTokenAndInvalidate.mockResolvedValue('user-1');
      mockAuthRepository.findUserbyEmail.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
      });
      mockJwtService.getJwtToken.mockResolvedValue({
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        tokenProvider: 'email',
      });

      const result = await authService.refresh('old-refresh-token');

      expect(result.accessToken).toBe('new-access-token');
      expect(mockAuthRedisService.getUserIdByRefreshTokenAndInvalidate).toHaveBeenCalledWith('old-refresh-token');
      expect(mockAuthRedisService.saveRefreshToken).toHaveBeenCalledWith(
        'user-1',
        'new-refresh-token',
        604800,
      );
    });

    // 회귀 테스트: 유효성 확인(GET)과 폐기(DEL)가 원자적으로 묶여있어야
    // 동시에 두 번 요청해도 하나만 성공해야 한다 — atomic 메서드 하나만 호출되고
    // 별도의 getUserIdByRefreshToken(비원자적 GET)은 호출되지 않아야 한다.
    it('never calls the non-atomic getUserIdByRefreshToken during refresh (TOCTOU regression)', async () => {
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'test@example.com',
        id: 'user-1',
        type: 'refresh',
      });
      mockAuthRedisService.getUserIdByRefreshTokenAndInvalidate.mockResolvedValue('user-1');
      mockAuthRepository.findUserbyEmail.mockResolvedValue({ id: 'user-1', email: 'test@example.com' });
      mockJwtService.getJwtToken.mockResolvedValue({
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        tokenProvider: 'email',
      });

      await authService.refresh('old-refresh-token');

      expect(mockAuthRedisService.getUserIdByRefreshToken).not.toHaveBeenCalled();
      expect(mockAuthRedisService.removeRefreshToken).not.toHaveBeenCalled();
    });

    it('rejects when verifyToken throws (e.g. malformed or expired token)', async () => {
      mockJwtService.verifyToken.mockRejectedValue(new Error('jwt expired'));

      await expect(authService.refresh('garbage-token')).rejects.toThrow(
        RefreshTokenInvalidException,
      );
    });

    it('throws RefreshTokenEmailNotFoundException when the payload has no email', async () => {
      mockJwtService.verifyToken.mockResolvedValue({
        email: undefined,
        id: 'user-1',
        type: 'refresh',
      });

      await expect(authService.refresh('token-no-email')).rejects.toThrow(
        RefreshTokenEmailNotFoundException,
      );
    });

    it('rejects when the token is not tracked (already rotated/used)', async () => {
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'test@example.com',
        id: 'user-1',
        type: 'refresh',
      });
      mockAuthRedisService.getUserIdByRefreshTokenAndInvalidate.mockResolvedValue(null);

      await expect(authService.refresh('already-used-token')).rejects.toThrow(
        RefreshTokenInvalidException,
      );
    });

    it('throws UserNotFoundException when the user backing the token no longer exists', async () => {
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'ghost@example.com',
        id: 'user-1',
        type: 'refresh',
      });
      mockAuthRedisService.getUserIdByRefreshTokenAndInvalidate.mockResolvedValue('user-1');
      mockAuthRepository.findUserbyEmail.mockResolvedValue(null);

      await expect(authService.refresh('valid-token')).rejects.toThrow(UserNotFoundException);
    });
  });

  describe('logout', () => {
    it('blacklists the access token and removes the refresh token on success', async () => {
      const nowSeconds = Math.floor(Date.now() / 1000);
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'test@example.com',
        id: 'user-1',
        type: 'access',
        exp: nowSeconds + 3600,
      });

      await authService.logout('access-token', 'refresh-token');

      expect(mockAuthRedisService.addTokenToBlacklist).toHaveBeenCalledWith(
        'access-token',
        expect.any(Number),
      );
      expect(mockAuthRedisService.removeRefreshToken).toHaveBeenCalledWith('refresh-token');
    });

    it('skips blacklisting when the access token is already expired (ttl <= 0)', async () => {
      const nowSeconds = Math.floor(Date.now() / 1000);
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'test@example.com',
        id: 'user-1',
        type: 'access',
        exp: nowSeconds - 10,
      });

      await authService.logout('expired-access-token', 'refresh-token');

      expect(mockAuthRedisService.addTokenToBlacklist).not.toHaveBeenCalled();
      expect(mockAuthRedisService.removeRefreshToken).toHaveBeenCalledWith('refresh-token');
    });

    it('does not throw when Redis fails while blacklisting/removing tokens (degraded mode)', async () => {
      mockJwtService.verifyToken.mockResolvedValue({
        email: 'test@example.com',
        id: 'user-1',
        type: 'access',
        exp: Math.floor(Date.now() / 1000) + 3600,
      });
      mockAuthRedisService.addTokenToBlacklist.mockRejectedValue(new Error('redis down'));

      await expect(authService.logout('access-token', 'refresh-token')).resolves.toBeUndefined();
    });

    it('does not throw when verifyToken fails (treats it as already-expired/invalid)', async () => {
      mockJwtService.verifyToken.mockRejectedValue(new Error('jwt expired'));

      await expect(authService.logout('bad-token', 'refresh-token')).resolves.toBeUndefined();
      expect(mockAuthRedisService.removeRefreshToken).not.toHaveBeenCalled();
    });
  });
});

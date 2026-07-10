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
    addTokenToBlacklist: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedisConnection.getConnection.mockReturnValue(mockRedis);
    mockAuthRedisService.isTokenBlacklisted.mockResolvedValue(false);

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: 'IAuthRepository', useValue: mockAuthRepository },
        { provide: AuthKakaoService, useValue: {} },
        { provide: AuthGoogleService, useValue: {} },
        { provide: AuthAppleService, useValue: {} },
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
      mockAuthRedisService.getUserIdByRefreshToken.mockResolvedValue('user-1');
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
      expect(mockAuthRedisService.removeRefreshToken).toHaveBeenCalledWith('old-refresh-token');
      expect(mockAuthRedisService.saveRefreshToken).toHaveBeenCalledWith(
        'user-1',
        'new-refresh-token',
        604800,
      );
    });
  });
});

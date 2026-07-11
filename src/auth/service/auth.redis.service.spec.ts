import { Test, TestingModule } from '@nestjs/testing';
import { AuthRedisService } from './auth.redis.service';
import { RedisConnection } from '../../common/databases/redis/redisConnect';

describe('AuthRedisService', () => {
  let service: AuthRedisService;

  const mockPipeline = {
    del: jest.fn().mockReturnThis(),
    exec: jest.fn(),
  };

  const mockRedis = {
    set: jest.fn(),
    get: jest.fn(),
    del: jest.fn(),
    sadd: jest.fn(),
    srem: jest.fn(),
    smembers: jest.fn(),
    exists: jest.fn(),
    eval: jest.fn(),
    pipeline: jest.fn(() => mockPipeline),
  };

  const mockRedisConnection = {
    getConnection: jest.fn(() => mockRedis),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedis.pipeline.mockReturnValue(mockPipeline);
    mockPipeline.del.mockReturnValue(mockPipeline);

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        AuthRedisService,
        { provide: RedisConnection, useValue: mockRedisConnection },
      ],
    }).compile();

    service = moduleRef.get(AuthRedisService);
  });

  it('saveRefreshToken stores the token->userId mapping with TTL and tracks it in the user set', async () => {
    await service.saveRefreshToken('user-1', 'refresh-abc', 604800);

    expect(mockRedis.set).toHaveBeenCalledWith('token:refresh-abc', 'user-1', 'EX', 604800);
    expect(mockRedis.sadd).toHaveBeenCalledWith('token:user:user-1', 'refresh-abc');
  });

  it('getUserIdByRefreshToken reads the token->userId mapping', async () => {
    mockRedis.get.mockResolvedValue('user-1');

    const result = await service.getUserIdByRefreshToken('refresh-abc');

    expect(result).toBe('user-1');
    expect(mockRedis.get).toHaveBeenCalledWith('token:refresh-abc');
  });

  describe('removeRefreshToken (rotation regression)', () => {
    it('deletes the token mapping and removes it from the user set when it exists', async () => {
      mockRedis.get.mockResolvedValue('user-1');

      await service.removeRefreshToken('refresh-abc');

      expect(mockRedis.del).toHaveBeenCalledWith('token:refresh-abc');
      expect(mockRedis.srem).toHaveBeenCalledWith('token:user:user-1', 'refresh-abc');
    });

    it('does nothing when the token is already unknown (already rotated/expired)', async () => {
      mockRedis.get.mockResolvedValue(null);

      await service.removeRefreshToken('unknown-token');

      expect(mockRedis.del).not.toHaveBeenCalled();
      expect(mockRedis.srem).not.toHaveBeenCalled();
    });
  });

  describe('getUserIdByRefreshTokenAndInvalidate (atomic rotation regression)', () => {
    // 회귀 테스트: 예전엔 GET(getUserIdByRefreshToken)과 DEL(removeRefreshToken)이
    // 별개의 두 왕복이라, 같은 토큰으로 거의 동시에 두 번 호출하면 둘 다 GET을
    // 통과해버릴 수 있었다. 이 메서드는 GET+DEL을 Lua 스크립트로 원자화한다 —
    // 실제로 원자적인지는 유닛 테스트로 직접 증명할 수 없으니(단일 프로세스,
    // mock Redis라 진짜 동시성이 없음), 대신 "GET과 DEL을 각각 호출하는 게
    // 아니라 EVAL 스크립트 하나로 조회+삭제를 같이 요청한다"는 구현 자체를 검증한다.
    it('uses a single EVAL (GET+DEL) instead of separate GET/DEL calls, and removes from the user set', async () => {
      mockRedis.eval.mockResolvedValue('user-1');

      const result = await service.getUserIdByRefreshTokenAndInvalidate('refresh-abc');

      expect(result).toBe('user-1');
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.stringContaining('GET'),
        1,
        'token:refresh-abc',
      );
      expect(mockRedis.get).not.toHaveBeenCalled();
      expect(mockRedis.del).not.toHaveBeenCalled();
      expect(mockRedis.srem).toHaveBeenCalledWith('token:user:user-1', 'refresh-abc');
    });

    it('returns null and skips the user-set cleanup when the token was already used/unknown', async () => {
      mockRedis.eval.mockResolvedValue(null);

      const result = await service.getUserIdByRefreshTokenAndInvalidate('already-used');

      expect(result).toBeNull();
      expect(mockRedis.srem).not.toHaveBeenCalled();
    });
  });

  describe('removeAllUserRefreshTokens (logout-all-devices)', () => {
    it('deletes every tracked token plus the tracking set itself via a single pipeline', async () => {
      mockRedis.smembers.mockResolvedValue(['token-a', 'token-b']);

      await service.removeAllUserRefreshTokens('user-1');

      expect(mockPipeline.del).toHaveBeenCalledWith('token:token-a');
      expect(mockPipeline.del).toHaveBeenCalledWith('token:token-b');
      expect(mockPipeline.del).toHaveBeenCalledWith('token:user:user-1');
      expect(mockPipeline.exec).toHaveBeenCalled();
    });

    it('does not touch redis when the user has no tracked tokens', async () => {
      mockRedis.smembers.mockResolvedValue([]);

      await service.removeAllUserRefreshTokens('user-1');

      expect(mockRedis.pipeline).not.toHaveBeenCalled();
    });
  });

  describe('token blacklist', () => {
    it('addTokenToBlacklist sets the blacklist key with TTL', async () => {
      await service.addTokenToBlacklist('access-token', 3600);

      expect(mockRedis.set).toHaveBeenCalledWith('blacklist:access-token', '1', 'EX', 3600);
    });

    it('isTokenBlacklisted returns true when the key exists', async () => {
      mockRedis.exists.mockResolvedValue(1);

      expect(await service.isTokenBlacklisted('access-token')).toBe(true);
    });

    it('isTokenBlacklisted returns false when the key does not exist', async () => {
      mockRedis.exists.mockResolvedValue(0);

      expect(await service.isTokenBlacklisted('access-token')).toBe(false);
    });
  });
});

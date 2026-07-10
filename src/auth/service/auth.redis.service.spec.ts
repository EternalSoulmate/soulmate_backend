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

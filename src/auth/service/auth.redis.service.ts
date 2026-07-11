import { Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { RedisConnection } from '../../common/databases/redis/redisConnect';

@Injectable()
export class AuthRedisService {
  private readonly TOKEN_PREFIX = 'token:';

  private readonly BLACKLIST_PREFIX = 'blacklist:';

  constructor(private readonly redisConnection: RedisConnection) {}

  // RedisConnection은 onModuleInit()에서야 실제 연결을 맺는다. 생성자에서
  // getConnection()을 즉시 호출하면 Nest의 provider 인스턴스화 순서상
  // RedisConnection.onModuleInit()이 아직 안 끝났을 수 있어 부팅 자체가 실패한다
  // (실제로 로컬 부팅 테스트에서 재현됨). 그래서 매 호출 시점에 지연 조회한다.
  private get redis(): Redis {
    return this.redisConnection.getConnection();
  }

  async saveRefreshToken(userId: string, refreshToken: string, ttl: number): Promise<void> {
    await this.redis.set(
      `${this.TOKEN_PREFIX}${refreshToken}`,
      userId,
      'EX',
      ttl,
    );
    
    await this.redis.sadd(`${this.TOKEN_PREFIX}user:${userId}`, refreshToken);
  }

  async getUserIdByRefreshToken(refreshToken: string): Promise<string | null> {
    return this.redis.get(`${this.TOKEN_PREFIX}${refreshToken}`);
  }

  async removeRefreshToken(refreshToken: string): Promise<void> {
    const userId = await this.getUserIdByRefreshToken(refreshToken);
    if (userId) {
      await this.redis.del(`${this.TOKEN_PREFIX}${refreshToken}`);
      await this.redis.srem(`${this.TOKEN_PREFIX}user:${userId}`, refreshToken);
    }
  }

  async removeAllUserRefreshTokens(userId: string): Promise<void> {
    const tokens = await this.redis.smembers(`${this.TOKEN_PREFIX}user:${userId}`);
    
    if (tokens.length > 0) {
      const pipeline = this.redis.pipeline();
      
      tokens.forEach(token => {
        pipeline.del(`${this.TOKEN_PREFIX}${token}`);
      });
      
      pipeline.del(`${this.TOKEN_PREFIX}user:${userId}`);
      await pipeline.exec();
    }
  }

  async addTokenToBlacklist(token: string, ttl: number): Promise<void> {
    await this.redis.set(
      `${this.BLACKLIST_PREFIX}${token}`,
      '1',
      'EX',
      ttl,
    );
  }

  async isTokenBlacklisted(token: string): Promise<boolean> {
    const result = await this.redis.exists(`${this.BLACKLIST_PREFIX}${token}`);
    return result === 1;
  }
} 
import { Injectable, Inject } from '@nestjs/common';
import Redis from 'ioredis';
import { RedisConnection } from '../../common/databases/redis/redisConnect';

@Injectable()
export class AuthRedisService {
  private readonly redis: Redis;
  private readonly TOKEN_PREFIX = 'token:';
  private readonly BLACKLIST_PREFIX = 'blacklist:';
  
  constructor(private readonly redisConnection: RedisConnection) {
    this.redis = this.redisConnection.getConnection();
  }

  async saveRefreshToken(userId: string, refreshToken: string, ttl: number): Promise<void> {
    await this.redis.set(
      `${this.TOKEN_PREFIX}${refreshToken}`,
      userId,
      'EX',
      ttl
    );
    
    await this.redis.sadd(`${this.TOKEN_PREFIX}user:${userId}`, refreshToken);
  }

  async getUserIdByRefreshToken(refreshToken: string): Promise<string | null> {
    return await this.redis.get(`${this.TOKEN_PREFIX}${refreshToken}`);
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
      ttl
    );
  }

  async isTokenBlacklisted(token: string): Promise<boolean> {
    const result = await this.redis.exists(`${this.BLACKLIST_PREFIX}${token}`);
    return result === 1;
  }
} 
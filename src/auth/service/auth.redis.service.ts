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

  /**
   * 리프레시 토큰 저장
   */
  async saveRefreshToken(userId: string, refreshToken: string, ttl: number): Promise<void> {
    // 토큰-사용자ID 매핑 저장
    await this.redis.set(
      `${this.TOKEN_PREFIX}${refreshToken}`,
      userId,
      'EX',
      ttl
    );
    
    // 사용자ID-토큰 매핑 저장 (한 사용자가 여러 기기에서 로그인 가능)
    await this.redis.sadd(`${this.TOKEN_PREFIX}user:${userId}`, refreshToken);
  }

  /**
   * 리프레시 토큰으로 사용자 ID 조회
   */
  async getUserIdByRefreshToken(refreshToken: string): Promise<string | null> {
    return await this.redis.get(`${this.TOKEN_PREFIX}${refreshToken}`);
  }

  /**
   * 리프레시 토큰 삭제 (로그아웃 시)
   */
  async removeRefreshToken(refreshToken: string): Promise<void> {
    const userId = await this.getUserIdByRefreshToken(refreshToken);
    if (userId) {
      await this.redis.del(`${this.TOKEN_PREFIX}${refreshToken}`);
      await this.redis.srem(`${this.TOKEN_PREFIX}user:${userId}`, refreshToken);
    }
  }

  /**
   * 사용자의 모든 리프레시 토큰 삭제 (계정 삭제나 전체 로그아웃 시)
   */
  async removeAllUserRefreshTokens(userId: string): Promise<void> {
    const tokens = await this.redis.smembers(`${this.TOKEN_PREFIX}user:${userId}`);
    
    // 파이프라인으로 한 번에 처리
    if (tokens.length > 0) {
      const pipeline = this.redis.pipeline();
      
      tokens.forEach(token => {
        pipeline.del(`${this.TOKEN_PREFIX}${token}`);
      });
      
      pipeline.del(`${this.TOKEN_PREFIX}user:${userId}`);
      await pipeline.exec();
    }
  }

  /**
   * 액세스 토큰을 블랙리스트에 추가 (로그아웃 시)
   */
  async addTokenToBlacklist(token: string, ttl: number): Promise<void> {
    await this.redis.set(
      `${this.BLACKLIST_PREFIX}${token}`,
      '1',
      'EX',
      ttl
    );
  }

  /**
   * 토큰이 블랙리스트에 있는지 확인
   */
  async isTokenBlacklisted(token: string): Promise<boolean> {
    const result = await this.redis.exists(`${this.BLACKLIST_PREFIX}${token}`);
    return result === 1;
  }
} 
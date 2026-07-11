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

  // 토큰 유효성 확인(GET)과 폐기(DEL)가 별개의 두 번의 Redis 왕복으로 나뉘어
  // 있으면, 같은 refresh token으로 거의 동시에 두 번 /auth/refresh를 호출했을 때
  // 둘 다 GET에서 "아직 유효함"을 보고 통과한 뒤 각각 새 토큰 쌍을 발급할 수
  // 있다 — 토큰 회전이 도난 탐지 수단으로 기능하려면 "먼저 온 요청 하나만
  // 성공해야" 하는데 이게 무너진다. GET과 DEL을 Lua 스크립트로 원자화해서,
  // 두 요청 중 실제로 값을 가져가는(=먼저 실행되는) 쪽만 userId를 받고 나머지는
  // null을 받도록 한다. GETDEL 커맨드(Redis 6.2+) 대신 EVAL을 쓰는 건 오래된
  // Redis에서도 동작하게 하기 위함이다.
  private static readonly GET_AND_DELETE_SCRIPT = `
    local value = redis.call('GET', KEYS[1])
    if value then
      redis.call('DEL', KEYS[1])
    end
    return value
  `;

  async getUserIdByRefreshTokenAndInvalidate(refreshToken: string): Promise<string | null> {
    const key = `${this.TOKEN_PREFIX}${refreshToken}`;
    const userId = (await this.redis.eval(
      AuthRedisService.GET_AND_DELETE_SCRIPT,
      1,
      key,
    )) as string | null;

    if (userId) {
      await this.redis.srem(`${this.TOKEN_PREFIX}user:${userId}`, refreshToken);
    }
    return userId;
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
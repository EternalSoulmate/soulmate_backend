import { CanActivate, ExecutionContext, Inject, Injectable, createParamDecorator, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ExpiredTokenException, InvalidTokenException } from './auth.exception';
import { IJwtService } from '../service/auth.service.interface';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { RedisConnection } from '../../common/databases/redis/redisConnect';
import { getIntEnv } from '../../common/config/env.util';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);

  private readonly limit: number;

  private readonly ttl: number;

  private readonly rateLimitEnabled: boolean;

  constructor(
    @Inject('IJwtService') private readonly jwtService: IJwtService,
    private readonly configService?: ConfigService,
    private readonly redisConnection?: RedisConnection,
  ) {
    this.rateLimitEnabled = this.getConfigValue('RATE_LIMIT_ENABLED', true);
    this.limit = this.getConfigValue('AUTH_RATE_LIMIT', getIntEnv('AUTH_RATE_LIMIT', 100));
    this.ttl = this.getConfigValue('AUTH_RATE_TTL', 60000);
  }

  private getConfigValue<T>(key: string, defaultValue: T): T {
    if (this.configService) {
      const value = this.configService.get<T>(key, defaultValue);
      return value !== undefined ? value : defaultValue;
    }
    return defaultValue;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    if (this.rateLimitEnabled) {
      await this.checkRateLimit(request);
    }

    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new InvalidTokenException();
    }

    // 블랙리스트 체크
    if (this.redisConnection) {
      let isBlacklisted: string | null = null;
      try {
        const redis = this.redisConnection.getConnection();
        isBlacklisted = await redis.get(`blacklist:${token}`);
      } catch (redisError) {
        // Redis 조회 자체가 실패한 경우에만 건너뜀 (데그레이디드 모드).
        // 블랙리스트 판정 결과로 던지는 예외는 이 catch가 삼키면 안 되므로 try 밖에서 처리한다.
        console.warn('Redis blacklist check failed, continuing:', redisError);
      }
      if (isBlacklisted) {
        throw new InvalidTokenException();
      }
    }

    try {
      const payload = await this.jwtService.verifyToken(token);
      if (payload.type !== 'access') {
        throw new InvalidTokenException();
      }
      request.user = payload;
      return true;
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new ExpiredTokenException();
      }

      throw new InvalidTokenException();
    }
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const authHeader = request.headers.authorization;
    if (!authHeader) {
      return undefined;
    }
    const parts = authHeader.split(' ');
    const type = parts[0];
    const token = parts[1];
    return type === 'Bearer' ? token : undefined;
  }

  private async checkRateLimit(request: Request): Promise<void> {
    if (!this.redisConnection) {
      this.logger.warn('Redis not available for rate limiting, skipping check');
      return; // Redis가 없으면 레이트 리미팅 건너뜀
    }

    // Redis 조회/갱신 자체의 실패만 이 catch에서 흡수한다.
    // 레이트 리밋 초과로 던지는 HttpException까지 여기서 삼켜버리면 안 되므로 try 밖에서 판단한다.
    let current: number | null = null;
    let key: string | null = null;
    try {
      key = this.generateRateLimitKey(request);
      const redis = this.redisConnection.getConnection();

      current = await redis.incr(key);

      if (current === 1) {
        await redis.expire(key, this.ttl / 1000);
      }
    } catch (redisError) {
      // Redis 실패 시 레이트 리미팅 건너뜀 (데그레이디드 모드)
      this.logger.warn('Redis rate limit check failed, continuing:', redisError);
      return;
    }

    if (current > this.limit) {
      let ttl = 0;
      try {
        ttl = await this.redisConnection.getConnection().ttl(key);
      } catch {
        // ttl 조회 실패는 무시하고 기본 메시지로 차단한다.
      }
      this.logger.warn(`Rate limit exceeded for IP: ${this.getClientIp(request)}`);
      throw new HttpException(
        `너무 많은 인증 시도가 있었습니다. ${ttl}초 후에 다시 시도하세요.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private generateRateLimitKey(request: Request): string {
    const ip = this.getClientIp(request);
    return `auth-rate-limit:${ip}`;
  }

  private getClientIp(request: Request): string {
    if (request.ip) {
      return request.ip;
    }
    if (request.headers && request.headers['x-forwarded-for']) {
      const forwardedFor = request.headers['x-forwarded-for'];
      return Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
    }
    if (request.headers && request.headers['x-real-ip']) {
      return request.headers['x-real-ip'] as string;
    }
    return 'unknown';
  }
}

export const CurrentUser = createParamDecorator(
  (data: unknown, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest<Request>();
    return request.user;
  },
); 
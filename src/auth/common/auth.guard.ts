import { CanActivate, ExecutionContext, Inject, Injectable, createParamDecorator, HttpException, HttpStatus } from '@nestjs/common';
import { ExpiredTokenException, InvalidTokenException } from './auth.exception';
import { IJwtService } from '../service/auth.service.interface';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly store: Map<string, { count: number, lastReset: number }> = new Map();
  private readonly limit: number;
  private readonly ttl: number; // Time To Live in milliseconds
  private readonly rateLimitEnabled: boolean;

  constructor(
    @Inject('IJwtService') private readonly jwtService: IJwtService,
    private readonly configService?: ConfigService
  ) {
    // 환경 설정에서 값을 가져오거나 기본값 사용 (중복 코드 제거)
    this.rateLimitEnabled = this.getConfigValue('RATE_LIMIT_ENABLED', true);
    this.limit = this.getConfigValue('AUTH_RATE_LIMIT', 5); // redis 사용 예정
    this.ttl = this.getConfigValue('AUTH_RATE_TTL', 60000);
    
    // 만료된 레코드 정리를 위한 인터벌 설정
    if (this.rateLimitEnabled) {
      setInterval(() => this.clearExpiredRecords(), this.ttl);
    }
  }

  // ConfigService에서 값을 가져오는 헬퍼 메소드
  private getConfigValue<T>(key: string, defaultValue: T): T {
    if (this.configService) {
      const value = this.configService.get<T>(key, defaultValue);
      return value !== undefined ? value : defaultValue;
    }
    return defaultValue;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    
    // Rate limiting 확인
    if (this.rateLimitEnabled) {
      this.checkRateLimit(request);
    }
    
    const token = this.extractTokenFromHeader(request);
    
    if (!token) {
      throw new InvalidTokenException();
    }
    
    // 토큰 검증
    try {
      const payload = this.jwtService.verifyToken(token);
      request.user = payload;
      return true;
    } catch (error) {
      return this.handleTokenError(error);
    }
  }

  private extractTokenFromHeader(request: Record<string, any>): string | undefined {
    const authHeader = request.headers.authorization;
    if (!authHeader) {
      return undefined;
    }
    const parts = authHeader.split(' ');
    const type = parts[0];
    const token = parts[1];
    return type === 'Bearer' ? token : undefined;
  }

  private handleTokenError(error: unknown): never {
    // JWT 라이브러리의 TokenExpiredError는 name 속성을 가짐
    if (error instanceof Error) {
      if (error.name === 'TokenExpiredError') {
        throw new ExpiredTokenException();
      }
    }
    
    throw new InvalidTokenException();
  }
  
  private checkRateLimit(request: Request): void {
    const key = this.generateRateLimitKey(request);
    const now = Date.now();
    
    let record = this.store.get(key);
    if (!record) {
      record = { count: 0, lastReset: now };
    }
    
    // TTL이 지났으면 카운터 리셋
    if (now - record.lastReset > this.ttl) {
      record.count = 0;
      record.lastReset = now;
    }
    
    // 요청 카운트 증가
    record.count += 1;
    this.store.set(key, record);
    
    // 요청 수가 제한을 초과하면 거부
    if (record.count > this.limit) {
      const resetIn = Math.ceil((record.lastReset + this.ttl - now) / 1000);
      throw new HttpException(`너무 많은 인증 시도가 있었습니다. ${resetIn}초 후에 다시 시도하세요.`, HttpStatus.TOO_MANY_REQUESTS);
    }
  }
  
  private generateRateLimitKey(request: Request): string {
    // IP 주소 기준으로 키 생성
    let ip = 'unknown';
    if (request.ip) {
      ip = request.ip;
    } else if (request.headers && request.headers['x-forwarded-for']) {
      const forwardedFor = request.headers['x-forwarded-for'];
      ip = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
    }
    
    return `auth-${ip}`;
  }
  
  private clearExpiredRecords(): void {
    const now = Date.now();
    for (const [key, record] of this.store.entries()) {
      if (now - record.lastReset > this.ttl) {
        this.store.delete(key);
      }
    }
  }
}

// 현재 사용자 정보를 가져오는 데코레이터
export const CurrentUser = createParamDecorator(
  (data: unknown, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest();
    return request.user;
  },
); 
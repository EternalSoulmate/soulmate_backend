import { Injectable, NestMiddleware, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response, NextFunction } from 'express';

@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  private readonly isEnabled: boolean;
  private readonly allowedOrigins: string[];
  
  constructor(private readonly configService: ConfigService) {
    // 환경 설정 로드
    this.isEnabled = this.configService.get<boolean>('CSRF_PROTECTION_ENABLED', true);
    
    // 허용된 오리진 목록 미리 파싱
    const originsString = this.configService.get<string>('ALLOWED_ORIGINS', 'http://localhost:3000');
    this.allowedOrigins = originsString.split(',').map(o => o.trim());
  }
  
  use(req: Request, res: Response, next: NextFunction): void {
    // CSRF 보호 비활성화 시 바로 다음 미들웨어로 이동
    if (!this.isEnabled) {
      return next();
    }
    
    // 민감한 요청인 경우에만 CSRF 검증
    if (!this.isSensitiveRequest(req)) {
      return next();
    }
    
    const csrfToken = req.headers['x-csrf-token'] as string | undefined;
    const origin = req.headers.origin as string | undefined;
    const referer = req.headers.referer as string | undefined;
    
    // CSRF 토큰 확인
    if (!csrfToken) {
      throw new UnauthorizedException('CSRF 토큰이 필요합니다.');
    }
    
    // Origin 및 Referer 검증
    if (!this.isValidOrigin(origin, referer)) {
      throw new UnauthorizedException('유효하지 않은 요청 출처입니다.');
    }
    
    next();
  }
  
  /**
   * 민감한 요청인지 확인 (상태 변경이 있는 요청)
   */
  private isSensitiveRequest(req: Request): boolean {
    const sensitiveHttpMethods = ['POST', 'PUT', 'DELETE', 'PATCH'];
    return sensitiveHttpMethods.includes(req.method);
  }
  
  /**
   * 유효한 출처인지 확인
   */
  private isValidOrigin(origin: string | undefined, referer: string | undefined): boolean {
    // 출처 정보가 모두 없는 경우
    if (!origin && !referer) {
      return false;
    }
    
    // 모든 출처를 허용된 목록과 비교
    if (origin && !this.isAllowedOrigin(origin)) {
      return false;
    }
    
    if (referer && !this.isAllowedOrigin(referer)) {
      return false;
    }
    
    return true;
  }
  
  /**
   * 주어진 URL이 허용된 오리진에 속하는지 확인
   */
  private isAllowedOrigin(url: string): boolean {
    return this.allowedOrigins.some(allowed => url.startsWith(allowed));
  }
} 
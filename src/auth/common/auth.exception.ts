import { HttpException, HttpStatus } from '@nestjs/common';

export class AuthException extends HttpException {
  constructor(message: string, status: HttpStatus) {
    super(message, status);
  }
}

export class InvalidTokenException extends AuthException {
  constructor() {
    super('유효하지 않은 토큰입니다.', HttpStatus.UNAUTHORIZED);
  }
}

export class ExpiredTokenException extends AuthException {
  constructor() {
    super('만료된 토큰입니다.', HttpStatus.UNAUTHORIZED);
  }
}

export class UnauthorizedException extends AuthException {
  constructor(message = '인증에 실패했습니다.') {
    super(message, HttpStatus.UNAUTHORIZED);
  }
}

export class SocialProfileException extends AuthException {
  constructor(provider?: string) {
    const message = provider 
      ? `${provider} 소셜 로그인 정보를 가져올 수 없습니다.` 
      : '소셜 로그인 정보를 가져올 수 없습니다.';
    super(message, HttpStatus.UNAUTHORIZED);
  }
}

// 이메일 서비스 관련 예외
export class EmailServiceException extends HttpException {
  constructor(message: string) {
    super(message, HttpStatus.INTERNAL_SERVER_ERROR);
  }
}

export class EmailConfigException extends EmailServiceException {
  constructor(missingVars?: string[]) {
    const message = missingVars && missingVars.length > 0
      ? `이메일 서비스 구성에 필요한 환경 변수가 누락되었습니다: ${missingVars.join(', ')}`
      : '이메일 서비스 구성이 올바르지 않습니다.';
    super(message);
  }
}

export class EmailConnectionException extends EmailServiceException {
  constructor() {
    super('이메일 서비스가 연결되지 않았습니다. connect() 메소드를 먼저 호출하세요.');
  }
}

export class InvalidEmailParamsException extends EmailServiceException {
  constructor(message = '이메일 파라미터가 유효하지 않습니다.') {
    super(message);
  }
}

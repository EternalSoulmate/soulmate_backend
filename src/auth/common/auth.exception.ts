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

export class SocialLoginRequireCodeException extends AuthException {
  constructor() {
    super('소셜 로그인에는 인증 코드가 필요합니다.', HttpStatus.BAD_REQUEST);
  }
}

export class UnsupportedProviderException extends AuthException {
  constructor() {
    super('지원하지 않는 소셜 로그인 제공자입니다.', HttpStatus.BAD_REQUEST);
  }
}

export class EmailRequiredException extends AuthException {
  constructor() {
    super('이메일 로그인에는 이메일이 필요합니다.', HttpStatus.BAD_REQUEST);
  }
}

export class KakaoLoginException extends SocialProfileException {
  constructor(message?: string) {
    super(
      `카카오 로그인 처리 중 오류가 발생했습니다${
        message ? ': ' + message : '.'
      }`,
    );
  }
}

export class GoogleLoginException extends SocialProfileException {
  constructor(message?: string) {
    super(
      `구글 로그인 처리 중 오류가 발생했습니다${message ? ': ' + message : '.'}`,
    );
  }
}

export class AppleLoginException extends SocialProfileException {
  constructor(message?: string) {
    super(
      `애플 로그인 처리 중 오류가 발생했습니다${message ? ': ' + message : '.'}`,
    );
  }
}

export class GoogleEmailNotFoundException extends GoogleLoginException {
  constructor() {
    super('구글 계정에서 이메일을 가져올 수 없습니다.');
  }
}

export class AppleTokenEmailNotFoundException extends AppleLoginException {
  constructor() {
    super('애플 ID 토큰에서 이메일을 추출할 수 없습니다.');
  }
}

export class RefreshTokenEmailNotFoundException extends InvalidTokenException {
  constructor() {
    super();
  }
}

export class RefreshTokenInvalidException extends InvalidTokenException {
  constructor() {
    super();
  }
}

export class EmailServiceException extends HttpException {
  constructor(message: string) {
    super(message, HttpStatus.INTERNAL_SERVER_ERROR);
  }
}

export class EmailConfigException extends EmailServiceException {
  constructor(missingVars?: string[]) {
    const message =
      missingVars && missingVars.length > 0
        ? `이메일 서비스 구성에 필요한 환경 변수가 누락되었습니다: ${missingVars.join(
          ', ',
        )}`
        : '이메일 서비스 구성이 올바르지 않습니다.';
    super(message);
  }
}

export class EmailConnectionException extends EmailServiceException {
  constructor() {
    super(
      '이메일 서비스가 연결되지 않았습니다. connect() 메소드를 먼저 호출하세요.',
    );
  }
}

export class InvalidEmailParamsException extends EmailServiceException {
  constructor(message = '이메일 파라미터가 유효하지 않습니다.') {
    super(message);
  }
}

export class InvalidPasswordException extends AuthException {
  constructor(message = '비밀번호가 유효하지 않습니다.') {
    super(message, HttpStatus.UNAUTHORIZED);
  }
}

export class EmailNotVerifiedException extends AuthException {
  constructor() {
    super('이메일 인증이 필요합니다.', HttpStatus.UNAUTHORIZED);
  }
}

export class UserNotFoundException extends AuthException {
  constructor() {
    super('사용자를 찾을 수 없습니다.', HttpStatus.NOT_FOUND);
  }
}

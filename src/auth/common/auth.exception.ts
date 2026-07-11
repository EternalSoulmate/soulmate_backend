import { HttpStatus } from '@nestjs/common';
import { BaseException } from '../../common/exceptions/base.exception';

export class AuthException extends BaseException {
  constructor(message: string, status: HttpStatus, errorCode: string) {
    super(message, status, errorCode);
  }
}

export class InvalidTokenException extends AuthException {
  constructor() {
    super('유효하지 않은 토큰입니다.', HttpStatus.UNAUTHORIZED, 'INVALID_TOKEN');
  }
}

export class ExpiredTokenException extends AuthException {
  constructor() {
    super('만료된 토큰입니다.', HttpStatus.UNAUTHORIZED, 'EXPIRED_TOKEN');
  }
}

export class UnauthorizedException extends AuthException {
  constructor(message = '인증에 실패했습니다.') {
    super(message, HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED');
  }
}

export class SocialProfileException extends AuthException {
  constructor(provider?: string) {
    const message = provider
      ? `${provider} 소셜 로그인 정보를 가져올 수 없습니다.`
      : '소셜 로그인 정보를 가져올 수 없습니다.';
    super(message, HttpStatus.UNAUTHORIZED, 'SOCIAL_PROFILE_ERROR');
  }
}

export class SocialLoginRequireCodeException extends AuthException {
  constructor() {
    super(
      '소셜 로그인에는 인증 코드가 필요합니다.',
      HttpStatus.BAD_REQUEST,
      'SOCIAL_LOGIN_CODE_REQUIRED',
    );
  }
}

export class UnsupportedProviderException extends AuthException {
  constructor() {
    super(
      '지원하지 않는 소셜 로그인 제공자입니다.',
      HttpStatus.BAD_REQUEST,
      'UNSUPPORTED_PROVIDER',
    );
  }
}

export class EmailRequiredException extends AuthException {
  constructor() {
    super(
      '이메일 로그인에는 이메일이 필요합니다.',
      HttpStatus.BAD_REQUEST,
      'EMAIL_REQUIRED',
    );
  }
}

// 카카오/구글/애플 로그인 예외는 각자 완성된 메시지를 AuthException에 직접 넘긴다.
// 예전엔 이 3개가 SocialProfileException(provider 문자열 하나만 받아 "{provider}
// 소셜 로그인 정보를 가져올 수 없습니다."로 감싸도록 설계된 생성자)에 완성된 문장을
// provider 인자로 그대로 넘겨 호출했다 — 그 결과 SocialProfileException이 그 문장을
// 다시 자기 템플릿에 끼워 넣어 "카카오 로그인 처리 중 오류가 발생했습니다: xyz 소셜
// 로그인 정보를 가져올 수 없습니다." 처럼 두 문장이 뒤섞인 메시지가 실제 API 응답으로
// 나가고 있었다. SocialProfileException 상속을 끊고 AuthException을 직접 상속해 고쳤다.
export class KakaoLoginException extends AuthException {
  constructor(message?: string) {
    super(
      `카카오 로그인 처리 중 오류가 발생했습니다${message ? ': ' + message : '.'}`,
      HttpStatus.UNAUTHORIZED,
      'KAKAO_LOGIN_ERROR',
    );
  }
}

export class GoogleLoginException extends AuthException {
  constructor(message?: string) {
    super(
      `구글 로그인 처리 중 오류가 발생했습니다${message ? ': ' + message : '.'}`,
      HttpStatus.UNAUTHORIZED,
      'GOOGLE_LOGIN_ERROR',
    );
  }
}

export class AppleLoginException extends AuthException {
  constructor(message?: string) {
    super(
      `애플 로그인 처리 중 오류가 발생했습니다${message ? ': ' + message : '.'}`,
      HttpStatus.UNAUTHORIZED,
      'APPLE_LOGIN_ERROR',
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

export class EmailServiceException extends BaseException {
  constructor(message: string) {
    super(message, HttpStatus.INTERNAL_SERVER_ERROR, 'EMAIL_SERVICE_ERROR');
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
    super(message, HttpStatus.UNAUTHORIZED, 'INVALID_PASSWORD');
  }
}

export class EmailNotVerifiedException extends AuthException {
  constructor() {
    super('이메일 인증이 필요합니다.', HttpStatus.UNAUTHORIZED, 'EMAIL_NOT_VERIFIED');
  }
}

export class UserNotFoundException extends AuthException {
  constructor() {
    super('사용자를 찾을 수 없습니다.', HttpStatus.NOT_FOUND, 'USER_NOT_FOUND');
  }
}

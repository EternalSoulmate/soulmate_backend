import { HttpStatus } from '@nestjs/common';
import { BaseException } from '../../common/exceptions/base.exception';
import {
  KakaoLoginException,
  GoogleLoginException,
  AppleLoginException,
  GoogleEmailNotFoundException,
  AppleTokenEmailNotFoundException,
  InvalidPasswordException,
  UserNotFoundException,
  ExpiredTokenException,
  UnauthorizedException,
  SocialProfileException,
  SocialLoginRequireCodeException,
  UnsupportedProviderException,
  EmailRequiredException,
  EmailServiceException,
  EmailConfigException,
  EmailConnectionException,
  InvalidEmailParamsException,
  EmailNotVerifiedException,
  RefreshTokenEmailNotFoundException,
  RefreshTokenInvalidException,
} from './auth.exception';

describe('auth.exception', () => {
  describe('social login exception messages (regression)', () => {
    // 회귀 테스트: Kakao/Google/AppleLoginException이 예전엔 SocialProfileException의
    // provider-문자열용 생성자에 완성된 문장을 그대로 넘겨, 최종 메시지가
    // "카카오 로그인 처리 중 오류가 발생했습니다: xyz 소셜 로그인 정보를 가져올 수
    // 없습니다."처럼 두 문장이 뒤섞여 나가는 버그가 있었다.
    it('does not double-wrap the message when constructed without a detail', () => {
      const message = (new KakaoLoginException().getResponse() as { message: string }).message;
      expect(message).toBe('카카오 로그인 처리 중 오류가 발생했습니다.');
      expect(message).not.toContain('소셜 로그인 정보를 가져올 수 없습니다');
    });

    it('appends the detail cleanly when constructed with one', () => {
      const message = (new GoogleLoginException('invalid code').getResponse() as { message: string }).message;
      expect(message).toBe('구글 로그인 처리 중 오류가 발생했습니다: invalid code');
      expect(message).not.toContain('소셜 로그인 정보를 가져올 수 없습니다');
    });

    it('KakaoLoginException appends the detail cleanly when constructed with one', () => {
      const message = (new KakaoLoginException('invalid code').getResponse() as { message: string }).message;
      expect(message).toBe('카카오 로그인 처리 중 오류가 발생했습니다: invalid code');
    });

    it('GoogleLoginException uses the default message when none is given', () => {
      const message = (new GoogleLoginException().getResponse() as { message: string }).message;
      expect(message).toBe('구글 로그인 처리 중 오류가 발생했습니다.');
    });

    it('AppleLoginException follows the same clean format', () => {
      const message = (new AppleLoginException().getResponse() as { message: string }).message;
      expect(message).toBe('애플 로그인 처리 중 오류가 발생했습니다.');
    });

    it('GoogleEmailNotFoundException produces a single coherent sentence', () => {
      const message = (new GoogleEmailNotFoundException().getResponse() as { message: string }).message;
      expect(message).toBe('구글 로그인 처리 중 오류가 발생했습니다: 구글 계정에서 이메일을 가져올 수 없습니다.');
    });

    it('AppleTokenEmailNotFoundException produces a single coherent sentence', () => {
      const message = (new AppleTokenEmailNotFoundException().getResponse() as { message: string }).message;
      expect(message).toBe('애플 로그인 처리 중 오류가 발생했습니다: 애플 ID 토큰에서 이메일을 추출할 수 없습니다.');
    });
  });

  describe('unified BaseException shape', () => {
    it('all auth exceptions extend BaseException and expose a specific errorCode', () => {
      expect(new InvalidPasswordException()).toBeInstanceOf(BaseException);
      const response = new InvalidPasswordException().getResponse() as {
        success: boolean;
        errorCode: string;
      };
      expect(response.success).toBe(false);
      expect(response.errorCode).toBe('INVALID_PASSWORD');
    });

    it('carries the correct HTTP status', () => {
      expect(new UserNotFoundException().getStatus()).toBe(HttpStatus.NOT_FOUND);
    });
  });

  describe('token exceptions', () => {
    it('ExpiredTokenException maps to 401 with EXPIRED_TOKEN', () => {
      const exception = new ExpiredTokenException();
      expect(exception.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
      expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('EXPIRED_TOKEN');
    });

    it('RefreshTokenEmailNotFoundException behaves like InvalidTokenException', () => {
      const exception = new RefreshTokenEmailNotFoundException();
      expect(exception.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
      expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('INVALID_TOKEN');
    });

    it('RefreshTokenInvalidException behaves like InvalidTokenException', () => {
      const exception = new RefreshTokenInvalidException();
      expect(exception.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
      expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('INVALID_TOKEN');
    });
  });

  describe('UnauthorizedException', () => {
    it('uses the default message when none is given', () => {
      const exception = new UnauthorizedException();
      expect((exception.getResponse() as { message: string }).message).toBe('인증에 실패했습니다.');
    });

    it('accepts a custom message', () => {
      const exception = new UnauthorizedException('custom reason');
      expect((exception.getResponse() as { message: string }).message).toBe('custom reason');
    });
  });

  describe('SocialProfileException', () => {
    it('uses a generic message when no provider is given', () => {
      const exception = new SocialProfileException();
      expect((exception.getResponse() as { message: string }).message).toBe('소셜 로그인 정보를 가져올 수 없습니다.');
    });

    it('includes the provider name when given', () => {
      const exception = new SocialProfileException('네이버');
      expect((exception.getResponse() as { message: string }).message).toBe('네이버 소셜 로그인 정보를 가져올 수 없습니다.');
    });
  });

  it('SocialLoginRequireCodeException maps to 400 with SOCIAL_LOGIN_CODE_REQUIRED', () => {
    const exception = new SocialLoginRequireCodeException();
    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('SOCIAL_LOGIN_CODE_REQUIRED');
  });

  it('UnsupportedProviderException maps to 400 with UNSUPPORTED_PROVIDER', () => {
    const exception = new UnsupportedProviderException();
    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('UNSUPPORTED_PROVIDER');
  });

  it('EmailRequiredException maps to 400 with EMAIL_REQUIRED', () => {
    const exception = new EmailRequiredException();
    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('EMAIL_REQUIRED');
  });

  describe('email service exceptions', () => {
    it('EmailServiceException carries the given message as a 500', () => {
      const exception = new EmailServiceException('SMTP unreachable');
      expect(exception.getStatus()).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('EMAIL_SERVICE_ERROR');
      expect((exception.getResponse() as { message: string }).message).toBe('SMTP unreachable');
    });

    it('EmailConfigException lists the missing env vars when given', () => {
      const exception = new EmailConfigException(['SMTP_HOST', 'SMTP_PORT']);
      expect((exception.getResponse() as { message: string }).message).toBe(
        '이메일 서비스 구성에 필요한 환경 변수가 누락되었습니다: SMTP_HOST, SMTP_PORT',
      );
    });

    it('EmailConfigException uses a generic message when no vars are given', () => {
      const exception = new EmailConfigException();
      expect((exception.getResponse() as { message: string }).message).toBe('이메일 서비스 구성이 올바르지 않습니다.');
    });

    it('EmailConnectionException reports the connect() precondition', () => {
      const exception = new EmailConnectionException();
      expect((exception.getResponse() as { message: string }).message).toBe(
        '이메일 서비스가 연결되지 않았습니다. connect() 메소드를 먼저 호출하세요.',
      );
    });

    it('InvalidEmailParamsException uses the default message when none is given', () => {
      const exception = new InvalidEmailParamsException();
      expect((exception.getResponse() as { message: string }).message).toBe('이메일 파라미터가 유효하지 않습니다.');
    });

    it('InvalidEmailParamsException accepts a custom message', () => {
      const exception = new InvalidEmailParamsException('to address missing');
      expect((exception.getResponse() as { message: string }).message).toBe('to address missing');
    });
  });

  it('EmailNotVerifiedException maps to 401 with EMAIL_NOT_VERIFIED', () => {
    const exception = new EmailNotVerifiedException();
    expect(exception.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('EMAIL_NOT_VERIFIED');
  });
});

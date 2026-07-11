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
});

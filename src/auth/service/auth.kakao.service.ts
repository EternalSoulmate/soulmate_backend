import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import axios from 'axios';

@Injectable()
export class AuthKakaoService implements ISocialAuthService {
  async getSocialEmail(code: string): Promise<string> {
    const tokenResponse = await axios.post('https://kauth.kakao.com/oauth/token', null, {
      params: {
        grant_type: 'authorization_code',
        client_id: process.env.KAKAO_CLIENT_ID,
        redirect_uri: process.env.KAKAO_REDIRECT_URI,
        code: code,
      },
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
      },
    });

    const accessToken = tokenResponse.data.access_token;

    const userResponse = await axios.get('https://kapi.kakao.com/v2/user/me', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      params: {
        property_keys: '["kakao_account.email", "kakao_account.is_email_verified"]',
      },
    });

    const kakaoAccount = userResponse.data.kakao_account;

    // 카카오 계정 이메일은 검증된 경우에만 로그인 식별자로 신뢰한다.
    // 닉네임은 유니크하지 않으므로 절대 이메일 대체값으로 쓰지 않는다 —
    // 서로 다른 두 사용자가 같은 닉네임을 쓰면 계정이 충돌/탈취될 수 있다.
    if (kakaoAccount && kakaoAccount.email && kakaoAccount.is_email_verified) {
      return kakaoAccount.email;
    }

    const userId = userResponse.data.id;
    return `kakao_user_${userId}@kakao.com`;
  }
}
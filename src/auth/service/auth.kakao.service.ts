import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import axios from 'axios';
import { AuthJwtService } from './auth.jwt.service';

// FRONT-END: 카카오 로그인 버튼 클릭 시 getSocialLoginUrl API를 호출하여 받은 URL로 리다이렉트합니다.
// DEPLOYMENT: 카카오 개발자 콘솔에서 실제 서비스 도메인으로 리다이렉트 URI를 변경해야 합니다.
@Injectable()
export class AuthKakaoService implements ISocialAuthService {
  constructor(private readonly jwtService: AuthJwtService) {}

  async getSocialEmail(code: string): Promise<string> {
    // 1. 카카오 액세스 토큰 받기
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

    // 2. 카카오 사용자 정보 가져오기
    const userResponse = await axios.get('https://kapi.kakao.com/v2/user/me', {
      headers: { 
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      params: {
        property_keys: '["kakao_account.profile.nickname", "kakao_account.email"]'
      }
    });
    
    // 3. 이메일 또는 닉네임 정보 확인 및 처리
    const kakaoAccount = userResponse.data.kakao_account;
    let email: string;
    
    // DEPLOYMENT: 실제 서비스에서는 이메일 수집에 대한 동의 항목을 카카오 개발자 콘솔에서 필수로 설정하는 것이 좋습니다.
    // 이메일이 있으면 사용
    if (kakaoAccount && kakaoAccount.email) {
      email = kakaoAccount.email;
    } 
    // 이메일이 없으면 닉네임 + @kakao.com 형태로 생성
    else if (kakaoAccount && kakaoAccount.profile && kakaoAccount.profile.nickname) {
      const nickname = kakaoAccount.profile.nickname;
      email = `${nickname}@kakao.com`;
    } 
    // 닉네임도 없으면 ID 사용
    else {
      const userId = userResponse.data.id;
      email = `kakao_user_${userId}@kakao.com`;
    }
    
    return email;
  }
} 
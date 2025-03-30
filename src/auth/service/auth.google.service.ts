import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import axios from 'axios';
import { AuthJwtService } from './auth.jwt.service';
import { GoogleEmailNotFoundException } from '../common/auth.exception';

// FRONT-END: 구글 로그인 버튼 클릭 시 getSocialLoginUrl API를 호출하여 받은 URL로 리다이렉트합니다.
// DEPLOYMENT: 구글 개발자 콘솔에서 실제 서비스 도메인으로 리다이렉트 URI를 변경해야 합니다.
@Injectable()
export class AuthGoogleService implements ISocialAuthService {
  constructor(private readonly jwtService: AuthJwtService) {}

  async getSocialEmail(code: string): Promise<string> {
    // 1. 구글 액세스 토큰 받기
    // DEPLOYMENT: 실제 서비스 도메인으로 리다이렉트 URI 변경 필요
    const tokenResponse = await axios.post('https://oauth2.googleapis.com/token', {
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: process.env.GOOGLE_REDIRECT_URI,
      grant_type: 'authorization_code',
    });

    const accessToken = tokenResponse.data.access_token;

    // 2. 구글 사용자 정보 가져오기
    const userResponse = await axios.get(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    const email = userResponse.data.email;
    
    // 이메일이 없는 경우 처리
    if (!email) {
      throw new GoogleEmailNotFoundException();
    }

    return email;
  }
} 
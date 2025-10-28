import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import axios from 'axios';
import { AuthJwtService } from './auth.jwt.service';

@Injectable()
export class AuthKakaoService implements ISocialAuthService {
  constructor(private readonly jwtService: AuthJwtService) {}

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
        property_keys: '["kakao_account.profile.nickname", "kakao_account.email"]'
      }
    });
    
    const kakaoAccount = userResponse.data.kakao_account;
    let email: string;
    
    if (kakaoAccount && kakaoAccount.email) {
      email = kakaoAccount.email;
    } 
    else if (kakaoAccount && kakaoAccount.profile && kakaoAccount.profile.nickname) {
      const nickname = kakaoAccount.profile.nickname;
      email = `${nickname}@kakao.com`;
    } 
    else {
      const userId = userResponse.data.id;
      email = `kakao_user_${userId}@kakao.com`;
    }
    
    return email;
  }
} 
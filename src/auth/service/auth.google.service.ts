import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import axios from 'axios';
import { GoogleEmailNotFoundException } from '../common/auth.exception';

@Injectable()
export class AuthGoogleService implements ISocialAuthService {
  async getSocialEmail(code: string): Promise<string> {
    const tokenResponse = await axios.post('https://oauth2.googleapis.com/token', {
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: process.env.GOOGLE_REDIRECT_URI,
      grant_type: 'authorization_code',
    });

    const accessToken = tokenResponse.data.access_token;

    const userResponse = await axios.get(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    const email = userResponse.data.email;

    // 이메일이 검증된 경우에만 로그인 식별자로 신뢰한다.
    // 검증 안 된 이메일을 그대로 신뢰하면, 이메일 하나로 provider 간 계정을
    // 매칭하는 이 서비스 구조상 계정 인수(account takeover) 시나리오가 성립한다.
    if (!email || userResponse.data.verified_email !== true) {
      throw new GoogleEmailNotFoundException();
    }

    return email;
  }
}
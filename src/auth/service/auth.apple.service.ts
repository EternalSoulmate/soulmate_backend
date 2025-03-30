import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import * as jwt from 'jsonwebtoken';
import axios from 'axios';
import * as qs from 'querystring';
import { AuthJwtService } from './auth.jwt.service';
import { AppleTokenEmailNotFoundException } from '../common/auth.exception';

// FRONT-END: 애플 로그인 버튼 클릭 시 getSocialLoginUrl API를 호출하여 받은 URL로 리다이렉트합니다.
// DEPLOYMENT: 애플 개발자 계정에서 실제 서비스 도메인에 대한 설정을 완료해야 합니다.
@Injectable()
export class AuthAppleService implements ISocialAuthService {
  constructor(private readonly jwtService: AuthJwtService,) {}

  async getSocialEmail(code: string): Promise<string> {
    // 1. 애플 액세스 토큰 받기
    // DEPLOYMENT: 실제 배포 환경에서는 privateKey 파일 경로를 수정해야 합니다.
    const clientSecret = this.generateAppleClientSecret();
    
    const tokenResponse = await axios.post(
      'https://appleid.apple.com/auth/token',
      qs.stringify({
        client_id: process.env.APPLE_CLIENT_ID,
        client_secret: clientSecret,
        code: code,
        grant_type: 'authorization_code',
        redirect_uri: process.env.APPLE_REDIRECT_URI,
      }),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      },
    );

    // 2. ID 토큰에서 이메일 추출
    const idToken = tokenResponse.data.id_token;
    const decoded = jwt.decode(idToken) as { email: string };
    
    if (!decoded || !decoded.email) {
      throw new AppleTokenEmailNotFoundException();
    }
    
    return decoded.email;
  }

  private generateAppleClientSecret(): string {
    // DEPLOYMENT: 애플 개발자 계정에서 받은 privateKey를 적절한 위치에 저장해야 합니다.
    const privateKey = process.env.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n');
    const teamId = process.env.APPLE_TEAM_ID;
    const clientId = process.env.APPLE_CLIENT_ID;
    const keyId = process.env.APPLE_KEY_ID;

    const now = Math.floor(Date.now() / 1000);
    const expiry = now + 15777000; // 6개월

    const clientSecret = jwt.sign({
      iss: teamId,
      iat: now,
      exp: expiry,
      aud: 'https://appleid.apple.com',
      sub: clientId,
    }, privateKey, {
      algorithm: 'ES256',
      header: {
        alg: 'ES256',
        kid: keyId,
      },
    });

    return clientSecret;
  }
}
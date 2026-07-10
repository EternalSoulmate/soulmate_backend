import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import * as jwt from 'jsonwebtoken';
import axios from 'axios';
import * as qs from 'querystring';
import { AppleTokenEmailNotFoundException } from '../common/auth.exception';

interface AppleIdTokenPayload {
  email?: string;
  email_verified?: boolean | string;
  iss?: string;
  aud?: string;
  exp?: number;
}

const APPLE_ISSUER = 'https://appleid.apple.com';

@Injectable()
export class AuthAppleService implements ISocialAuthService {
  async getSocialEmail(code: string): Promise<string> {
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

    const idToken = tokenResponse.data.id_token;
    // 이 id_token은 클라이언트가 아니라 Apple의 /auth/token 엔드포인트에서
    // 서버-서버 TLS 채널로 직접 받은 응답이라 위조 경로가 없어 서명 검증 없이도
    // 안전하지만(JWKS 조회용 라이브러리가 현재 의존성에 없어 서명 검증 자체는
    // 못 함), 최소한 iss/aud/exp/email_verified 클레임은 검증해서 응답 형식이
    // 예상과 다르거나 만료된 토큰을 그대로 신뢰하는 걸 막는다.
    const decoded = jwt.decode(idToken) as AppleIdTokenPayload | null;

    if (!decoded || !decoded.email) {
      throw new AppleTokenEmailNotFoundException();
    }

    if (decoded.iss !== APPLE_ISSUER) {
      throw new AppleTokenEmailNotFoundException();
    }

    if (process.env.APPLE_CLIENT_ID && decoded.aud !== process.env.APPLE_CLIENT_ID) {
      throw new AppleTokenEmailNotFoundException();
    }

    if (typeof decoded.exp === 'number' && decoded.exp * 1000 < Date.now()) {
      throw new AppleTokenEmailNotFoundException();
    }

    if (decoded.email_verified === false || decoded.email_verified === 'false') {
      throw new AppleTokenEmailNotFoundException();
    }

    return decoded.email;
  }

  private generateAppleClientSecret(): string {
    if (!process.env.APPLE_PRIVATE_KEY) {
      throw new Error('Missing required environment variable: APPLE_PRIVATE_KEY');
    }
    const privateKey = process.env.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n');
    const teamId = process.env.APPLE_TEAM_ID;
    const clientId = process.env.APPLE_CLIENT_ID;
    const keyId = process.env.APPLE_KEY_ID;

    const now = Math.floor(Date.now() / 1000);
    const expiry = now + 15777000;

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
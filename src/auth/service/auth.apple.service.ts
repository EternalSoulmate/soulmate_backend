import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import * as jwt from 'jsonwebtoken';
import axios from 'axios';
import * as qs from 'querystring';
import { AuthJwtService } from './auth.jwt.service';
import { AppleTokenEmailNotFoundException } from '../common/auth.exception';

@Injectable()
export class AuthAppleService implements ISocialAuthService {
  constructor(private readonly jwtService: AuthJwtService) {}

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
    const decoded = jwt.decode(idToken) as { email: string };
    
    if (!decoded || !decoded.email) {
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
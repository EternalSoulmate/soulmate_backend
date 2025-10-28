import { Injectable } from '@nestjs/common';
import { ISocialAuthService } from './auth.service.interface';
import axios from 'axios';
import { AuthJwtService } from './auth.jwt.service';
import { GoogleEmailNotFoundException } from '../common/auth.exception';

@Injectable()
export class AuthGoogleService implements ISocialAuthService {
  constructor(private readonly jwtService: AuthJwtService) {}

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
    
    if (!email) {
      throw new GoogleEmailNotFoundException();
    }

    return email;
  }
} 
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IJwtService } from './auth.service.interface';
import { TokenInfo } from '../dto/login.dto';
import { TokenProvider } from '../dto/common.dto';
import { VerifyTokenPayload } from '../dto/verifyTocken.dto';
@Injectable()
export class AuthJwtService implements IJwtService {
  constructor(private readonly jwtService: JwtService) {}

  async getJwtToken(
    email: string,
    id: string,
    provider: TokenProvider,
  ): Promise<TokenInfo> {
    const secretKey = process.env.JWT_SECRET;
    if (!secretKey || secretKey.length < 32) {
      throw new Error('JWT_SECRET environment variable is required and must be at least 32 characters');
    }
    
    const payload = { email, id };
    const accessToken = this.jwtService.sign(payload, {
      secret: secretKey,
      expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '1h',
    });
    const refreshToken = this.jwtService.sign(payload, {
      secret: secretKey,
      expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
    });
    return {
      accessToken,
      refreshToken,
      tokenProvider: provider,
    };
  }

  async verifyToken(token: string): Promise<VerifyTokenPayload> {
    const secretKey = process.env.JWT_SECRET;
    if (!secretKey || secretKey.length < 32) {
      throw new Error('JWT_SECRET environment variable is required and must be at least 32 characters');
    }
    
    const payload = await this.jwtService.verify(token, {
      secret: secretKey,
    });
    return {
      email: payload.email,
      id: payload.id,
      exp: payload.exp,
      iat: payload.iat,
    };
  }

  async validateToken(token: string): Promise<boolean> {
    try {
      const secretKey = process.env.JWT_SECRET;
      if (!secretKey || secretKey.length < 32) {
        return false;
      }
      this.jwtService.verify(token, { secret: secretKey });
      return true;
    } catch (error) {
      return false;
    }
  }
}

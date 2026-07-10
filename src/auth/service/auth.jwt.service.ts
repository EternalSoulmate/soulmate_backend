import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IJwtService } from './auth.service.interface';
import { TokenInfo } from '../dto/login.dto';
import { TokenProvider } from '../dto/common.dto';
import { VerifyTokenPayload } from '../dto/verifyTocken.dto';

/** "1h", "7d", "30m", "60s" 같은 단순 duration 문자열을 초 단위로 변환한다. */
export function parseDurationToSeconds(duration: string): number {
  const match = /^(\d+)(s|m|h|d)$/.exec(duration);
  if (!match) {
    throw new Error(`Invalid duration format: ${duration}`);
  }
  const value = Number(match[1]);
  const unitSeconds = { s: 1, m: 60, h: 3600, d: 86400 }[match[2] as 's' | 'm' | 'h' | 'd'];
  return value * unitSeconds;
}

const DEFAULT_ACCESS_EXPIRES_IN = '1h';
const DEFAULT_REFRESH_EXPIRES_IN = '7d';

@Injectable()
export class AuthJwtService implements IJwtService {
  constructor(private readonly jwtService: JwtService) {}

  getAccessTokenTtlSeconds(): number {
    return parseDurationToSeconds(process.env.JWT_ACCESS_EXPIRES_IN || DEFAULT_ACCESS_EXPIRES_IN);
  }

  getRefreshTokenTtlSeconds(): number {
    return parseDurationToSeconds(process.env.JWT_REFRESH_EXPIRES_IN || DEFAULT_REFRESH_EXPIRES_IN);
  }

  async getJwtToken(
    email: string,
    id: string,
    provider: TokenProvider,
  ): Promise<TokenInfo> {
    const secretKey = process.env.JWT_SECRET;
    if (!secretKey || secretKey.length < 32) {
      throw new Error('JWT_SECRET environment variable is required and must be at least 32 characters');
    }

    const accessToken = this.jwtService.sign({ email, id, type: 'access' }, {
      secret: secretKey,
      expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || DEFAULT_ACCESS_EXPIRES_IN,
    });
    const refreshToken = this.jwtService.sign({ email, id, type: 'refresh' }, {
      secret: secretKey,
      expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || DEFAULT_REFRESH_EXPIRES_IN,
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
      type: payload.type,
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

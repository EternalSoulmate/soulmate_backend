import { LoginDto, TokenInfo } from '../dto/login.dto';
import { VerifyTokenPayload } from '../dto/verifyTocken.dto';

export interface IAuthService {
  login(loginDto: LoginDto): Promise<TokenInfo>;

  getSocialEmail(provider: string, code: string): Promise<string>;

  validatePassword(findPassword: string, loginPassword: string): Promise<void>;

  refresh(refreshToken: string): Promise<TokenInfo>;

  logout(accessToken: string, refreshToken: string): Promise<void>;
}

export interface ISocialAuthService {
  getSocialEmail(code: string): Promise<string>;
}

export interface IJwtService {
  getJwtToken(
    email: string,
    userId: string,
    provider: string
  ): Promise<TokenInfo>;

  verifyToken(token: string): Promise<VerifyTokenPayload>;

  validateToken(token: string): Promise<boolean>;

  getAccessTokenTtlSeconds(): number;

  getRefreshTokenTtlSeconds(): number;
}

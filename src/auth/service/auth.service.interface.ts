import { SocialType, SocialProfileDto, TokenPayloadDto } from '../dto/common.dto';
import { TokenResponseDto } from '../dto/login.dto';

export interface IAuthService {
  // 로그인 (소셜 로그인 포함)
  login(provider: SocialType, token: string): Promise<TokenResponseDto>;
  
  // 토큰 갱신
  refresh(refreshToken: string): Promise<TokenResponseDto>;
  
  // 로그아웃
  logout(accessToken: string, refreshToken: string): Promise<void>;
  
  // 토큰 검증
  validateToken(token: string): boolean;
}

export interface IJwtService {
  generateToken(payload: TokenPayloadDto, expiresIn?: string): string;
  verifyToken(token: string): TokenPayloadDto;
  validateToken(token: string): boolean;
}

export interface IAuthSocialProvider {
  getProfile(accessToken: string): Promise<SocialProfileDto>;
} 
import { LoginDto, TokenInfo } from "../dto/login.dto";
import { VerifyTokenPayload } from "../dto/verifyTocken.dto";

export interface IAuthService {
  // 로그인 (소셜 로그인 포함)
  login(loginDto: LoginDto): Promise<TokenInfo>;

  // 소셜 로그인에서 이메일 가져오기
  getSocialEmail(provider: string, code: string): Promise<string>;

  // 비밀번호 검증
  validatePassword(findPassword: string, loginPassword: string): Promise<void>;

  // 토큰 갱신
  refresh(refreshToken: string): Promise<TokenInfo>;

  // 로그아웃
  logout(accessToken: string, refreshToken: string): Promise<void>;
}

export interface ISocialAuthService {
  // 소셜 로그인(카카오, 구글, 애플)에서 이메일 정보를 받아오기
  getSocialEmail(code: string): Promise<string>;
}

export interface IJwtService {
  // 이메일과 제공자 정보로 JWT 토큰 발급
  getJwtToken(
    email: string,
    userId: string,
    provider: string
  ): Promise<TokenInfo>;

  // 토큰 검증 및 이메일 추출
  verifyToken(token: string): Promise<VerifyTokenPayload>;

  // 토큰 유효성 검사
  validateToken(token: string): Promise<boolean>;
}

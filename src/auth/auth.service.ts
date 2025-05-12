import { Inject, Injectable } from "@nestjs/common";
import { IAuthRepository } from "./repository/auth.repository.interface";
import {
  InvalidPasswordException,
  RefreshTokenEmailNotFoundException,
  RefreshTokenInvalidException,
  SocialLoginRequireCodeException,
  UnsupportedProviderException,
  EmailNotVerifiedException,
} from "./common/auth.exception";
import { LoginDto, TokenInfo } from "./dto/login.dto";
import { compare } from "bcryptjs";
import { createHash } from "crypto";
import { TokenProvider } from "./dto/common.dto";
import { AuthKakaoService } from "./service/auth.kakao.service";
import { AuthGoogleService } from "./service/auth.google.service";
import { AuthAppleService } from "./service/auth.apple.service";
import { AuthJwtService } from "./service/auth.jwt.service";
import { IAuthService } from "./service/auth.service.interface";

@Injectable()
export class AuthService implements IAuthService {
  constructor(
    @Inject("IAuthRepository") private readonly authRepository: IAuthRepository,
    private readonly kakaoService: AuthKakaoService,
    private readonly googleService: AuthGoogleService,
    private readonly appleService: AuthAppleService,
    private readonly jwtService: AuthJwtService
  ) {}

  // 로그인 처리
  async login(loginDto: LoginDto): Promise<TokenInfo> {
    const email =
      loginDto.provider === "email"
        ? loginDto.email
        : await this.getSocialEmail(loginDto.provider, loginDto.code);

    const user = await this.authRepository.findUserbyEmail(email);
    if (!user.isVerified) {
      throw new EmailNotVerifiedException();
    }

    const tokenInfo = await this.jwtService.getJwtToken(
      email,
      user.id,
      loginDto.provider
    );

    return tokenInfo;
  }

  // 비밀번호 검증
  async validatePassword(
    findPassword: string,
    loginPassword: string
  ): Promise<void> {
    const firstHash: string = createHash("sha256")
      .update(loginPassword)
      .digest("hex");

    const isMatch = await compare(
      Buffer.from(firstHash, "utf8").toString(),
      findPassword
    );
    if (!isMatch) {
      throw new InvalidPasswordException();
    }
  }

  checkAuth;

  async getSocialEmail(provider: TokenProvider, code: string): Promise<string> {
    if (!code) {
      throw new SocialLoginRequireCodeException();
    }
    // 소셜 로그인 제공자 확인
    switch (provider) {
      case "kakao":
        return this.kakaoService.getSocialEmail(code);
      case "google":
        return this.googleService.getSocialEmail(code);
      case "apple":
        return this.appleService.getSocialEmail(code);
      default:
        throw new UnsupportedProviderException();
    }
  }

  async refresh(refreshToken: string): Promise<TokenInfo> {
    let email: string;

    try {
      const payload = await this.jwtService.verifyToken(refreshToken);
      email = payload.email;
    } catch (error) {
      throw new RefreshTokenInvalidException();
    }

    if (!email) {
      throw new RefreshTokenEmailNotFoundException();
    }

    const user = await this.authRepository.findUserbyEmail(email);

    // 새 토큰 발급
    return await this.jwtService.getJwtToken(email, user.id, "email");
  }

  /**
   * 로그아웃
   */
  async logout(accessToken: string, refreshToken: string): Promise<void> {
    // TODO: 레디스 구현 시 추가 예정
  }
}

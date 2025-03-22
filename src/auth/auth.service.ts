import { Inject, Injectable } from '@nestjs/common';
import { IAuthRepository } from './repository/auth.repository.interface';
import { InvalidTokenException, SocialProfileException } from './common/auth.exception';
import { IAuthService, IJwtService, IAuthSocialProvider } from './service/auth.service.interface';
import { AuthUserDto, SocialProfileDto, SocialType, TokenPayloadDto } from './dto/common.dto';
import { TokenResponseDto } from './dto/login.dto';
import { ConfigService } from '@nestjs/config';
import { TokenConfigDto, UserCreationInfoDto } from './dto/auth.dto';

@Injectable()
export class AuthService implements IAuthService {
  constructor(
    @Inject('IAuthRepository') private readonly authRepository: IAuthRepository,
    @Inject('IJwtService') private readonly jwtService: IJwtService,
    @Inject('SOCIAL_PROVIDERS') private readonly socialProviders: Record<SocialType, IAuthSocialProvider>,
    private readonly configService: ConfigService
  ) {}

  /**
   * 소셜 로그인 처리
   */
  async login(provider: SocialType, token: string): Promise<TokenResponseDto> {
    const socialProvider = this.findSocialProvider(provider);
    const profile = await this.getSocialProfile(provider, socialProvider, token);
    const user = await this.findOrCreateUser({ 
      username: profile.name,
      email: profile.email,
      provider,
      providerId: profile.id
    });
    
    return this.issueTokens(user);
  }

  /**
   * 토큰 갱신
   */
  async refresh(refreshToken: string): Promise<TokenResponseDto> {
    this.jwtService.verifyToken(refreshToken);
    const user = await this.getUserByRefreshToken(refreshToken);
    return this.issueTokens(user);
  }
  
  /**
   * 로그아웃
   */
  async logout(accessToken: string, refreshToken: string): Promise<void> {
    // TODO: 레디스 구현 시 추가 예정
  }
  
  /**
   * 토큰 검증
   */
  validateToken(token: string): boolean {
    return this.jwtService.validateToken(token);
  }

  /**
   * 소셜 프로바이더 조회 (순수 함수)
   */
  private findSocialProvider(provider: SocialType): IAuthSocialProvider {
    const socialProvider = this.socialProviders[provider];
    if (!socialProvider) throw new InvalidTokenException();
    return socialProvider;
  }
  
  /**
   * 리프레시 토큰으로 사용자 조회 (순수 함수)
   */
  private async getUserByRefreshToken(refreshToken: string): Promise<AuthUserDto> {
    const user = await this.authRepository.findUserByRefreshToken(refreshToken);
    if (!user) throw new InvalidTokenException();
    return user;
  }

  /**
   * 소셜 프로필 정보 조회 (순수 함수)
   */
  private async getSocialProfile(
    provider: SocialType, 
    socialProvider: IAuthSocialProvider, 
    token: string
  ): Promise<SocialProfileDto> {
    const profile = await socialProvider.getProfile(token);
    if (!profile) throw new SocialProfileException(provider);
    return profile;
  }

  /**
   * 사용자 조회 또는 생성 (순수 함수)
   */
  private async findOrCreateUser(userInfo: UserCreationInfoDto): Promise<AuthUserDto> {
    let user = await this.authRepository.findUserByProvider(
      userInfo.provider, 
      userInfo.providerId
    );
    
    if (!user) {
      user = await this.authRepository.createUser(userInfo);
    }
    
    return user;
  }

  /**
   * 토큰 발급 (순수 함수)
   */
  private async issueTokens(user: AuthUserDto): Promise<TokenResponseDto> {
    const payload: TokenPayloadDto = { sub: user.id, username: user.username };
    const config: TokenConfigDto = {
      accessExpiry: this.configService.get<string>('JWT_ACCESS_EXPIRY', '1h'),
      refreshExpiry: this.configService.get<string>('JWT_REFRESH_EXPIRY', '7d')
    };
    
    const accessToken = this.jwtService.generateToken(payload, config.accessExpiry);
    const refreshToken = this.jwtService.generateToken(payload, config.refreshExpiry);

    await this.authRepository.saveRefreshToken(user.id, refreshToken);
    return { accessToken, refreshToken };
  }
}

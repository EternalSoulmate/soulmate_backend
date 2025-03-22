import { Injectable } from '@nestjs/common';
import { AuthUserDto, SocialType } from '../dto/common.dto';
import { IAuthRepository } from './auth.repository.interface';
import { UserCreationInfoDto } from '../dto/auth.dto';

@Injectable()
export class AuthRepository implements IAuthRepository {
  async findUserByProvider(provider: SocialType, providerId: string): Promise<AuthUserDto | null> {
    // DB에서 소셜 로그인 정보로 사용자 조회
    return null;
  }

  async createUser(userData: UserCreationInfoDto): Promise<AuthUserDto> {
    // DB에 새 사용자 생성
    return null;
  }

  async saveRefreshToken(userId: string, refreshToken: string): Promise<void> {
    // 리프레시 토큰 저장
  }
  
  async findUserByRefreshToken(refreshToken: string): Promise<AuthUserDto | null> {
    // 리프레시 토큰으로 사용자 조회
    return null;
  }
} 
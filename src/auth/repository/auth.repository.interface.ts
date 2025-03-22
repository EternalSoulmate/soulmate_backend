import { AuthUserDto, SocialType } from '../dto/common.dto';
import { UserCreationInfoDto } from '../dto/auth.dto';

export interface IAuthRepository {
  findUserByProvider(provider: SocialType, providerId: string): Promise<AuthUserDto | null>;
  createUser(userData: UserCreationInfoDto): Promise<AuthUserDto>;
  saveRefreshToken(userId: string, refreshToken: string): Promise<void>;
  findUserByRefreshToken(refreshToken: string): Promise<AuthUserDto | null>;
} 
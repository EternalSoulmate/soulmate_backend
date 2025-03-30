import { TokenProvider } from './common.dto';

/**
 * 토큰 발급에 필요한 설정 DTO
 */
export interface TokenConfigDto {
  accessExpiry: string;
  refreshExpiry: string;
}

/**
 * 사용자 생성에 필요한 정보 DTO
 */
export interface UserCreationInfoDto {
  username: string;
  email: string;
  provider: TokenProvider;
  providerId: string;
} 
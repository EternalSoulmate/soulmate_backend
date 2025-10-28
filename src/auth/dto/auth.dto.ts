import { TokenProvider } from './common.dto';

export interface TokenConfigDto {
  accessExpiry: string;
  refreshExpiry: string;
}

export interface UserCreationInfoDto {
  username: string;
  email: string;
  provider: TokenProvider;
  providerId: string;
} 
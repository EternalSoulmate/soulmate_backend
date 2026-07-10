import { User } from '../../common/databases/postgre/entity/user.entity';
export interface IAuthRepository {
  findUserbyEmail(email: string): Promise<User | null>;
  saveRefreshToken(userId: string, refreshToken: string): Promise<void>;
} 
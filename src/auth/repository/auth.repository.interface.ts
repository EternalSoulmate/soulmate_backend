import { User } from '../../common/databases/postgre/entity/user.entity';
export interface IAuthRepository {
  findUserbyEmail(email: string): Promise<User>;
  saveRefreshToken(userId: string, refreshToken: string): Promise<void>;
} 
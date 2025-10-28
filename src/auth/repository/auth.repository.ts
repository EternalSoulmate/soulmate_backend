import { Injectable } from '@nestjs/common';
import { IAuthRepository } from './auth.repository.interface';
import { Repository } from 'typeorm';
import { User } from '../../common/databases/postgre/entity/user.entity'; 
import { InjectRepository } from '@nestjs/typeorm';

@Injectable()
export class AuthRepository implements IAuthRepository {
  constructor(
    @InjectRepository(User) private userRepository: Repository<User>
  ) {}
  
  async findUserbyEmail(email: string): Promise<User> {
    return await this.userRepository.findOneOrFail({ where: { email } });
  }

  async saveRefreshToken(userId: string, refreshToken: string): Promise<void> {
  }
}
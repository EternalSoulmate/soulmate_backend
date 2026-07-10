import { Injectable } from '@nestjs/common';
import { IAuthRepository } from './auth.repository.interface';
import { Repository } from 'typeorm';
import { User } from '../../common/databases/postgre/entity/user.entity';
import { InjectRepository } from '@nestjs/typeorm';

@Injectable()
export class AuthRepository implements IAuthRepository {
  constructor(
    @InjectRepository(User) private userRepository: Repository<User>,
  ) {}

  async findUserbyEmail(email: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { email },
      relations: { localAccount: true },
    });
  }

  async saveRefreshToken(userId: string, refreshToken: string): Promise<void> {
    // TODO: Implement refresh token storage
    // This could be stored in:
    // - A separate refresh_tokens table
    // - Redis for faster access and expiration
    // - User entity as a field (less secure)
  }
}
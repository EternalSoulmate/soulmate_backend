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
  
  async findUserbyEmail(email: string): Promise<User> {// 여기서 비밀번호만 보내주면 될지 아니면 그냥 전체를 넘기면 될지 고민
    return await this.userRepository.findOneOrFail({ where: { email } });
  }

  async saveRefreshToken(userId: string, refreshToken: string): Promise<void> {
    // 리프레시 토큰 저장
  }
}
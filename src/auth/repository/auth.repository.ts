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
    // User.email은 저장 시점에 항상 소문자로 정규화되므로, 조회 입력값도
    // 동일하게 소문자화해야 대소문자가 다른 로그인 시도(Test@a.com 등)가 매칭된다.
    return this.userRepository.findOne({
      where: { email: email.trim().toLowerCase() },
      relations: { localAccount: true },
    });
  }
}
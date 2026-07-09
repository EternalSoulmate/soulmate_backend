import { Injectable } from '@nestjs/common';
import { User } from '../common/databases/postgre/entity/user.entity';
import { CreatingUserDto } from './dto/createUser';
import { RedisConnection } from '../common/databases/redis/redisConnect';
import { LocalAuth } from '../common/databases/postgre/entity/localAuth.entity';
import {
  SocialAuth,
  Provider,
} from '../common/databases/postgre/entity/socialAuth.entity';
import { S3Connection } from '../common/databases/s3/s3Connect';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, QueryRunner } from 'typeorm';
@Injectable()
export class UsersRepository {
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @InjectRepository(LocalAuth)
    private localAuthRepository: Repository<LocalAuth>,
    @InjectRepository(SocialAuth)
    private socialAuthRepository: Repository<SocialAuth>,
    private readonly redisConnection: RedisConnection,
    private readonly s3Connection: S3Connection,
  ) {}

  async findUserById(id: string): Promise<User> {
    const user = await this.userRepository.findOne({ where: { id } });
    return user;
  }

  async findUserByEmail(email: string): Promise<User> {
    const user = await this.userRepository.findOne({ where: { email } });
    return user;
  }

  async createUser(user: CreatingUserDto, queryRunner?: QueryRunner): Promise<User> {
    const createdUser = this.userRepository.create(user);
    if (queryRunner) {
      return queryRunner.manager.save(createdUser);
    }
    return this.userRepository.save(createdUser);
  }

  async createLocalAuth(userId: string, password: string, queryRunner?: QueryRunner): Promise<void> {
    const localAuth = this.localAuthRepository.create({
      user: { id: userId },
      password,
    });
    if (queryRunner) {
      await queryRunner.manager.save(localAuth);
    } else {
      await this.localAuthRepository.save(localAuth);
    }
  }

  async createSocialAuth(
    userId: string,
    provider: Provider,
    socialId: string,
    queryRunner?: QueryRunner,
  ): Promise<void> {
    const socialAuth = this.socialAuthRepository.create({
      user: { id: userId },
      provider,
      socialId,
    });
    if (queryRunner) {
      await queryRunner.manager.save(socialAuth);
    } else {
      await this.socialAuthRepository.save(socialAuth);
    }
  }

  async updateUserIsVerified(
    email: string,
    isVerified: boolean,
  ): Promise<void> {
    await this.userRepository.update({ email }, { isVerified });
  }

  async updateUser(id: string, updateData: Partial<User>): Promise<User> {
    const user = await this.userRepository.findOne({ where: { id } });
    const updatedUser = this.userRepository.merge(user, updateData);
    return this.userRepository.save(updatedUser);
  }

  async softDeleteUser(id: string, reason?: string): Promise<void> {
    if (reason) {
      await this.userRepository.update({ id }, { deleteReason: reason });
    }
    await this.userRepository.softDelete({ id });
  }

  async setEmailVerificationCode(key: string, code: string): Promise<void> {
    const redis = this.redisConnection.getConnection();
    const result = await redis.set(key, code, 'EX', 300);
  }

  async getEmailVerificationCode(key: string): Promise<string> {
    const redis = this.redisConnection.getConnection();
    return redis.get(key);
  }

  async deleteEmailVerificationCode(key: string): Promise<void> {
    const redis = this.redisConnection.getConnection();
    await redis.del(key);
  }

  async findUserByEmailWithDeleted(email: string): Promise<User> {
    return this.userRepository.findOne({
      where: { email },
      withDeleted: true,
    });
  }

  async restoreUser(id: string): Promise<void> {
    await this.userRepository.restore({ id });
  }

  async updateUserPassword(userId: string, hashedPassword: string): Promise<void> {
    await this.localAuthRepository.update(
      { userId },
      { password: hashedPassword },
    );
  }
}

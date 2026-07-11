import { Injectable } from '@nestjs/common';
import { ResourceConflictException } from '../common/exceptions/base.exception';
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

  async findUserById(id: string): Promise<User | null> {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: { localAccount: true, socialAccount: true },
    });
    return user;
  }

  async findUserByEmail(email: string): Promise<User | null> {
    // User.email은 저장 시점에 항상 소문자로 정규화되므로, 조회 입력값도
    // 동일하게 소문자화해야 대소문자가 다른 입력(Test@a.com 등)이 매칭된다.
    const user = await this.userRepository.findOne({
      where: { email: email.trim().toLowerCase() },
      relations: { localAccount: true, socialAccount: true },
    });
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
    // .update()는 엔티티의 @BeforeUpdate 훅을 거치지 않는 raw 쿼리라 여기서도
    // 직접 정규화해야 한다 — 훅에만 기대면 이 경로가 조용히 빠진다.
    await this.userRepository.update({ email: email.trim().toLowerCase() }, { isVerified });
  }

  async updateUser(id: string, updateData: Partial<User>, queryRunner?: QueryRunner): Promise<User> {
    const manager = queryRunner ? queryRunner.manager : this.userRepository.manager;
    const user = await manager.findOne(User, { where: { id } });
    if (!user) {
      throw new Error(`User not found: ${id}`);
    }

    // 낙관적 락: 조회 시점의 version과 다르면(동시 수정 발생) 업데이트를 거부한다.
    const expectedVersion = user.version;
    const merged = manager.merge(User, user, updateData);

    const result = await manager
      .createQueryBuilder(User, 'user', queryRunner)
      .update(User)
      .set({
        name: merged.name,
        profileImage: merged.profileImage,
      })
      .where('id = :id', { id })
      .andWhere('version = :version', { version: expectedVersion })
      .execute();

    if (result.affected === 0) {
      throw new ResourceConflictException('User', '다른 요청에 의해 이미 수정되었습니다. 다시 시도해주세요.');
    }

    const updatedUser = await manager.findOne(User, {
      where: { id },
      relations: { localAccount: true, socialAccount: true },
    });
    if (!updatedUser) {
      throw new Error(`User not found after update: ${id}`);
    }
    return updatedUser;
  }

  async softDeleteUser(id: string, reason?: string, queryRunner?: QueryRunner): Promise<void> {
    const manager = queryRunner ? queryRunner.manager : this.userRepository.manager;
    if (reason) {
      await manager.update(User, { id }, { deleteReason: reason });
    }
    await manager.softDelete(User, { id });
  }

  async setEmailVerificationCode(key: string, code: string): Promise<void> {
    const redis = this.redisConnection.getConnection();
    await redis.set(key, code, 'EX', 300);
  }

  async getEmailVerificationCode(key: string): Promise<string | null> {
    const redis = this.redisConnection.getConnection();
    return redis.get(key);
  }

  async deleteEmailVerificationCode(key: string): Promise<void> {
    const redis = this.redisConnection.getConnection();
    await redis.del(key);
  }

  async findUserByEmailWithDeleted(email: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { email: email.trim().toLowerCase() },
      withDeleted: true,
      relations: { localAccount: true, socialAccount: true },
    });
  }

  async restoreUser(id: string): Promise<void> {
    await this.userRepository.restore({ id });
  }

  async updateUserPassword(userId: string, hashedPassword: string, queryRunner?: QueryRunner): Promise<void> {
    const manager = queryRunner ? queryRunner.manager : this.localAuthRepository.manager;
    await manager.update(
      LocalAuth,
      { userId },
      { password: hashedPassword },
    );
  }
}

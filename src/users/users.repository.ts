import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { User } from "../common/databases/postgre/entity/user.entity";
import { Repository } from "typeorm";
import { CreateUserReqDto } from "./dto/createUser";
import { RedisConnection } from "../common/databases/redis/redisConnect";

@Injectable()
export class UsersRepository {
  constructor(
    // 단순 유저 정보 접근, 저장, 조회 -> Repository함수 사용
    @InjectRepository(User)
    private userRepository: Repository<User>,
    private readonly redisConnection: RedisConnection
  ) {}

  // 유저id로 유저 조회
  async findUserById(id: string): Promise<User> {
    const user = await this.userRepository.findOne({ where: { id } });
    return user;
  }

  // 유저 이메일로 유저 조회
  async findUserByEmail(email: string): Promise<User> {
    const user = await this.userRepository.findOne({ where: { email } });
    return user;
  }

  // 유저 생성
  async createUser(user: CreateUserReqDto): Promise<User> {
    const createdUser = this.userRepository.create(user);
    return this.userRepository.save(createdUser);
  }

  async updateUserIsVerified(
    email: string,
    isVerified: boolean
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
    const result = await redis.set(key, code, "EX", 300);
    console.log(result);
  }

  async getEmailVerificationCode(key: string): Promise<string> {
    const redis = this.redisConnection.getConnection();
    return await redis.get(key);
  }

  async deleteEmailVerificationCode(key: string): Promise<void> {
    const redis = this.redisConnection.getConnection();
    await redis.del(key);
  }
  async findUserByEmailWithDeleted(email: string): Promise<User> {
    return this.userRepository.findOne({
      where: { email },
      withDeleted: true, // 삭제된 사용자도 포함
    });
  }

  async restoreUser(id: string): Promise<void> {
    await this.userRepository.restore({ id });
  }
}

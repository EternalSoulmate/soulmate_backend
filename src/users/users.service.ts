import {
  Injectable,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { User } from '../common/databases/postgre/entity/user.entity';
import { UsersRepository } from './users.repository';
import {
  CreateUserResDto,
  CreateUserReqDto,
  CreatingUserDto,
} from './dto/createUser';
import { NotGetProviderException } from './users.exception';
import { isValidPassword, PASSWORD_POLICY_MESSAGE, PASSWORD_MIN_LENGTH } from '../common/validators/password.policy';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { compare } from 'bcryptjs';
import { EmailService } from '../common/email/email.service';
import {
  EmailVerificationResDto,
  SendEmailVerificationCodeResDto,
} from './dto/emailAvailable';
import { UpdateUserReqDto, ChangePasswordResDto, RequestPasswordResetResDto, ResetPasswordResDto } from './dto/updateUser';
import { UpdateUserResDto } from './dto/updateUser';
import { DeleteUserResDto } from './dto/deleteUser';
import { RestoreUserResDto } from './dto/restoreUser';
import { RestoreUserReqDto } from './dto/restoreUser';
import { TransactionManager } from '../common/databases/postgre/transaction.manager';
import { Provider } from '../common/databases/postgre/entity/socialAuth.entity';
import { S3Connection } from '../common/databases/s3/s3Connect';
import { BaseService } from '../common/base/base.service';
import { ResourceNotFoundException, ResourceConflictException, UnauthorizedAccessException } from '../common/exceptions/base.exception';
import { RedisConnection } from '../common/databases/redis/redisConnect';
import { getIntEnv } from '../common/config/env.util';

@Injectable()
export class UsersService extends BaseService<User> {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly emailService: EmailService,
    private readonly transactionManager: TransactionManager,
    private readonly s3Connection: S3Connection,
    private readonly redisConnection: RedisConnection,
  ) {
    super(UsersService.name);
  }

  async findById(id: string): Promise<User | null> {
    return this.findUserById(id);
  }

  async findAll(): Promise<User[]> {
    this.logDebug('Fetching all users');
    // UsersService는 전체 사용자 조회 기능을 제공하지 않음
    this.logWarn('findAll() not implemented for UsersService');
    return [];
  }

  async create(data: CreateUserReqDto): Promise<User> {
    const result = await this.createUser(data);
    const user = await this.usersRepository.findUserById(result.data.id);
    if (!user) {
      throw new ResourceNotFoundException('User', result.data.id);
    }
    return user;
  }

  async update(id: string, data: UpdateUserReqDto): Promise<User> {
    await this.updateUser(id, data);
    const user = await this.usersRepository.findUserById(id);
    if (!user) {
      throw new ResourceNotFoundException('User', id);
    }
    return user;
  }

  async delete(id: string): Promise<void> {
    await this.softDeleteUser(id);
  }

  async findUserById(id: string): Promise<User | null> {
    this.logDebug(`Finding user by id: ${id}`);
    const user = await this.usersRepository.findUserById(id);
    if (!user) {
      this.logWarn(`User not found: ${id}`);
    }
    return user;
  }

  async createUser(
    userDto: CreateUserReqDto,
    userImage?: Express.Multer.File,
    local?: {
      password: string;
    },
    social?: {
      provider: Provider;
      socialId: string;
    },
  ): Promise<CreateUserResDto> {
    this.logDebug(`Creating user: ${userDto.email}`);
    if (!local && !social) {
      this.logError('No provider specified for user creation');
      throw new NotGetProviderException();
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(userDto.email)) {
      this.logWarn(`Invalid email format: ${userDto.email}`);
      throw new UnauthorizedAccessException('유효하지 않은 이메일 형식입니다.');
    }

    // Validate password strength for local accounts
    // DTO의 @Matches 데코레이터와 동일한 정책(password.policy.ts)을 재사용한다 —
    // 과거엔 이 서비스 레이어가 별도의(더 느슨하면서도 다른 기준의) 정규식을 써서
    // DTO는 통과시키는 비밀번호를 서비스가 다시 거부하는 모순이 있었다.
    if (local && !isValidPassword(local.password)) {
      throw new UnauthorizedAccessException(
        local.password.length < PASSWORD_MIN_LENGTH
          ? `비밀번호는 최소 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`
          : PASSWORD_POLICY_MESSAGE,
      );
    }

    const findUser = await this.usersRepository.findUserByEmail(userDto.email);
    if (findUser) {
      this.logWarn(`User already exists: ${userDto.email}`);
      throw new ResourceConflictException('User', 'already exists');
    }

    const userImageUrl = await this.resolveProfileImageUrl(userImage);

    const createdUser = await this.transactionManager.runInTransaction(
      async (queryRunner) => {
        const userEntity: CreatingUserDto = {
          email: userDto.email,
          name: userDto.name,
          isVerified: false,
          profileImage: userImageUrl,
        };
        const createdUser = await this.usersRepository.createUser(userEntity, queryRunner);
        if (local) {
          const hashedPassword = await this.hashPassword(local.password);
          await this.usersRepository.createLocalAuth(
            createdUser.id,
            hashedPassword,
            queryRunner,
          );
        } else {
          if (!social) {
            throw new NotGetProviderException();
          }
          await this.usersRepository.createSocialAuth(
            createdUser.id,
            social.provider,
            social.socialId,
            queryRunner,
          );
        }
        return createdUser;
      },
    );

    // 계정(User/LocalAuth 또는 SocialAuth)은 이미 트랜잭션으로 커밋된 뒤다 —
    // 인증 메일 발송 자체가 실패해도(메일 서버 장애 등) 여기서 그대로 던지면
    // 계정은 이미 생겼는데 클라이언트는 "가입 실패(500)"로 보고, 같은 이메일로
    // 재시도하면 "이미 존재하는 사용자"로 막히는 복구 불가능한 상태가 된다.
    // 실패해도 가입 자체는 성공시키고, 사용자는 /users/email 인증코드 재발급으로
    // 복구할 수 있게 한다.
    try {
      await this.sendEmailVerificationCode(createdUser.email);
    } catch (error) {
      this.logError(`인증 메일 발송 실패 (가입은 계속 진행): ${error}`);
    }

    this.logDebug(`User created successfully: ${createdUser.id}`);
    return {
      success: true,
      data: {
        id: createdUser.id,
        email: createdUser.email,
        name: createdUser.name,
        profileImage: createdUser.profileImage ?? 'https://defaultImage.png',
      },
    };
  }

  private async resolveProfileImageUrl(
    userImage?: Express.Multer.File,
  ): Promise<string> {
    if (!userImage) {
      return 'https://defaultImage.png';
    }

    try {
      return await this.s3Connection.saveUserImage(userImage);
    } catch {
      return 'https://defaultImage.png';
    }
  }

  private async hashPassword(password: string): Promise<string> {
    const firstHash: string = crypto
      .createHash('sha256')
      .update(password)
      .digest('hex');
    const saltRounds = getIntEnv('JWT_SALT', 10);
    return bcrypt.hash(firstHash, saltRounds);
  }

  async sendEmailVerificationCode(
    email: string,
  ): Promise<SendEmailVerificationCodeResDto> {
    // rate-limit 키/인증 코드 저장 키가 전부 email 문자열 그대로라, 정규화하지
    // 않으면 Test@a.com으로 요청하고 test@a.com으로 인증하는 식의 대소문자
    // 불일치가 서로 다른 키로 취급되어 rate limit이 사실상 우회되거나 인증
    // 코드를 못 찾는 문제가 생긴다. User.email이 항상 소문자로 저장되는 것과
    // 짝을 맞춘다.
    email = email.trim().toLowerCase();
    this.logDebug(`Sending email verification code to: ${email}`);

    // Rate limiting: prevent spam of verification codes
    const rateLimitKey = `email-verify-rate:${email}`;
    try {
      const redis = this.redisConnection.getConnection();
      const existingCode = await redis.get(rateLimitKey);
      if (existingCode) {
        this.logWarn(`Rate limit exceeded for email: ${email}`);
        throw new UnauthorizedAccessException('인증 코드 요청이 너무 빠릅니다. 잠시 후 다시 시도해주세요.');
      }
      await redis.set(rateLimitKey, '1', 'EX', 60);
    } catch (error) {
      if (error instanceof UnauthorizedAccessException) {
        throw error;
      }
      this.logWarn('Rate limit check failed for email verification');
    }

    // 더 강력한 인증 코드 생성 (8자리 영숫자 혼합)
    const characters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // I, O, 0, 1 제외 (혼동 방지)
    let verificationCode = '';
    for (let i = 0; i < 8; i++) {
      verificationCode += characters.charAt(Math.floor(Math.random() * characters.length));
    }

    await this.usersRepository.setEmailVerificationCode(
      email,
      verificationCode,
    );
    const textContent = `인증 코드는 ${verificationCode}입니다.\n 인증 코드는 5분간 유효합니다.`;

    await this.emailService.sendEmail(
      email,
      '이메일 인증 메일',
      textContent,
      'text',
    );
    this.logDebug(`Email verification code sent to: ${email}`);
    return {
      success: true,
      data: true,
    };
  }

  async verifyEmailVerificationCode(
    email: string,
    verificationCode: string,
  ): Promise<EmailVerificationResDto> {
    email = email.trim().toLowerCase();
    this.logDebug(`Verifying email code for: ${email}`);
    
    if (!verificationCode || verificationCode.length !== 8) {
      this.logWarn(`Invalid verification code format for: ${email}`);
      throw new UnauthorizedAccessException('유효하지 않은 인증 코드 형식입니다.');
    }
    
    const storedCode =
      await this.usersRepository.getEmailVerificationCode(email);
    
    if (!storedCode) {
      this.logWarn(`No verification code found for: ${email}`);
      throw new UnauthorizedAccessException('인증 코드가 만료되었습니다. 다시 요청해주세요.');
    }
    
    const isVerified = storedCode === verificationCode;
    if (!isVerified) {
      this.logWarn(`Email verification failed for: ${email}`);
      throw new UnauthorizedAccessException('이메일 인증 실패');
    }
    
    await this.usersRepository.updateUserIsVerified(email, true);
    // Delete the used verification code to prevent reuse
    await this.usersRepository.deleteEmailVerificationCode(email);
    
    this.logDebug(`Email verified successfully for: ${email}`);
    return {
      success: true,
      data: isVerified,
    };
  }

  async updateUser(
    id: string,
    updateData: UpdateUserReqDto,
  ): Promise<UpdateUserResDto> {
    this.logDebug(`Updating user: ${id}`);
    const user = await this.usersRepository.findUserById(id);
    if (!user) {
      this.logWarn(`User not found for update: ${id}`);
      throw new ResourceNotFoundException('User', id);
    }

    // Password change with current password verification
    let hashedNewPassword: string | undefined;
    if (updateData.currentPassword && updateData.newPassword) {
      if (!user.localAccount || !user.localAccount.password) {
        throw new UnauthorizedAccessException('로컬 계정이 아닙니다.');
      }
      const firstHash: string = createHash('sha256')
        .update(updateData.currentPassword)
        .digest('hex');
      const isMatch = await compare(
        Buffer.from(firstHash, 'utf8').toString(),
        user.localAccount.password,
      );
      if (!isMatch) {
        throw new UnauthorizedAccessException('현재 비밀번호가 올바르지 않습니다.');
      }
      hashedNewPassword = await this.hashPassword(updateData.newPassword);
    } else if (updateData.newPassword && !updateData.currentPassword) {
      throw new UnauthorizedAccessException('현재 비밀번호가 필요합니다.');
    }

    // 비밀번호 변경과 프로필 업데이트는 서로 다른 테이블에 대한 쓰기이므로 하나의 트랜잭션으로 묶는다.
    const updatedUser = await this.transactionManager.runInTransaction(async (queryRunner) => {
      if (hashedNewPassword) {
        await this.usersRepository.updateUserPassword(user.id, hashedNewPassword, queryRunner);
      }
      return this.usersRepository.updateUser(id, updateData, queryRunner);
    });

    this.logDebug(`User updated successfully: ${id}`);
    return {
      data: {
        email: updatedUser.email,
        name: updatedUser.name,
        profileImage: updatedUser.profileImage ?? 'https://defaultImage.png',
      },
      success: true,
    };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<ChangePasswordResDto> {
    this.logDebug(`Changing password for user: ${userId}`);
    const user = await this.usersRepository.findUserById(userId);
    if (!user) {
      throw new ResourceNotFoundException('User', userId);
    }

    if (!user.localAccount || !user.localAccount.password) {
      throw new UnauthorizedAccessException('로컬 계정이 아닙니다.');
    }

    const firstHash: string = createHash('sha256')
      .update(currentPassword)
      .digest('hex');
    const isMatch = await compare(
      Buffer.from(firstHash, 'utf8').toString(),
      user.localAccount.password,
    );
    if (!isMatch) {
      throw new UnauthorizedAccessException('현재 비밀번호가 올바르지 않습니다.');
    }
    
    const hashedPassword = await this.hashPassword(newPassword);
    await this.usersRepository.updateUserPassword(userId, hashedPassword);
    
    this.logDebug(`Password changed successfully for user: ${userId}`);
    return {
      success: true,
      data: true,
    };
  }

  async requestPasswordReset(email: string): Promise<RequestPasswordResetResDto> {
    email = email.trim().toLowerCase();
    this.logDebug(`Requesting password reset for: ${email}`);

    // Rate limiting: prevent spam of password reset emails
    const rateLimitKey = `password-reset-rate:${email}`;
    try {
      const redis = this.redisConnection.getConnection();
      const existing = await redis.get(rateLimitKey);
      if (existing) {
        this.logWarn(`Rate limit exceeded for password reset: ${email}`);
        throw new UnauthorizedAccessException('비밀번호 재설정 요청이 너무 빠릅니다. 잠시 후 다시 시도해주세요.');
      }
      await redis.set(rateLimitKey, '1', 'EX', 60);
    } catch (error) {
      if (error instanceof UnauthorizedAccessException) {
        throw error;
      }
      this.logWarn('Rate limit check failed for password reset');
    }

    const user = await this.usersRepository.findUserByEmail(email);
    if (!user) {
      // 사용자가 없어도 보안상 성공으로 응답
      this.logWarn(`Password reset requested for non-existent email: ${email}`);
      return {
        success: true,
        data: true,
      };
    }

    if (!user.localAccount) {
      this.logWarn(`Password reset requested for social account: ${email}`);
      return {
        success: true,
        data: true,
      };
    }

    // Generate reset token
    const resetToken = this.generateSecureToken();
    const resetKey = `password-reset:${resetToken}`;
    
    try {
      const redis = this.redisConnection.getConnection();
      await redis.set(resetKey, user.id, 'EX', 15 * 60); // 15 minutes
    } catch (redisError) {
      this.logWarn('Redis error during password reset:', redisError);
    }

    // Send email with reset link
    const resetLink = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;
    await this.emailService.sendEmail(
      email,
      '비밀번호 재설정',
      `비밀번호 재설정 링크: ${resetLink}\n이 링크는 15분간 유효합니다.`,
      'text',
    );

    this.logDebug(`Password reset email sent to: ${email}`);
    return {
      success: true,
      data: true,
    };
  }

  async resetPassword(token: string, newPassword: string): Promise<ResetPasswordResDto> {
    this.logDebug('Resetting password with token');
    
    try {
      const redis = this.redisConnection.getConnection();
      const resetKey = `password-reset:${token}`;
      const userId = await redis.get(resetKey);
      
      if (!userId) {
        throw new UnauthorizedAccessException('유효하지 않거나 만료된 토큰입니다.');
      }

      const user = await this.usersRepository.findUserById(userId);
      if (!user || !user.localAccount) {
        throw new ResourceNotFoundException('User', userId);
      }

      const hashedPassword = await this.hashPassword(newPassword);
      await this.usersRepository.updateUserPassword(userId, hashedPassword);
      
      // Delete used token
      await redis.del(resetKey);
      
      this.logDebug(`Password reset successfully for user: ${userId}`);
      return {
        success: true,
        data: true,
      };
    } catch (redisError) {
      this.logError('Redis error during password reset:', redisError);
      throw new UnauthorizedAccessException('비밀번호 재설정 중 오류가 발생했습니다.');
    }
  }

  private generateSecureToken(): string {
    return randomBytes(32).toString('hex');
  }

  async softDeleteUser(id: string): Promise<DeleteUserResDto> {
    this.logDebug(`Soft deleting user: ${id}`);
    const user = await this.usersRepository.findUserById(id);
    if (!user) {
      this.logWarn(`User not found for deletion: ${id}`);
      throw new ResourceNotFoundException('User', id);
    }
    const deleteReason = '회원 탈퇴';
    await this.transactionManager.runInTransaction((queryRunner) =>
      this.usersRepository.softDeleteUser(user.id, deleteReason, queryRunner),
    );
    this.logDebug(`User soft deleted successfully: ${id}`);
    return {
      success: true,
      data: true,
    };
  }

  async restoreUser(
    restoreUser: RestoreUserReqDto,
  ): Promise<RestoreUserResDto> {
    // sendEmailVerificationCode가 저장한 코드 키/User.email 둘 다 소문자로
    // 정규화되어 있으므로, 여기서도 동일하게 맞춰야 대소문자가 다른 입력이 매칭된다.
    const email = restoreUser.email.trim().toLowerCase();
    this.logDebug(`Restoring user: ${email}`);

    // 이메일 인증 코드 검증 추가
    if (!restoreUser.verificationCode) {
      this.logWarn(`Missing verification code for restoration: ${email}`);
      throw new UnauthorizedAccessException('이메일 인증 코드가 필요합니다.');
    }

    const storedCode = await this.usersRepository.getEmailVerificationCode(email);
    if (storedCode !== restoreUser.verificationCode) {
      this.logWarn(`Invalid verification code for restoration: ${email}`);
      throw new UnauthorizedAccessException('인증 코드가 일치하지 않습니다.');
    }

    const user = await this.usersRepository.findUserByEmailWithDeleted(
      email,
    );

    if (!user) {
      this.logWarn(`User not found for restoration: ${email}`);
      throw new ResourceNotFoundException('User', email);
    }

    if (!user.localAccount) {
      this.logWarn(`Restore attempted on non-local account: ${email}`);
      throw new UnauthorizedAccessException('로컬 계정이 아닙니다.');
    }

    const isPasswordCorrect = await bcrypt.compare(
      crypto.createHash('sha256').update(restoreUser.password).digest('hex'),
      user.localAccount.password,
    );

    if (!isPasswordCorrect) {
      this.logWarn(`Password mismatch for user restoration: ${email}`);
      throw new UnauthorizedAccessException('비밀번호가 일치하지 않습니다.');
    }

    await this.transactionManager.runInTransaction(async (entityManager) => {
      await entityManager.manager.update(User, user.id, {
        deleteReason: null,
      });
      await entityManager.manager.restore(User, user.id);
    });

    // 인증 코드 삭제
    await this.usersRepository.deleteEmailVerificationCode(email);

    this.logDebug(`User restored successfully: ${email}`);
    return {
      success: true,
      data: true,
    };
  }
}

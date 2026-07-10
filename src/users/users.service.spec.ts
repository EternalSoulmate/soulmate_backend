import { fakerKO as faker } from '@faker-js/faker';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { Provider } from '../common/databases/postgre/entity/socialAuth.entity';
import { TransactionManager } from '../common/databases/postgre/transaction.manager';
import { S3Connection } from '../common/databases/s3/s3Connect';
import { EmailService } from '../common/email/email.service';
import { RedisConnection } from '../common/databases/redis/redisConnect';
import { CreateLocalUserReqDto, CreateSocialUserReqDto } from './dto/createUser';
import { NotGetProviderException } from './users.exception';
import {
  ResourceConflictException,
  ResourceNotFoundException,
  UnauthorizedAccessException,
} from '../common/exceptions/base.exception';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let usersService: UsersService;

  const mockUsersRepository = {
    findUserByEmail: jest.fn(),
    findUserById: jest.fn(),
    findUserByEmailWithDeleted: jest.fn(),
    createUser: jest.fn(),
    createLocalAuth: jest.fn(),
    createSocialAuth: jest.fn(),
    updateUser: jest.fn(),
    updateUserPassword: jest.fn(),
    softDeleteUser: jest.fn(),
    getEmailVerificationCode: jest.fn(),
    updateUserIsVerified: jest.fn(),
    deleteEmailVerificationCode: jest.fn(),
    setEmailVerificationCode: jest.fn(),
  };

  const mockEmailService = {
    sendEmail: jest.fn(),
  };

  const mockTransactionManager = {
    runInTransaction: jest.fn(),
  };

  const mockS3Connection = {};

  const mockRedis = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
  };

  const mockRedisConnection = {
    getConnection: jest.fn().mockReturnValue(mockRedis),
  };

  const localUserDto: CreateLocalUserReqDto = {
    email: faker.internet.email(),
    name: faker.person.fullName(),
    password: 'P@ssword123',
  };

  const socialUserDto: CreateSocialUserReqDto = {
    email: faker.internet.email(),
    name: faker.person.fullName(),
    provider: Provider.GOOGLE,
    socialId: faker.string.uuid(),
  };

  beforeEach(async () => {
    faker.seed(20260704);

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: UsersRepository, useValue: mockUsersRepository },
        { provide: EmailService, useValue: mockEmailService },
        { provide: TransactionManager, useValue: mockTransactionManager },
        { provide: S3Connection, useValue: mockS3Connection },
        { provide: RedisConnection, useValue: mockRedisConnection },
      ],
    }).compile();

    usersService = moduleRef.get(UsersService);

    jest.clearAllMocks();

    const mockQueryRunner = {
      manager: {
        update: jest.fn(),
        restore: jest.fn(),
      },
    };
    mockTransactionManager.runInTransaction.mockImplementation(
      async (operation) => operation(mockQueryRunner as never),
    );

    jest
      .spyOn(usersService as any, 'hashPassword')
      .mockResolvedValue('hashed-password');
    jest
      .spyOn(usersService as any, 'sendEmailVerificationCode')
      .mockResolvedValue({ success: true, data: true });
  });

  describe('createUser', () => {
    it('creates a local user and stores local auth', async () => {
      mockUsersRepository.findUserByEmail.mockResolvedValue(null);
      mockUsersRepository.createUser.mockResolvedValue({
        id: faker.string.uuid(),
        email: localUserDto.email,
        name: localUserDto.name,
        profileImage: 'https://defaultImage.png',
      });

      const result = await usersService.createUser(localUserDto, undefined, {
        password: localUserDto.password,
      });

      expect(result.success).toBe(true);
      expect(result.data).toMatchObject({
        email: localUserDto.email,
        name: localUserDto.name,
        profileImage: 'https://defaultImage.png',
      });
      expect(mockUsersRepository.createLocalAuth).toHaveBeenCalledTimes(1);
      expect(mockUsersRepository.createSocialAuth).not.toHaveBeenCalled();
    });

    it('creates a social user and stores social auth', async () => {
      mockUsersRepository.findUserByEmail.mockResolvedValue(null);
      mockUsersRepository.createUser.mockResolvedValue({
        id: faker.string.uuid(),
        email: socialUserDto.email,
        name: socialUserDto.name,
        profileImage: 'https://defaultImage.png',
      });

      const result = await usersService.createUser(
        socialUserDto,
        undefined,
        undefined,
        {
          provider: socialUserDto.provider,
          socialId: socialUserDto.socialId,
        },
      );

      expect(result.success).toBe(true);
      expect(result.data.email).toBe(socialUserDto.email);
      expect(mockUsersRepository.createSocialAuth).toHaveBeenCalledWith(
        expect.any(String),
        socialUserDto.provider,
        socialUserDto.socialId,
        expect.anything(),
      );
      expect(mockUsersRepository.createLocalAuth).not.toHaveBeenCalled();
    });

    it('throws ResourceConflictException when email already exists', async () => {
      mockUsersRepository.findUserByEmail.mockResolvedValue({
        id: faker.string.uuid(),
      });

      await expect(
        usersService.createUser(localUserDto, undefined, {
          password: localUserDto.password,
        }),
      ).rejects.toThrow(ResourceConflictException);
    });

    it('throws NotGetProviderException when auth provider payload is missing', async () => {
      mockUsersRepository.findUserByEmail.mockResolvedValue(null);

      await expect(usersService.createUser(localUserDto)).rejects.toThrow(
        NotGetProviderException,
      );
    });
  });

  describe('updateUser', () => {
    it('updates profile fields without touching password when no password change requested', async () => {
      mockUsersRepository.findUserById.mockResolvedValue({
        id: 'user-1',
        localAccount: undefined,
      });
      mockUsersRepository.updateUser.mockResolvedValue({
        email: 'new@example.com',
        name: 'New Name',
        profileImage: 'https://defaultImage.png',
      });

      const result = await usersService.updateUser('user-1', {
        name: 'New Name',
      } as never);

      expect(result.success).toBe(true);
      expect(mockUsersRepository.updateUserPassword).not.toHaveBeenCalled();
      expect(mockUsersRepository.updateUser).toHaveBeenCalledWith(
        'user-1',
        { name: 'New Name' },
        expect.anything(),
      );
    });

    it('rejects password change with wrong current password', async () => {
      const storedHash = await bcrypt.hash('some-other-hash', 4);
      mockUsersRepository.findUserById.mockResolvedValue({
        id: 'user-1',
        localAccount: { password: storedHash },
      });

      await expect(
        usersService.updateUser('user-1', {
          currentPassword: 'wrong-password',
          newPassword: 'NewP@ssword123',
        } as never),
      ).rejects.toThrow(UnauthorizedAccessException);
      expect(mockUsersRepository.updateUserPassword).not.toHaveBeenCalled();
    });

    it('rejects password change for a social-only account (no localAccount)', async () => {
      mockUsersRepository.findUserById.mockResolvedValue({
        id: 'user-1',
        localAccount: undefined,
      });

      await expect(
        usersService.updateUser('user-1', {
          currentPassword: 'anything',
          newPassword: 'NewP@ssword123',
        } as never),
      ).rejects.toThrow(UnauthorizedAccessException);
    });

    it('changes password when current password matches', async () => {
      const firstHash = createHash('sha256').update('CurrentP@ss1').digest('hex');
      const storedHash = await bcrypt.hash(firstHash, 4);
      mockUsersRepository.findUserById.mockResolvedValue({
        id: 'user-1',
        localAccount: { password: storedHash },
      });
      mockUsersRepository.updateUser.mockResolvedValue({
        email: 'a@example.com',
        name: 'A',
        profileImage: null,
      });

      const result = await usersService.updateUser('user-1', {
        currentPassword: 'CurrentP@ss1',
        newPassword: 'NewP@ssword123',
      } as never);

      expect(result.success).toBe(true);
      expect(mockUsersRepository.updateUserPassword).toHaveBeenCalledWith(
        'user-1',
        'hashed-password',
        expect.anything(),
      );
    });

    it('throws ResourceNotFoundException when the user does not exist', async () => {
      mockUsersRepository.findUserById.mockResolvedValue(null);

      await expect(
        usersService.updateUser('missing-user', {} as never),
      ).rejects.toThrow(ResourceNotFoundException);
    });
  });

  describe('changePassword', () => {
    it('rejects when the current password is wrong', async () => {
      const storedHash = await bcrypt.hash('some-other-hash', 4);
      mockUsersRepository.findUserById.mockResolvedValue({
        id: 'user-1',
        localAccount: { password: storedHash },
      });

      await expect(
        usersService.changePassword('user-1', 'wrong-password', 'NewP@ssword123'),
      ).rejects.toThrow(UnauthorizedAccessException);
    });

    it('succeeds when the current password matches', async () => {
      const firstHash = createHash('sha256').update('CurrentP@ss1').digest('hex');
      const storedHash = await bcrypt.hash(firstHash, 4);
      mockUsersRepository.findUserById.mockResolvedValue({
        id: 'user-1',
        localAccount: { password: storedHash },
      });

      const result = await usersService.changePassword(
        'user-1',
        'CurrentP@ss1',
        'NewP@ssword123',
      );

      expect(result.success).toBe(true);
      expect(mockUsersRepository.updateUserPassword).toHaveBeenCalledWith(
        'user-1',
        'hashed-password',
      );
    });
  });

  describe('softDeleteUser', () => {
    it('soft deletes an existing user inside a transaction', async () => {
      mockUsersRepository.findUserById.mockResolvedValue({ id: 'user-1' });

      const result = await usersService.softDeleteUser('user-1');

      expect(result.success).toBe(true);
      expect(mockUsersRepository.softDeleteUser).toHaveBeenCalledWith(
        'user-1',
        '회원 탈퇴',
        expect.anything(),
      );
    });

    it('throws ResourceNotFoundException for a missing user', async () => {
      mockUsersRepository.findUserById.mockResolvedValue(null);

      await expect(usersService.softDeleteUser('missing-user')).rejects.toThrow(
        ResourceNotFoundException,
      );
    });
  });

  describe('restoreUser', () => {
    const restoreDto = {
      email: 'restored@example.com',
      password: 'MyP@ssword1',
      verificationCode: 'ABCD1234',
    };

    it('rejects when the verification code does not match', async () => {
      mockUsersRepository.getEmailVerificationCode.mockResolvedValue('WRONGCODE');

      await expect(usersService.restoreUser(restoreDto as never)).rejects.toThrow(
        UnauthorizedAccessException,
      );
    });

    it('rejects restoring a social-only account', async () => {
      mockUsersRepository.getEmailVerificationCode.mockResolvedValue(
        restoreDto.verificationCode,
      );
      mockUsersRepository.findUserByEmailWithDeleted.mockResolvedValue({
        id: 'user-1',
        localAccount: undefined,
      });

      await expect(usersService.restoreUser(restoreDto as never)).rejects.toThrow(
        UnauthorizedAccessException,
      );
    });

    it('restores the user when the code and password are correct', async () => {
      const storedHash = await bcrypt.hash(
        createHash('sha256').update(restoreDto.password).digest('hex'),
        4,
      );
      mockUsersRepository.getEmailVerificationCode.mockResolvedValue(
        restoreDto.verificationCode,
      );
      mockUsersRepository.findUserByEmailWithDeleted.mockResolvedValue({
        id: 'user-1',
        localAccount: { password: storedHash },
      });

      const result = await usersService.restoreUser(restoreDto as never);

      expect(result.success).toBe(true);
      expect(mockUsersRepository.deleteEmailVerificationCode).toHaveBeenCalledWith(
        restoreDto.email,
      );
    });
  });

  describe('sendEmailVerificationCode / verifyEmailVerificationCode', () => {
    beforeEach(() => {
      // 이 describe에서는 실제 구현을 검증해야 하므로 클래스 메서드 spy를 원복한다.
      (usersService as any).sendEmailVerificationCode.mockRestore?.();
    });

    it('actually sets a rate-limit key after sending a verification code', async () => {
      mockRedis.get.mockResolvedValue(null);

      await usersService.sendEmailVerificationCode('test@example.com');

      expect(mockRedis.set).toHaveBeenCalledWith(
        'email-verify-rate:test@example.com',
        '1',
        'EX',
        60,
      );
      expect(mockUsersRepository.setEmailVerificationCode).toHaveBeenCalled();
      expect(mockEmailService.sendEmail).toHaveBeenCalled();
    });

    it('rejects sending a new code while rate limited', async () => {
      mockRedis.get.mockResolvedValue('1');

      await expect(
        usersService.sendEmailVerificationCode('test@example.com'),
      ).rejects.toThrow(UnauthorizedAccessException);
      expect(mockUsersRepository.setEmailVerificationCode).not.toHaveBeenCalled();
    });

    it('verifies a matching code and marks the user verified', async () => {
      mockUsersRepository.getEmailVerificationCode.mockResolvedValue('ABCD1234');

      const result = await usersService.verifyEmailVerificationCode(
        'test@example.com',
        'ABCD1234',
      );

      expect(result.data).toBe(true);
      expect(mockUsersRepository.updateUserIsVerified).toHaveBeenCalledWith(
        'test@example.com',
        true,
      );
    });

    it('rejects a non-matching verification code', async () => {
      mockUsersRepository.getEmailVerificationCode.mockResolvedValue('ABCD1234');

      await expect(
        usersService.verifyEmailVerificationCode('test@example.com', 'WRONGONE'),
      ).rejects.toThrow(UnauthorizedAccessException);
    });
  });
});

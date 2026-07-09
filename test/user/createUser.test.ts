import { fakerKO as faker } from '@faker-js/faker';
import { Test, TestingModule } from '@nestjs/testing';
import { Provider } from '../../src/common/databases/postgre/entity/socialAuth.entity';
import { TransactionManager } from '../../src/common/databases/postgre/transaction.manager';
import { S3Connection } from '../../src/common/databases/s3/s3Connect';
import { EmailService } from '../../src/common/email/email.service';
import {
  CreateLocalUserReqDto,
  CreateSocialUserReqDto,
} from '../../src/users/dto/createUser';
import {
  NotGetProviderException,
  UserAlreadyExistsException,
} from '../../src/users/users.exception';
import { UsersRepository } from '../../src/users/users.repository';
import { UsersService } from '../../src/users/users.service';

describe('UsersService createUser', () => {
  let usersService: UsersService;

  const mockUsersRepository = {
    findUserByEmail: jest.fn(),
    createUser: jest.fn(),
    createLocalAuth: jest.fn(),
    createSocialAuth: jest.fn(),
  };

  const mockEmailService = {
    sendEmail: jest.fn(),
  };

  const mockTransactionManager = {
    runInTransaction: jest.fn(),
  };

  const mockS3Connection = {};

  const localUserDto: CreateLocalUserReqDto = {
    email: faker.internet.email(),
    name: faker.person.fullName(),
    password: 'P@ssword123',
    isVerified: false,
  };

  const socialUserDto: CreateSocialUserReqDto = {
    email: faker.internet.email(),
    name: faker.person.fullName(),
    provider: Provider.GOOGLE,
    socialId: faker.string.uuid(),
    isVerified: false,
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
      ],
    }).compile();

    usersService = moduleRef.get(UsersService);

    jest.clearAllMocks();

    mockTransactionManager.runInTransaction.mockImplementation(
      async (operation) => operation({} as never),
    );

    jest
      .spyOn(usersService as any, 'hashPassword')
      .mockResolvedValue('hashed-password');
    jest
      .spyOn(usersService as any, 'sendEmailVerificationCode')
      .mockResolvedValue({ success: true, data: true });
  });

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
    );
    expect(mockUsersRepository.createLocalAuth).not.toHaveBeenCalled();
  });

  it('throws UserAlreadyExistsException when email already exists', async () => {
    mockUsersRepository.findUserByEmail.mockResolvedValue({
      id: faker.string.uuid(),
    });

    await expect(
      usersService.createUser(localUserDto, undefined, {
        password: localUserDto.password,
      }),
    ).rejects.toThrow(UserAlreadyExistsException);
  });

  it('throws NotGetProviderException when auth provider payload is missing', async () => {
    mockUsersRepository.findUserByEmail.mockResolvedValue(null);

    await expect(usersService.createUser(localUserDto)).rejects.toThrow(
      NotGetProviderException,
    );
  });
});

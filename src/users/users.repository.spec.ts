import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UsersRepository } from './users.repository';
import { User } from '../common/databases/postgre/entity/user.entity';
import { LocalAuth } from '../common/databases/postgre/entity/localAuth.entity';
import { SocialAuth } from '../common/databases/postgre/entity/socialAuth.entity';
import { RedisConnection } from '../common/databases/redis/redisConnect';
import { S3Connection } from '../common/databases/s3/s3Connect';
import { ResourceConflictException } from '../common/exceptions/base.exception';

describe('UsersRepository', () => {
  let repository: UsersRepository;

  const mockQueryBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn(),
  };

  const mockManager = {
    findOne: jest.fn(),
    merge: jest.fn(),
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    update: jest.fn(),
    softDelete: jest.fn(),
  };

  const mockUserRepository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    restore: jest.fn(),
    manager: mockManager,
  };

  const mockLocalAuthRepository = { create: jest.fn(), save: jest.fn(), manager: mockManager };
  const mockSocialAuthRepository = { create: jest.fn(), save: jest.fn() };
  const mockRedisConnection = { getConnection: jest.fn() };
  const mockS3Connection = {};

  beforeEach(async () => {
    jest.clearAllMocks();
    mockManager.createQueryBuilder.mockReturnValue(mockQueryBuilder);
    mockQueryBuilder.update.mockReturnThis();
    mockQueryBuilder.set.mockReturnThis();
    mockQueryBuilder.where.mockReturnThis();
    mockQueryBuilder.andWhere.mockReturnThis();

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        UsersRepository,
        { provide: getRepositoryToken(User), useValue: mockUserRepository },
        { provide: getRepositoryToken(LocalAuth), useValue: mockLocalAuthRepository },
        { provide: getRepositoryToken(SocialAuth), useValue: mockSocialAuthRepository },
        { provide: RedisConnection, useValue: mockRedisConnection },
        { provide: S3Connection, useValue: mockS3Connection },
      ],
    }).compile();

    repository = moduleRef.get(UsersRepository);
  });

  describe('findUserById / findUserByEmail (relation-loading regression)', () => {
    it('findUserById loads localAccount and socialAccount relations', async () => {
      mockUserRepository.findOne.mockResolvedValue({ id: 'user-1' });

      await repository.findUserById('user-1');

      expect(mockUserRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        relations: { localAccount: true, socialAccount: true },
      });
    });

    it('findUserByEmail loads localAccount and socialAccount relations', async () => {
      mockUserRepository.findOne.mockResolvedValue({ id: 'user-1' });

      await repository.findUserByEmail('user@example.com');

      expect(mockUserRepository.findOne).toHaveBeenCalledWith({
        where: { email: 'user@example.com' },
        relations: { localAccount: true, socialAccount: true },
      });
    });

    // 회귀 테스트: User.email은 저장 시 항상 소문자로 정규화되므로, 조회
    // 입력값도 동일하게 소문자화해야 대소문자가 다른 입력이 매칭된다.
    it('findUserByEmail normalizes the input to lowercase before querying', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);

      await repository.findUserByEmail('  Test@Example.COM  ');

      expect(mockUserRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'test@example.com' } }),
      );
    });

    it('findUserByEmailWithDeleted includes soft-deleted rows and relations', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);

      await repository.findUserByEmailWithDeleted('user@example.com');

      expect(mockUserRepository.findOne).toHaveBeenCalledWith({
        where: { email: 'user@example.com' },
        withDeleted: true,
        relations: { localAccount: true, socialAccount: true },
      });
    });
  });

  describe('updateUser (optimistic locking regression)', () => {
    it('throws when the user does not exist', async () => {
      mockManager.findOne.mockResolvedValueOnce(null);

      await expect(repository.updateUser('missing', { name: 'x' })).rejects.toThrow('User not found');
    });

    it('applies the update when the version matches (no concurrent write)', async () => {
      const existingUser = { id: 'user-1', version: 3, name: 'old', profileImage: null };
      const mergedUser = { ...existingUser, name: 'new' };
      mockManager.findOne
        .mockResolvedValueOnce(existingUser) // 조회
        .mockResolvedValueOnce(mergedUser); // 업데이트 후 재조회
      mockManager.merge.mockReturnValue(mergedUser);
      mockQueryBuilder.execute.mockResolvedValue({ affected: 1 });

      const result = await repository.updateUser('user-1', { name: 'new' });

      expect(result).toEqual(mergedUser);
      expect(mockQueryBuilder.where).toHaveBeenCalledWith('id = :id', { id: 'user-1' });
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith('version = :version', { version: 3 });
    });

    it('throws ResourceConflictException when a concurrent write already changed the version', async () => {
      const existingUser = { id: 'user-1', version: 3, name: 'old', profileImage: null };
      mockManager.findOne.mockResolvedValueOnce(existingUser);
      mockManager.merge.mockReturnValue({ ...existingUser, name: 'new' });
      mockQueryBuilder.execute.mockResolvedValue({ affected: 0 });

      await expect(repository.updateUser('user-1', { name: 'new' })).rejects.toThrow(ResourceConflictException);
    });
  });

  describe('softDeleteUser', () => {
    it('sets the delete reason before soft-deleting when a reason is given', async () => {
      await repository.softDeleteUser('user-1', '사용자 요청');

      expect(mockManager.update).toHaveBeenCalledWith(User, { id: 'user-1' }, { deleteReason: '사용자 요청' });
      expect(mockManager.softDelete).toHaveBeenCalledWith(User, { id: 'user-1' });
    });

    it('skips the reason update when no reason is given', async () => {
      await repository.softDeleteUser('user-1');

      expect(mockManager.update).not.toHaveBeenCalled();
      expect(mockManager.softDelete).toHaveBeenCalledWith(User, { id: 'user-1' });
    });
  });

  describe('restoreUser', () => {
    it('delegates to repository.restore()', async () => {
      await repository.restoreUser('user-1');

      expect(mockUserRepository.restore).toHaveBeenCalledWith({ id: 'user-1' });
    });
  });

  describe('updateUser (not found after update)', () => {
    it('throws when the user cannot be re-fetched after a successful update', async () => {
      const existingUser = { id: 'user-1', version: 3, name: 'old', profileImage: null };
      mockManager.findOne
        .mockResolvedValueOnce(existingUser)
        .mockResolvedValueOnce(null);
      mockManager.merge.mockReturnValue({ ...existingUser, name: 'new' });
      mockQueryBuilder.execute.mockResolvedValue({ affected: 1 });

      await expect(repository.updateUser('user-1', { name: 'new' })).rejects.toThrow(
        'User not found after update',
      );
    });
  });

  describe('createUser', () => {
    it('saves via the plain repository when no queryRunner is given', async () => {
      const entity = { email: 'a@a.com' };
      mockUserRepository.create.mockReturnValue(entity);
      mockUserRepository.save.mockResolvedValue({ id: 'user-1', ...entity });

      const result = await repository.createUser({ email: 'a@a.com', name: 'A', isVerified: false } as never);

      expect(mockUserRepository.save).toHaveBeenCalledWith(entity);
      expect(result).toEqual({ id: 'user-1', ...entity });
    });

    it('saves via the queryRunner manager when one is given', async () => {
      const entity = { email: 'a@a.com' };
      mockUserRepository.create.mockReturnValue(entity);
      const mockQueryRunner = { manager: { save: jest.fn().mockResolvedValue({ id: 'user-1', ...entity }) } };

      const result = await repository.createUser(
        { email: 'a@a.com', name: 'A', isVerified: false } as never,
        mockQueryRunner as never,
      );

      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(entity);
      expect(mockUserRepository.save).not.toHaveBeenCalled();
      expect(result).toEqual({ id: 'user-1', ...entity });
    });
  });

  describe('createLocalAuth', () => {
    it('saves via the plain repository when no queryRunner is given', async () => {
      const entity = { user: { id: 'user-1' }, password: 'hash' };
      mockLocalAuthRepository.create.mockReturnValue(entity);

      await repository.createLocalAuth('user-1', 'hash');

      expect(mockLocalAuthRepository.save).toHaveBeenCalledWith(entity);
    });

    it('saves via the queryRunner manager when one is given', async () => {
      const entity = { user: { id: 'user-1' }, password: 'hash' };
      mockLocalAuthRepository.create.mockReturnValue(entity);
      const mockQueryRunner = { manager: { save: jest.fn() } };

      await repository.createLocalAuth('user-1', 'hash', mockQueryRunner as never);

      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(entity);
      expect(mockLocalAuthRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('createSocialAuth', () => {
    it('saves via the plain repository when no queryRunner is given', async () => {
      const entity = { user: { id: 'user-1' }, provider: 'google', socialId: 'sid' };
      mockSocialAuthRepository.create.mockReturnValue(entity);

      await repository.createSocialAuth('user-1', 'google' as never, 'sid');

      expect(mockSocialAuthRepository.save).toHaveBeenCalledWith(entity);
    });

    it('saves via the queryRunner manager when one is given', async () => {
      const entity = { user: { id: 'user-1' }, provider: 'google', socialId: 'sid' };
      mockSocialAuthRepository.create.mockReturnValue(entity);
      const mockQueryRunner = { manager: { save: jest.fn() } };

      await repository.createSocialAuth('user-1', 'google' as never, 'sid', mockQueryRunner as never);

      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(entity);
      expect(mockSocialAuthRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('updateUserIsVerified', () => {
    it('updates the isVerified flag by email', async () => {
      await repository.updateUserIsVerified('a@a.com', true);

      expect(mockUserRepository.update).toHaveBeenCalledWith({ email: 'a@a.com' }, { isVerified: true });
    });
  });

  describe('updateUserPassword', () => {
    it('updates via the plain repository manager when no queryRunner is given', async () => {
      await repository.updateUserPassword('user-1', 'new-hash');

      expect(mockManager.update).toHaveBeenCalledWith(
        LocalAuth,
        { userId: 'user-1' },
        { password: 'new-hash' },
      );
    });

    it('updates via the queryRunner manager when one is given', async () => {
      const mockQueryRunner = { manager: { update: jest.fn() } };

      await repository.updateUserPassword('user-1', 'new-hash', mockQueryRunner as never);

      expect(mockQueryRunner.manager.update).toHaveBeenCalledWith(
        LocalAuth,
        { userId: 'user-1' },
        { password: 'new-hash' },
      );
      expect(mockManager.update).not.toHaveBeenCalled();
    });
  });

  describe('email verification code storage (Redis passthrough)', () => {
    it('setEmailVerificationCode stores the code with a 300s TTL', async () => {
      const mockRedis = { set: jest.fn(), get: jest.fn(), del: jest.fn() };
      mockRedisConnection.getConnection.mockReturnValue(mockRedis);

      await repository.setEmailVerificationCode('key-1', 'CODE1234');

      expect(mockRedis.set).toHaveBeenCalledWith('key-1', 'CODE1234', 'EX', 300);
    });

    it('getEmailVerificationCode reads the stored code', async () => {
      const mockRedis = { get: jest.fn().mockResolvedValue('CODE1234') };
      mockRedisConnection.getConnection.mockReturnValue(mockRedis);

      await expect(repository.getEmailVerificationCode('key-1')).resolves.toBe('CODE1234');
    });

    it('deleteEmailVerificationCode removes the stored code', async () => {
      const mockRedis = { del: jest.fn() };
      mockRedisConnection.getConnection.mockReturnValue(mockRedis);

      await repository.deleteEmailVerificationCode('key-1');

      expect(mockRedis.del).toHaveBeenCalledWith('key-1');
    });
  });
});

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
});

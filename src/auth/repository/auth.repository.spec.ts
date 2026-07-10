import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuthRepository } from './auth.repository';
import { User } from '../../common/databases/postgre/entity/user.entity';

describe('AuthRepository', () => {
  let repository: AuthRepository;

  const mockTypeOrmRepository = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        AuthRepository,
        { provide: getRepositoryToken(User), useValue: mockTypeOrmRepository },
      ],
    }).compile();

    repository = moduleRef.get(AuthRepository);
  });

  it('findUserbyEmail queries by email and loads the localAccount relation', async () => {
    const user = { id: 'user-1', email: 'user@example.com' };
    mockTypeOrmRepository.findOne.mockResolvedValue(user);

    const result = await repository.findUserbyEmail('user@example.com');

    expect(result).toEqual(user);
    expect(mockTypeOrmRepository.findOne).toHaveBeenCalledWith({
      where: { email: 'user@example.com' },
      relations: { localAccount: true },
    });
  });

  it('findUserbyEmail returns null when no user matches', async () => {
    mockTypeOrmRepository.findOne.mockResolvedValue(null);

    const result = await repository.findUserbyEmail('missing@example.com');

    expect(result).toBeNull();
  });
});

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

  // 회귀 테스트: User.email은 저장 시 항상 소문자로 정규화되므로, 로그인 시
  // 대소문자가 다른 이메일을 입력해도 조회가 매칭되어야 한다.
  it('normalizes the input email to lowercase before querying (case-insensitive login)', async () => {
    mockTypeOrmRepository.findOne.mockResolvedValue(null);

    await repository.findUserbyEmail('  Test@Example.COM  ');

    expect(mockTypeOrmRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: 'test@example.com' } }),
    );
  });
});

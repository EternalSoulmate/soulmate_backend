import { Test, TestingModule } from '@nestjs/testing';
import { UserSeeding } from './user.seeding';
import { UsersService } from '../../users/users.service';
import { isValidPassword } from '../validators/password.policy';

describe('UserSeeding', () => {
  let seeding: UserSeeding;
  const mockUsersService = { createUser: jest.fn() };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(async () => {
    jest.clearAllMocks();
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [UserSeeding, { provide: UsersService, useValue: mockUsersService }],
    }).compile();

    seeding = moduleRef.get(UserSeeding);
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it('creates exactly `count` users', async () => {
    mockUsersService.createUser.mockResolvedValue({ id: 'user' });

    await seeding.userSeeding(3);

    expect(mockUsersService.createUser).toHaveBeenCalledTimes(3);
  });

  it('generates passwords that satisfy the shared password policy (규약 일치 회귀 테스트)', async () => {
    mockUsersService.createUser.mockResolvedValue({ id: 'user' });

    await seeding.userSeeding(5);

    for (const call of mockUsersService.createUser.mock.calls) {
      const [, , localAuth] = call;
      expect(isValidPassword(localAuth.password)).toBe(true);
    }
  });

  it('continues seeding remaining users after one createUser call fails', async () => {
    mockUsersService.createUser
      .mockRejectedValueOnce(new Error('duplicate email'))
      .mockResolvedValueOnce({ id: 'user-2' })
      .mockResolvedValueOnce({ id: 'user-3' });

    await seeding.userSeeding(3);

    expect(mockUsersService.createUser).toHaveBeenCalledTimes(3);
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('사용자 생성 실패'));
  });
});

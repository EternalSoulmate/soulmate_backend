import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthGuard } from '../auth/common/auth.guard';

describe('UsersController', () => {
  let controller: UsersController;

  const mockUsersService = {
    findUserById: jest.fn(),
    sendEmailVerificationCode: jest.fn(),
    createUser: jest.fn(),
    verifyEmailVerificationCode: jest.fn(),
    updateUser: jest.fn(),
    changePassword: jest.fn(),
    requestPasswordReset: jest.fn(),
    resetPassword: jest.fn(),
    restoreUser: jest.fn(),
    softDeleteUser: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [{ provide: UsersService, useValue: mockUsersService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = moduleRef.get(UsersController);
  });

  describe('findOne (only the authenticated user, never :id path param)', () => {
    it('returns only whitelisted profile fields', async () => {
      mockUsersService.findUserById.mockResolvedValue({
        id: 'user-1',
        email: 'a@a.com',
        name: 'A',
        profileImage: 'https://img.example.com/a.png',
        isVerified: true,
      });

      const result = await controller.findOne('user-1');

      expect(result).toEqual({
        id: 'user-1',
        email: 'a@a.com',
        name: 'A',
        profileImage: 'https://img.example.com/a.png',
        isVerified: true,
      });
      expect(mockUsersService.findUserById).toHaveBeenCalledWith('user-1');
    });

    // 회귀 테스트: findUserById가 로드하는 localAccount 관계에 비밀번호 bcrypt 해시가,
    // socialAccount 관계에 socialId가 들어있는데, 엔티티를 그대로 반환하면 그게
    // 응답 JSON에 그대로 노출되는 버그가 있었다. 응답에 절대 들어가면 안 된다.
    it('never leaks localAccount/socialAccount fields (password hash, socialId) even if present on the entity', async () => {
      mockUsersService.findUserById.mockResolvedValue({
        id: 'user-1',
        email: 'a@a.com',
        name: 'A',
        profileImage: null,
        isVerified: true,
        localAccount: { id: 1, password: '$2a$10$superSecretBcryptHash', userId: 'user-1' },
        socialAccount: { id: 1, socialId: 'kakao-12345', provider: 'kakao', userId: 'user-1' },
      });

      const result = await controller.findOne('user-1');

      expect(result).not.toHaveProperty('localAccount');
      expect(result).not.toHaveProperty('socialAccount');
      expect(JSON.stringify(result)).not.toContain('superSecretBcryptHash');
      expect(JSON.stringify(result)).not.toContain('kakao-12345');
    });

    it('throws NotFoundException when the user is missing', async () => {
      mockUsersService.findUserById.mockResolvedValue(null);

      await expect(controller.findOne('missing')).rejects.toThrow(NotFoundException);
    });
  });

  it('sendEmailVerificationCode forwards the validated email', async () => {
    mockUsersService.sendEmailVerificationCode.mockResolvedValue({ success: true });

    await controller.sendEmailVerificationCode({ email: 'user@example.com' });

    expect(mockUsersService.sendEmailVerificationCode).toHaveBeenCalledWith('user@example.com');
  });

  it('verifyEmailVerificationCode forwards the validated email + code', async () => {
    mockUsersService.verifyEmailVerificationCode.mockResolvedValue({ success: true });

    await controller.verifyEmailVerificationCode({ email: 'user@example.com', verificationCode: '123456' });

    expect(mockUsersService.verifyEmailVerificationCode).toHaveBeenCalledWith('user@example.com', '123456');
  });

  it('createLocalUser forwards the dto, uploaded file, and password', async () => {
    const dto = { email: 'a@a.com', name: 'name', password: 'Password1!' };
    mockUsersService.createUser.mockResolvedValue({ id: 'user-1' });

    await controller.createLocalUser(dto as never, undefined as never);

    expect(mockUsersService.createUser).toHaveBeenCalledWith(dto, undefined, { password: dto.password });
  });

  it('createSocialUser forwards the dto and social provider info', async () => {
    const dto = { email: 'a@a.com', name: 'name', provider: 'google', socialId: 'gid-1' };
    mockUsersService.createUser.mockResolvedValue({ id: 'user-1' });

    await controller.createSocialUser(dto as never, undefined as never);

    expect(mockUsersService.createUser).toHaveBeenCalledWith(dto, undefined, undefined, {
      provider: 'google',
      socialId: 'gid-1',
    });
  });

  describe('updateUser / softDeleteUser (must always scope to the authenticated userId)', () => {
    it('updateUser forwards the authenticated userId and body', async () => {
      const dto = { name: 'new name' };
      mockUsersService.updateUser.mockResolvedValue({ id: 'user-1' });

      await controller.updateUser('user-1', dto as never);

      expect(mockUsersService.updateUser).toHaveBeenCalledWith('user-1', dto);
    });

    it('softDeleteUser only ever deletes the authenticated user, never an arbitrary id', async () => {
      mockUsersService.softDeleteUser.mockResolvedValue({ success: true });

      await controller.softDeleteUser('user-1');

      expect(mockUsersService.softDeleteUser).toHaveBeenCalledWith('user-1');
    });
  });

  it('changePassword forwards userId + current/new password', async () => {
    mockUsersService.changePassword.mockResolvedValue({ success: true });

    await controller.changePassword('user-1', { currentPassword: 'old', newPassword: 'new' } as never);

    expect(mockUsersService.changePassword).toHaveBeenCalledWith('user-1', 'old', 'new');
  });

  it('requestPasswordReset forwards the email', async () => {
    mockUsersService.requestPasswordReset.mockResolvedValue({ success: true });

    await controller.requestPasswordReset({ email: 'a@a.com' } as never);

    expect(mockUsersService.requestPasswordReset).toHaveBeenCalledWith('a@a.com');
  });

  it('resetPassword forwards the token and new password', async () => {
    mockUsersService.resetPassword.mockResolvedValue({ success: true });

    await controller.resetPassword({ token: 'tok', newPassword: 'new' } as never);

    expect(mockUsersService.resetPassword).toHaveBeenCalledWith('tok', 'new');
  });

  it('restoreUser forwards the whole dto to the service', async () => {
    const dto = { email: 'a@a.com', password: 'pw', verificationCode: '123456' };
    mockUsersService.restoreUser.mockResolvedValue({ success: true });

    await controller.restoreUser(dto as never);

    expect(mockUsersService.restoreUser).toHaveBeenCalledWith(dto);
  });
});

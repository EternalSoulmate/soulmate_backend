import { Test, TestingModule } from '@nestjs/testing';
import { Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthGuard } from './common/auth.guard';

describe('AuthController', () => {
  let controller: AuthController;

  const mockAuthService = {
    login: jest.fn(),
    refresh: jest.fn(),
    logout: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: mockAuthService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = moduleRef.get(AuthController);
  });

  it('login forwards the credentials to the service', async () => {
    const dto = { provider: 'email', email: 'a@a.com', password: 'pw' };
    mockAuthService.login.mockResolvedValue({ accessToken: 'a', refreshToken: 'r' });

    await controller.login(dto as never);

    expect(mockAuthService.login).toHaveBeenCalledWith(dto);
  });

  it('handleSocialCallback echoes the provider/code as a login hint (no token issuance here)', () => {
    const json = jest.fn();
    const res = { json } as unknown as Response;

    controller.handleSocialCallback('kakao', 'auth-code-123', res);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'kakao',
        code: 'auth-code-123',
        loginExample: expect.objectContaining({ url: '/auth/login', method: 'POST' }),
      }),
    );
  });

  it('refresh forwards the refresh token to the service', async () => {
    mockAuthService.refresh.mockResolvedValue({ accessToken: 'a2', refreshToken: 'r2' });

    await controller.refresh({ refreshToken: 'old-refresh' } as never);

    expect(mockAuthService.refresh).toHaveBeenCalledWith('old-refresh');
  });

  describe('logout', () => {
    it('extracts the bearer token from the Authorization header and forwards it with the refresh token', async () => {
      mockAuthService.logout.mockResolvedValue(undefined);

      const result = await controller.logout('Bearer access-tok', { refreshToken: 'refresh-tok' } as never);

      expect(mockAuthService.logout).toHaveBeenCalledWith('access-tok', 'refresh-tok');
      expect(result).toEqual({ success: true });
    });

    it('passes undefined when the Authorization header is missing (guard would normally reject first)', async () => {
      mockAuthService.logout.mockResolvedValue(undefined);

      await controller.logout(undefined as never, { refreshToken: 'refresh-tok' } as never);

      expect(mockAuthService.logout).toHaveBeenCalledWith(undefined, 'refresh-tok');
    });
  });
});

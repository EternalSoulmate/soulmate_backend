import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { AuthJwtService, parseDurationToSeconds } from './auth.jwt.service';

describe('parseDurationToSeconds', () => {
  it.each([
    ['60s', 60],
    ['30m', 1800],
    ['1h', 3600],
    ['7d', 604800],
  ])('converts %s to %d seconds', (input, expected) => {
    expect(parseDurationToSeconds(input)).toBe(expected);
  });

  it('throws on an invalid duration format', () => {
    expect(() => parseDurationToSeconds('invalid')).toThrow('Invalid duration format');
  });
});

describe('AuthJwtService', () => {
  let service: AuthJwtService;
  const originalSecret = process.env.JWT_SECRET;

  const mockJwtService = {
    sign: jest.fn(),
    verify: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'a'.repeat(32);

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        AuthJwtService,
        { provide: JwtService, useValue: mockJwtService },
      ],
    }).compile();

    service = moduleRef.get(AuthJwtService);
  });

  afterAll(() => {
    process.env.JWT_SECRET = originalSecret;
  });

  it('throws when JWT_SECRET is missing', async () => {
    delete process.env.JWT_SECRET;

    await expect(service.getJwtToken('a@example.com', 'user-1', 'email')).rejects.toThrow(
      'JWT_SECRET environment variable is required',
    );
  });

  it('throws when JWT_SECRET is too short', async () => {
    process.env.JWT_SECRET = 'short';

    await expect(service.getJwtToken('a@example.com', 'user-1', 'email')).rejects.toThrow(
      'JWT_SECRET environment variable is required',
    );
  });

  // 회귀 테스트: access/refresh 토큰은 서로 다른 type 클레임을 가지고 서명되어야 한다 (토큰 타입 미구분 버그)
  it('signs an access token and a refresh token with distinct type claims', async () => {
    mockJwtService.sign
      .mockReturnValueOnce('signed-access-token')
      .mockReturnValueOnce('signed-refresh-token');

    const result = await service.getJwtToken('a@example.com', 'user-1', 'email');

    expect(result.accessToken).toBe('signed-access-token');
    expect(result.refreshToken).toBe('signed-refresh-token');
    expect(mockJwtService.sign).toHaveBeenNthCalledWith(
      1,
      { email: 'a@example.com', id: 'user-1', type: 'access' },
      expect.objectContaining({ secret: expect.any(String) }),
    );
    expect(mockJwtService.sign).toHaveBeenNthCalledWith(
      2,
      { email: 'a@example.com', id: 'user-1', type: 'refresh' },
      expect.objectContaining({ secret: expect.any(String) }),
    );
  });

  it('verifyToken returns the type claim from the payload', async () => {
    mockJwtService.verify.mockResolvedValue({
      email: 'a@example.com',
      id: 'user-1',
      type: 'refresh',
      exp: 123,
      iat: 456,
    });

    const result = await service.verifyToken('some-token');

    expect(result.type).toBe('refresh');
  });

  it('validateToken returns false for an invalid token instead of throwing', async () => {
    mockJwtService.verify.mockImplementation(() => {
      throw new Error('invalid signature');
    });

    await expect(service.validateToken('bad-token')).resolves.toBe(false);
  });

  it('getAccessTokenTtlSeconds / getRefreshTokenTtlSeconds use the configured durations', () => {
    process.env.JWT_ACCESS_EXPIRES_IN = '30m';
    process.env.JWT_REFRESH_EXPIRES_IN = '7d';

    expect(service.getAccessTokenTtlSeconds()).toBe(1800);
    expect(service.getRefreshTokenTtlSeconds()).toBe(604800);

    delete process.env.JWT_ACCESS_EXPIRES_IN;
    delete process.env.JWT_REFRESH_EXPIRES_IN;
  });
});

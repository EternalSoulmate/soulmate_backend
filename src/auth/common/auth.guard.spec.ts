import { ExecutionContext, HttpException } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import { ExpiredTokenException, InvalidTokenException } from './auth.exception';

function buildContext(headers: Record<string, string>): ExecutionContext {
  const request: any = { headers, ip: '127.0.0.1' };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('AuthGuard', () => {
  let guard: AuthGuard;

  const mockJwtService = {
    verifyToken: jest.fn(),
  };

  const mockRedis = {
    get: jest.fn(),
    incr: jest.fn(),
    expire: jest.fn(),
    ttl: jest.fn(),
  };

  const mockRedisConnection = {
    getConnection: jest.fn().mockReturnValue(mockRedis),
  };

  const mockConfigService = {
    get: jest.fn((_key: string, defaultValue: unknown) => defaultValue),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockRedis.get.mockResolvedValue(null);
    mockRedis.incr.mockResolvedValue(1);
    guard = new AuthGuard(mockJwtService as never, mockConfigService as never, mockRedisConnection as never);
  });

  it('rejects requests with no Authorization header', async () => {
    const context = buildContext({});

    await expect(guard.canActivate(context)).rejects.toThrow(InvalidTokenException);
  });

  it('allows a valid access token through and attaches the payload to the request', async () => {
    mockJwtService.verifyToken.mockResolvedValue({
      id: 'user-1',
      email: 'a@example.com',
      type: 'access',
    });
    const request: any = { headers: { authorization: 'Bearer valid-token' }, ip: '127.0.0.1' };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;

    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(request.user.id).toBe('user-1');
  });

  // 회귀 테스트: refresh 토큰으로 일반 API를 호출하면 거부되어야 한다 (토큰 타입 미구분 버그)
  it('rejects a refresh-type token used as an access token', async () => {
    mockJwtService.verifyToken.mockResolvedValue({
      id: 'user-1',
      email: 'a@example.com',
      type: 'refresh',
    });
    const context = buildContext({ authorization: 'Bearer refresh-token' });

    await expect(guard.canActivate(context)).rejects.toThrow(InvalidTokenException);
  });

  it('rejects a blacklisted token', async () => {
    mockRedis.get.mockResolvedValue('1');
    const context = buildContext({ authorization: 'Bearer blacklisted-token' });

    await expect(guard.canActivate(context)).rejects.toThrow(InvalidTokenException);
    expect(mockJwtService.verifyToken).not.toHaveBeenCalled();
  });

  it('translates an expired token into ExpiredTokenException', async () => {
    const expiredError = new Error('jwt expired');
    expiredError.name = 'TokenExpiredError';
    mockJwtService.verifyToken.mockRejectedValue(expiredError);
    const context = buildContext({ authorization: 'Bearer expired-token' });

    await expect(guard.canActivate(context)).rejects.toThrow(ExpiredTokenException);
  });

  it('blocks requests once the per-IP rate limit is exceeded', async () => {
    mockRedis.incr.mockResolvedValue(101); // limit defaults to 100
    mockRedis.ttl.mockResolvedValue(30);
    mockJwtService.verifyToken.mockResolvedValue({
      id: 'user-1',
      email: 'a@example.com',
      type: 'access',
    });
    const context = buildContext({ authorization: 'Bearer valid-token' });

    await expect(guard.canActivate(context)).rejects.toThrow(HttpException);
  });
});

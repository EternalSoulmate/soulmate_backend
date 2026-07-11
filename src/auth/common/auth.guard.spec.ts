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

  it('still allows the request through when the Redis blacklist check itself fails (degraded mode)', async () => {
    mockRedis.get.mockRejectedValue(new Error('redis down'));
    mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });
    const context = buildContext({ authorization: 'Bearer valid-token' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('still allows the request through when the Redis rate-limit check itself fails (degraded mode)', async () => {
    mockRedis.incr.mockRejectedValue(new Error('redis down'));
    mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });
    const context = buildContext({ authorization: 'Bearer valid-token' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('blocks with a generic "0 seconds" message when the TTL lookup itself fails after the limit was exceeded', async () => {
    mockRedis.incr.mockResolvedValue(101);
    mockRedis.ttl.mockRejectedValue(new Error('redis down'));
    mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });
    const context = buildContext({ authorization: 'Bearer valid-token' });

    await expect(guard.canActivate(context)).rejects.toThrow(HttpException);
  });

  describe('without ConfigService/RedisConnection injected (both optional)', () => {
    it('falls back to hardcoded defaults when no ConfigService is available', async () => {
      const bareGuard = new AuthGuard(mockJwtService as never, undefined, mockRedisConnection as never);
      mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });
      const context = buildContext({ authorization: 'Bearer valid-token' });

      await expect(bareGuard.canActivate(context)).resolves.toBe(true);
    });

    it('skips rate limiting and blacklist checks entirely when no RedisConnection is available', async () => {
      const bareGuard = new AuthGuard(mockJwtService as never, mockConfigService as never, undefined);
      mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });
      const context = buildContext({ authorization: 'Bearer valid-token' });

      await expect(bareGuard.canActivate(context)).resolves.toBe(true);
      expect(mockRedis.get).not.toHaveBeenCalled();
      expect(mockRedis.incr).not.toHaveBeenCalled();
    });
  });

  describe('getClientIp fallback chain', () => {
    it('falls back to x-forwarded-for when request.ip is unavailable', async () => {
      mockRedis.incr.mockResolvedValue(101);
      mockRedis.ttl.mockResolvedValue(10);
      const request: any = {
        headers: { authorization: 'Bearer t', 'x-forwarded-for': '1.2.3.4' },
      };
      const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;

      await expect(guard.canActivate(context)).rejects.toThrow(HttpException);
      expect(mockRedis.incr).toHaveBeenCalledWith('auth-rate-limit:1.2.3.4');
    });

    it('takes the first entry when x-forwarded-for is an array', async () => {
      mockRedis.incr.mockResolvedValue(101);
      mockRedis.ttl.mockResolvedValue(10);
      const request: any = {
        headers: { authorization: 'Bearer t', 'x-forwarded-for': ['5.6.7.8', '9.9.9.9'] },
      };
      const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;

      await expect(guard.canActivate(context)).rejects.toThrow(HttpException);
      expect(mockRedis.incr).toHaveBeenCalledWith('auth-rate-limit:5.6.7.8');
    });

    it('falls back to x-real-ip when neither request.ip nor x-forwarded-for is available', async () => {
      mockRedis.incr.mockResolvedValue(101);
      mockRedis.ttl.mockResolvedValue(10);
      const request: any = {
        headers: { authorization: 'Bearer t', 'x-real-ip': '10.0.0.1' },
      };
      const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;

      await expect(guard.canActivate(context)).rejects.toThrow(HttpException);
      expect(mockRedis.incr).toHaveBeenCalledWith('auth-rate-limit:10.0.0.1');
    });

    it('falls back to "unknown" when no IP information is available at all', async () => {
      mockRedis.incr.mockResolvedValue(101);
      mockRedis.ttl.mockResolvedValue(10);
      const request: any = { headers: { authorization: 'Bearer t' } };
      const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;

      await expect(guard.canActivate(context)).rejects.toThrow(HttpException);
      expect(mockRedis.incr).toHaveBeenCalledWith('auth-rate-limit:unknown');
    });
  });
});

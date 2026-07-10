import { ForbiddenException } from '@nestjs/common';
import { SecurityMiddleware } from './security.middleware';
import { CryptoService } from './crypto.service';

describe('SecurityMiddleware', () => {
  let middleware: SecurityMiddleware;

  const mockCryptoService = {
    validateTimestamp: jest.fn(),
    validateNonce: jest.fn(),
    verifySignature: jest.fn(),
  };

  const next = jest.fn();

  function buildRequest(overrides: Partial<{ path: string; headers: Record<string, string> }> = {}) {
    return {
      path: overrides.path ?? '/diaries',
      method: 'GET',
      body: {},
      headers: overrides.headers ?? {
        'x-signature': 'sig',
        'x-timestamp': '1700000000',
        'x-nonce': 'nonce-1',
      },
    } as never;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    middleware = new SecurityMiddleware(mockCryptoService as unknown as CryptoService);
  });

  describe('excluded paths (root / health / api prefix)', () => {
    it.each(['/', '/health', '/api', '/api/anything'])('skips validation entirely for %s', async (path) => {
      await middleware.use(buildRequest({ path }), {} as never, next);

      expect(next).toHaveBeenCalled();
      expect(mockCryptoService.validateTimestamp).not.toHaveBeenCalled();
    });
  });

  it('throws ForbiddenException when required security headers are missing', async () => {
    const req = buildRequest({ headers: {} });

    await expect(middleware.use(req, {} as never, next)).rejects.toThrow(ForbiddenException);
    expect(next).not.toHaveBeenCalled();
  });

  it('throws ForbiddenException when the timestamp is invalid (possible replay)', async () => {
    mockCryptoService.validateTimestamp.mockReturnValue(false);

    await expect(middleware.use(buildRequest(), {} as never, next)).rejects.toThrow(ForbiddenException);
    expect(next).not.toHaveBeenCalled();
  });

  it('throws ForbiddenException when the nonce is invalid or duplicate', async () => {
    mockCryptoService.validateTimestamp.mockReturnValue(true);
    mockCryptoService.validateNonce.mockResolvedValue(false);

    await expect(middleware.use(buildRequest(), {} as never, next)).rejects.toThrow(ForbiddenException);
    expect(next).not.toHaveBeenCalled();
  });

  it('throws ForbiddenException when the HMAC signature does not verify', async () => {
    mockCryptoService.validateTimestamp.mockReturnValue(true);
    mockCryptoService.validateNonce.mockResolvedValue(true);
    mockCryptoService.verifySignature.mockReturnValue(false);

    await expect(middleware.use(buildRequest(), {} as never, next)).rejects.toThrow(ForbiddenException);
    expect(next).not.toHaveBeenCalled();
  });

  it('calls next() when every check passes', async () => {
    mockCryptoService.validateTimestamp.mockReturnValue(true);
    mockCryptoService.validateNonce.mockResolvedValue(true);
    mockCryptoService.verifySignature.mockReturnValue(true);

    await middleware.use(buildRequest(), {} as never, next);

    expect(next).toHaveBeenCalled();
  });
});

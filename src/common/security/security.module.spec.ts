import { Test } from '@nestjs/testing';
import { SecurityModule } from './security.module';
import { CryptoService } from './crypto.service';
import { SecurityMiddleware } from './security.middleware';

describe('SecurityModule (DI graph)', () => {
  const originalSecret = process.env.HMAC_SECRET_KEY;

  beforeAll(() => {
    process.env.HMAC_SECRET_KEY = 'test-hmac-secret-key';
  });

  afterAll(() => {
    process.env.HMAC_SECRET_KEY = originalSecret;
  });

  it('resolves CryptoService and SecurityMiddleware', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SecurityModule],
    }).compile();

    expect(moduleRef.get(CryptoService)).toBeInstanceOf(CryptoService);
    expect(moduleRef.get(SecurityMiddleware)).toBeInstanceOf(SecurityMiddleware);
  });

  it('applies SecurityMiddleware to all routes except the excluded health/api/auth paths', () => {
    const module = new SecurityModule();
    const use = jest.fn().mockReturnThis();
    const exclude = jest.fn().mockReturnThis();
    const forRoutes = jest.fn();
    const consumer = {
      apply: jest.fn().mockReturnValue({ exclude: exclude.mockReturnValue({ forRoutes }) }),
    } as never;

    module.configure(consumer as never);

    expect((consumer as never as { apply: jest.Mock }).apply).toHaveBeenCalledWith(SecurityMiddleware);
    expect(exclude).toHaveBeenCalledWith('health', 'api(/)?', 'auth/login', 'users/email');
    expect(forRoutes).toHaveBeenCalledWith('*');
  });
});

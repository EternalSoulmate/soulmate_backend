import { Test } from '@nestjs/testing';
import { SecurityModule } from './security.module';
import { CryptoService } from './crypto.service';

describe('SecurityModule (DI graph)', () => {
  const originalSecret = process.env.HMAC_SECRET_KEY;

  beforeAll(() => {
    process.env.HMAC_SECRET_KEY = 'test-hmac-secret-key';
  });

  afterAll(() => {
    process.env.HMAC_SECRET_KEY = originalSecret;
  });

  it('resolves CryptoService', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SecurityModule],
    }).compile();

    expect(moduleRef.get(CryptoService)).toBeInstanceOf(CryptoService);
  });
});

import { CryptoService } from './crypto.service';

describe('CryptoService', () => {
  let cryptoService: CryptoService;
  const originalHmacKey = process.env.HMAC_SECRET_KEY;
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.HMAC_SECRET_KEY = 'a'.repeat(32);
    cryptoService = new CryptoService();
  });

  afterAll(() => {
    process.env.HMAC_SECRET_KEY = originalHmacKey;
    process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  describe('calculateHash', () => {
    it('produces a deterministic sha256 hex digest', () => {
      const hash1 = cryptoService.calculateHash('hello');
      const hash2 = cryptoService.calculateHash('hello');

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
    });

    it('produces different hashes for different inputs', () => {
      expect(cryptoService.calculateHash('a')).not.toBe(cryptoService.calculateHash('b'));
    });
  });

  describe('generateSignature / verifySignature', () => {
    const payload = { sessionId: 's1', frameId: 'f1', sequenceNumber: 1 };
    const timestamp = 1_700_000_000_000;
    const nonce = 'test-nonce';

    it('verifies a signature generated for the same payload/timestamp/nonce', () => {
      const signature = cryptoService.generateSignature(payload, timestamp, nonce);

      expect(cryptoService.verifySignature(payload, timestamp, nonce, signature)).toBe(true);
    });

    it('rejects a signature for a tampered payload', () => {
      const signature = cryptoService.generateSignature(payload, timestamp, nonce);
      const tamperedPayload = { ...payload, sequenceNumber: 2 };

      expect(cryptoService.verifySignature(tamperedPayload, timestamp, nonce, signature)).toBe(
        false,
      );
    });

    // 회귀 테스트: 길이가 다른 서명이 들어와도 예외 없이 false를 반환해야 한다 (timingSafeEqual RangeError 버그)
    it('returns false instead of throwing when the received signature has a different length', () => {
      expect(() =>
        cryptoService.verifySignature(payload, timestamp, nonce, 'short'),
      ).not.toThrow();
      expect(cryptoService.verifySignature(payload, timestamp, nonce, 'short')).toBe(false);
      expect(
        cryptoService.verifySignature(payload, timestamp, nonce, ''),
      ).toBe(false);
    });
  });

  describe('generateNonce', () => {
    it('generates unique hex nonces', () => {
      const nonce1 = cryptoService.generateNonce();
      const nonce2 = cryptoService.generateNonce();

      expect(nonce1).not.toBe(nonce2);
      expect(nonce1).toMatch(/^[0-9a-f]{32}$/);
    });
  });

  describe('validateTimestamp', () => {
    it('accepts a timestamp within tolerance', () => {
      expect(cryptoService.validateTimestamp(Date.now())).toBe(true);
    });

    it('rejects a timestamp far outside tolerance', () => {
      expect(cryptoService.validateTimestamp(Date.now() - 60 * 1000)).toBe(false);
    });
  });

  describe('validateNonce (in-memory fallback, no redis configured)', () => {
    it('accepts a nonce the first time and rejects it as a replay the second time', async () => {
      const nonce = cryptoService.generateNonce();

      await expect(cryptoService.validateNonce(nonce)).resolves.toBe(true);
      await expect(cryptoService.validateNonce(nonce)).resolves.toBe(false);
    });
  });

  describe('encrypt / decrypt', () => {
    beforeEach(() => {
      process.env.ENCRYPTION_KEY = 'b'.repeat(32);
    });

    it('round-trips plaintext through encrypt and decrypt', () => {
      const { encrypted, iv, authTag } = cryptoService.encrypt('sensitive data');

      const decrypted = cryptoService.decrypt(encrypted, iv, authTag);

      expect(decrypted).toBe('sensitive data');
    });

    it('throws when ENCRYPTION_KEY is missing', () => {
      delete process.env.ENCRYPTION_KEY;

      expect(() => cryptoService.encrypt('data')).toThrow(
        'ENCRYPTION_KEY environment variable is required',
      );
    });
  });
});

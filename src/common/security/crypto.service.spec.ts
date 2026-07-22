import { Test } from '@nestjs/testing';
import { CryptoService } from './crypto.service';
import { RedisConnection } from '../databases/redis/redisConnect';

describe('CryptoService — NestJS DI resolution (부팅 실패 회귀 테스트)', () => {
  const originalHmacKey = process.env.HMAC_SECRET_KEY;

  beforeEach(() => {
    process.env.HMAC_SECRET_KEY = 'a'.repeat(32);
  });

  afterAll(() => {
    process.env.HMAC_SECRET_KEY = originalHmacKey;
  });

  // 과거 버그: redisConnection 생성자 파라미터가 실제 RedisConnection 클래스가 아니라
  // 이 파일에서만 쓰이는 동일 이름의 로컬 interface를 타입으로 사용했다. `new
  // CryptoService()`로 직접 생성하는 아래 테스트들은 DI를 완전히 우회하기 때문에 이
  // 버그를 잡지 못했고, SecurityModule이 실제 앱에 연결되기 전까지는 부팅 실패가
  // 드러나지 않았다 — 실제 Nest DI 컨테이너를 통과시켜야만 재현/검증 가능하다.
  it('resolves via the real Nest DI container without RedisConnection being provided (optional dependency)', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [CryptoService],
    }).compile();

    expect(() => moduleRef.get(CryptoService)).not.toThrow();
  });

  it('resolves via the real Nest DI container when RedisConnection is provided', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        CryptoService,
        { provide: RedisConnection, useValue: { getConnection: () => ({ get: jest.fn(), set: jest.fn() }) } },
      ],
    }).compile();

    expect(() => moduleRef.get(CryptoService)).not.toThrow();
  });
});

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

  describe('validateNonce (Redis path — atomic SET NX regression)', () => {
    // 회귀 테스트: 예전엔 GET으로 사용 여부를 먼저 확인하고 나중에 SET하는
    // 두 단계 방식이라, 그 사이(await)에 같은 nonce로 들어온 동시 요청 두 개가
    // 둘 다 "미사용"으로 보고 통과해버리는 TOCTOU 레이스가 있었다. SET ... NX가
    // 원자적으로 "이미 있으면 실패"를 반환하는지 확인한다.
    it('uses an atomic SET...NX (not a separate GET+SET) so a concurrent duplicate cannot slip through', async () => {
      const mockRedis = { set: jest.fn() };
      const moduleRef = await Test.createTestingModule({
        providers: [
          CryptoService,
          { provide: RedisConnection, useValue: { getConnection: () => mockRedis } },
        ],
      }).compile();
      const service = moduleRef.get(CryptoService);

      mockRedis.set.mockResolvedValueOnce('OK');
      await expect(service.validateNonce('nonce-1')).resolves.toBe(true);
      expect(mockRedis.set).toHaveBeenCalledWith('nonce:nonce-1', '1', 'EX', expect.any(Number), 'NX');

      // Redis 자체가 NX 조건 실패 시 null을 반환하는 것을 그대로 흉내낸다
      // (별도의 GET 호출이 전혀 없다는 것도 함께 검증 — mockRedis에 get이 아예 없음).
      mockRedis.set.mockResolvedValueOnce(null);
      await expect(service.validateNonce('nonce-1')).resolves.toBe(false);
    });

    it('falls back to in-memory storage when Redis throws', async () => {
      const mockRedis = { set: jest.fn().mockRejectedValue(new Error('redis down')) };
      const moduleRef = await Test.createTestingModule({
        providers: [
          CryptoService,
          { provide: RedisConnection, useValue: { getConnection: () => mockRedis } },
        ],
      }).compile();
      const service = moduleRef.get(CryptoService);

      await expect(service.validateNonce('nonce-2')).resolves.toBe(true);
      await expect(service.validateNonce('nonce-2')).resolves.toBe(false);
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

  describe('encryptBuffer / decryptBuffer', () => {
    beforeEach(() => {
      process.env.ENCRYPTION_KEY = 'c'.repeat(32);
    });

    it('round-trips arbitrary binary data (not just valid UTF-8)', () => {
      // 0x80~0xFF 범위를 포함한 바이트는 UTF-8로 해석 불가능한 시퀀스를 만든다 —
      // encrypt()/decrypt()가 쓰는 문자열 왕복 방식이라면 여기서 깨진다.
      const binaryData = Buffer.from([0x00, 0xff, 0x80, 0x81, 0x10, 0xfe, 0x00, 0x01]);

      const { encrypted, iv, authTag } = cryptoService.encryptBuffer(binaryData);
      const decrypted = cryptoService.decryptBuffer(encrypted, iv, authTag);

      expect(decrypted).toEqual(binaryData);
    });

    it('produces ciphertext the same length as the plaintext (no base64 bloat)', () => {
      const plaintext = Buffer.alloc(1000, 0x42);

      const { encrypted } = cryptoService.encryptBuffer(plaintext);

      expect(encrypted.length).toBe(plaintext.length);
    });

    it('fails to decrypt when the auth tag does not match (tampering detected)', () => {
      const plaintext = Buffer.from('face video segment bytes');
      const { encrypted, iv, authTag } = cryptoService.encryptBuffer(plaintext);
      const tamperedAuthTag = Buffer.from(authTag, 'hex');
      tamperedAuthTag[0] ^= 0xff;

      expect(() =>
        cryptoService.decryptBuffer(encrypted, iv, tamperedAuthTag.toString('hex')),
      ).toThrow();
    });

    it('throws when ENCRYPTION_KEY is missing', () => {
      delete process.env.ENCRYPTION_KEY;

      expect(() => cryptoService.encryptBuffer(Buffer.from('data'))).toThrow(
        'ENCRYPTION_KEY environment variable is required',
      );
    });
  });
});

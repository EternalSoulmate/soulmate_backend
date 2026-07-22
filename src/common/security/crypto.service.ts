import { Injectable, Logger, Optional } from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv } from 'crypto';
import { RedisConnection } from '../databases/redis/redisConnect';

interface SignaturePayload {
  sessionId?: string;
  frameId?: string;
  sequenceNumber?: number;
  [key: string]: unknown;
}

interface EncryptionResult {
  encrypted: string;
  iv: string;
  authTag: string;
}

@Injectable()
export class CryptoService {
  private readonly logger = new Logger(CryptoService.name);

  private readonly SECRET_KEY = process.env.HMAC_SECRET_KEY || (() => {
    throw new Error('HMAC_SECRET_KEY environment variable is required in production');
  })();

  private readonly NONCE_TTL = 5 * 60 * 1000; // 5 minutes

  private readonly TIMESTAMP_TOLERANCE = 30 * 1000; // 30 seconds

  private nonceStore = new Map<string, number>();

  constructor(@Optional() private readonly redisConnection?: RedisConnection) {
    // 이전엔 이 파라미터 타입이 실제 RedisConnection 클래스가 아니라 이 파일 안에서만
    // 선언된 동일 이름의 로컬 interface였다. 인터페이스는 런타임에 소거되므로
    // NestJS DI가 어떤 프로바이더를 주입해야 할지 알 수 없었고(design:type이 Object로
    // 찍힘), TS의 `?:`는 NestJS DI 입장에선 아무 의미가 없어(@Optional()이 없으면
    // 필수 의존성으로 취급) — SecurityModule을 실제로 앱에 연결하기 전까진 이 서비스가
    // 인스턴스화되지 않아 드러나지 않았던 부팅 실패 버그였다. 실제 클래스를 import하고
    // @Optional()을 명시해서 고쳤다.
    if (redisConnection) {
      this.logger.log('Using Redis for distributed nonce storage');
    }
  }

  /**
   * Calculate SHA-256 hash of data for integrity verification
   */
  calculateHash(data: Buffer | string): string {
    return createHash('sha256').update(data).digest('hex');
  }

  /**
   * Generate HMAC signature for request authentication
   */
  generateSignature(payload: SignaturePayload, timestamp: number, nonce: string): string {
    const payloadString = JSON.stringify(payload);
    const data = `${timestamp}:${nonce}:${payloadString}`;
    return createHmac('sha256', this.SECRET_KEY).update(data).digest('hex');
  }

  /**
   * Verify HMAC signature
   */
  verifySignature(
    payload: SignaturePayload,
    timestamp: number,
    nonce: string,
    receivedSignature: string,
  ): boolean {
    const expectedSignature = this.generateSignature(payload, timestamp, nonce);
    const expectedBuffer = Buffer.from(expectedSignature);
    const receivedBuffer = Buffer.from(receivedSignature);

    // timingSafeEqual은 길이가 다르면 예외를 던지므로 먼저 길이를 확인한다.
    if (expectedBuffer.length !== receivedBuffer.length) {
      return false;
    }

    return timingSafeEqual(expectedBuffer, receivedBuffer);
  }

  /**
   * Generate random nonce
   */
  generateNonce(): string {
    return randomBytes(16).toString('hex');
  }

  /**
   * Validate timestamp (prevent replay attacks)
   */
  validateTimestamp(timestamp: number): boolean {
    const now = Date.now();
    const diff = Math.abs(now - timestamp);
    return diff <= this.TIMESTAMP_TOLERANCE;
  }

  /**
   * Validate and store nonce (prevent replay attacks)
   */
  async validateNonce(nonce: string): Promise<boolean> {
    // Try Redis first if available
    if (this.redisConnection) {
      try {
        const redis = this.redisConnection.getConnection();
        // GET으로 먼저 확인하고 나중에 SET하면 그 사이(await)에 동시에 들어온
        // 같은 nonce 요청 두 개가 둘 다 "아직 안 씀"으로 보고 통과해버리는
        // TOCTOU 레이스가 있었다 — 재전송 방지가 무력화됨. SET ... NX EX로
        // "없을 때만 원자적으로 설정"해서 이 창을 없앤다.
        const result = await redis.set(`nonce:${nonce}`, '1', 'EX', this.NONCE_TTL / 1000, 'NX');
        if (result === null) {
          this.logger.warn(`Duplicate nonce detected (Redis): ${nonce}`);
          return false;
        }
        return true;
      } catch (redisError) {
        this.logger.warn('Redis nonce check failed, falling back to in-memory:', redisError);
        // Fall back to in-memory storage
      }
    }

    // Fallback to in-memory storage
    if (this.nonceStore.has(nonce)) {
      this.logger.warn(`Duplicate nonce detected (in-memory): ${nonce}`);
      return false;
    }

    this.nonceStore.set(nonce, Date.now());
    this.cleanupNonces();
    return true;
  }

  /**
   * Clean up expired nonces
   */
  private cleanupNonces(): void {
    const now = Date.now();
    for (const [nonce, timestamp] of this.nonceStore.entries()) {
      if (now - timestamp > this.NONCE_TTL) {
        this.nonceStore.delete(nonce);
      }
    }
  }

  /**
   * Encrypt sensitive data using AES-256-GCM
   */
  encrypt(plaintext: string | Buffer): { encrypted: string; iv: string; authTag: string } {
    const algorithm = 'aes-256-gcm';
    const encryptionKey = process.env.ENCRYPTION_KEY;
    if (!encryptionKey || encryptionKey.length < 32) {
      throw new Error('ENCRYPTION_KEY environment variable is required and must be at least 32 characters');
    }
    const key = Buffer.from(encryptionKey, 'utf8').slice(0, 32);
    const iv = randomBytes(16);
    
    const cipher = createCipheriv(algorithm, key, iv);
    
    const plaintextStr = typeof plaintext === 'string' ? plaintext : plaintext.toString('utf8');
    let encrypted = cipher.update(plaintextStr, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    const authTag = cipher.getAuthTag();
    
    return {
      encrypted,
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex'),
    };
  }

  /**
   * Decrypt sensitive data using AES-256-GCM
   */
  decrypt(encrypted: string, iv: string, authTag: string): string {
    const algorithm = 'aes-256-gcm';
    const encryptionKey = process.env.ENCRYPTION_KEY;
    if (!encryptionKey || encryptionKey.length < 32) {
      throw new Error('ENCRYPTION_KEY environment variable is required and must be at least 32 characters');
    }
    const key = Buffer.from(encryptionKey, 'utf8').slice(0, 32);

    const decipher = createDecipheriv(algorithm, key, Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(authTag, 'hex'));

    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  }

  private getEncryptionKey(): Buffer {
    const encryptionKey = process.env.ENCRYPTION_KEY;
    if (!encryptionKey || encryptionKey.length < 32) {
      throw new Error('ENCRYPTION_KEY environment variable is required and must be at least 32 characters');
    }
    return Buffer.from(encryptionKey, 'utf8').slice(0, 32);
  }

  /**
   * Encrypt binary data (video segments, face frames, etc.) using AES-256-GCM.
   * encrypt()/decrypt() round-trip through a UTF-8 string, which corrupts any
   * byte sequence that isn't valid UTF-8 — this operates on raw Buffers end-to-end
   * (no base64 step) so it's safe for arbitrary binary payloads and doesn't pay
   * the ~33% base64 size overhead on top of already-large video segments.
   */
  encryptBuffer(plaintext: Buffer): { encrypted: Buffer; iv: string; authTag: string } {
    const key = this.getEncryptionKey();
    const iv = randomBytes(16);

    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return { encrypted, iv: iv.toString('hex'), authTag: authTag.toString('hex') };
  }

  /**
   * Decrypt binary data produced by encryptBuffer().
   */
  decryptBuffer(encrypted: Buffer, iv: string, authTag: string): Buffer {
    const key = this.getEncryptionKey();

    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(authTag, 'hex'));

    return Buffer.concat([decipher.update(encrypted), decipher.final()]);
  }
}

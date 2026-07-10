import { Injectable, Logger } from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv } from 'crypto';

interface RedisConnection {
  getConnection(): {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, mode: string, duration: number): Promise<'OK'>;
  };
}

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

  constructor(private readonly redisConnection?: RedisConnection) {
    // If Redis is available, use it for distributed nonce storage
    if (redisConnection) {
      this.logger.log('Using.Redis for distributed nonce storage');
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
        const isUsed = await redis.get(`nonce:${nonce}`);
        if (isUsed) {
          this.logger.warn(`Duplicate nonce detected (Redis): ${nonce}`);
          return false;
        }
        await redis.set(`nonce:${nonce}`, '1', 'EX', this.NONCE_TTL / 1000);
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
}

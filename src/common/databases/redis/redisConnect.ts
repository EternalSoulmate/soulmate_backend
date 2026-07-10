import { Injectable, OnModuleDestroy, OnModuleInit, Logger } from '@nestjs/common';
import Redis, { RedisOptions } from 'ioredis';
import { getIntEnv } from '../../config/env.util';

type RedisConfig = RedisOptions & {
  keyPrefix: string;
};

@Injectable()
export class RedisConnection implements OnModuleInit, OnModuleDestroy {
  private connection!: Redis;

  private config!: RedisConfig;

  private readonly logger = new Logger(RedisConnection.name);

  constructor() {}

  async onModuleInit(): Promise<void> {
    await this.connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.disconnect();
  }

  async connect(): Promise<void> {
    this.config = {
      host: process.env.REDIS_HOST || 'localhost',
      port: getIntEnv('REDIS_PORT', 6379),
      password: process.env.REDIS_PASSWORD,
      keyPrefix: process.env.REDIS_PREFIX || 'soulmate:',
      retryStrategy: (times: number) => {
        if (times > 10) {
          return null; // Stop retrying after 10 attempts
        }
        return Math.min(times * 100, 3000); // Exponential backoff
      },
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      reconnectOnError: (err) => {
        const targetError = 'READONLY';
        if (err.message.includes(targetError)) {
          return true; // Reconnect on readonly error
        }
        return false;
      },
    };

    this.connection = new Redis(this.config);

    this.connection.on('connect', () => {
      this.logger.log('Redis connected successfully');
    });

    this.connection.on('ready', () => {
      this.logger.log('Redis ready for commands');
    });

    this.connection.on('error', (error) => {
      this.logger.error(`Redis connection error: ${error.message}`);
    });

    this.connection.on('close', () => {
      this.logger.warn('Redis connection closed');
    });

    this.connection.on('reconnecting', () => {
      this.logger.log('Redis reconnecting...');
    });

    try {
      await this.connection.ping();
      this.logger.log('Redis ping successful');
    } catch (error) {
      this.logger.error(`Redis ping failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.connection) {
      await this.connection.quit();
      this.logger.log('Redis disconnected');
    }
  }

  getConnection(): Redis {
    // connect()는 비동기(onModuleInit에서 await됨)인데 이 메서드는 동기 시그니처라서,
    // 과거엔 초기화가 끝나기 전에 호출되면 반환 타입이 `Redis`라고 선언해놓고도
    // 실제로는 undefined를 반환해 호출부에서 알아보기 힘든 "Cannot read
    // properties of undefined" 에러로 이어질 수 있었다. 조용히 undefined를
    // 반환하는 대신 원인이 분명한 에러를 즉시 던진다.
    if (!this.connection) {
      throw new Error(
        'RedisConnection: connection is not initialized yet. getConnection()이 onModuleInit 완료 전에 호출되었습니다.',
      );
    }
    return this.connection;
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.connection.ping();
      return true;
    } catch (error) {
      this.logger.error(`Redis health check failed: ${error}`);
      return false;
    }
  }
}

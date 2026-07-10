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
    if (!this.connection) {
      this.logger.warn('Redis connection not initialized, attempting to connect');
      // 비동기 연결을 기다리지 않고 연결 시도
      this.connect().catch(err => {
        this.logger.error('Failed to connect to Redis:', err);
      });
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

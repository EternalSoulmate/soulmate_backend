import Redis, { RedisOptions } from 'ioredis';
import { DatabaseConnection } from '../database.interface';

type RedisConfig = RedisOptions & {
  keyPrefix: string;
};

export class RedisConnection implements DatabaseConnection<Redis> {
  private connection: Redis;
  private readonly config: RedisConfig;

  constructor() {
    this.config = {
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      password: process.env.REDIS_PASSWORD,
      keyPrefix: process.env.REDIS_PREFIX,
    };
  }

  async connect(): Promise<void> {
    this.connection = new Redis(this.config);
    await this.connection.ping();
  }

  async disconnect(): Promise<void> {
    await this.connection?.quit();
  }

  getConnection(): Redis {
    return this.connection;
  }

  getRedisConfig(): RedisConfig {
    return this.config;
  }
}

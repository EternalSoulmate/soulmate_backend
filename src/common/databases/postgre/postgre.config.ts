import { DataSource } from 'typeorm';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DatabaseConnection } from '../database.interface';
import { Logger } from '@nestjs/common';

type PostgresConfig = TypeOrmModuleOptions & {
  type: 'postgres';
};

const dbConfig: PostgresConfig = {
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  entities: [`${__dirname}/../../**/*.entity{.ts,.js}`],
  synchronize: process.env.NODE_ENV !== 'production',
  // Connection pool settings for production
  poolSize: Number(process.env.DB_POOL_SIZE) || 20,
  extra: {
    max: Number(process.env.DB_POOL_MAX) || 50,
    min: Number(process.env.DB_POOL_MIN) || 5,
    idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT) || 30000,
    connectionTimeoutMillis: Number(process.env.DB_CONNECTION_TIMEOUT) || 10000,
  },
  logging: process.env.NODE_ENV === 'development',
};

export class PostgresConnection implements DatabaseConnection<DataSource> {
  private connection: DataSource;

  private readonly config: PostgresConfig;

  private readonly logger = new Logger(PostgresConnection.name);

  private readonly maxRetries = Number(process.env.DB_MAX_RETRIES) || 5;
  private readonly retryDelay = Number(process.env.DB_RETRY_DELAY_MS) || 2000;

  constructor() {
    this.config = { ...dbConfig };
  }

  async connect(): Promise<void> {
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        this.connection = new DataSource(this.config);
        await this.connection.initialize();
        this.logger.log('Database connected successfully');
        return;
      } catch (error) {
        lastError = error as Error;
        this.logger.error(`Database connection attempt ${attempt}/${this.maxRetries} failed: ${error instanceof Error ? error.message : String(error)}`);
        
        if (attempt < this.maxRetries) {
          const delay = this.retryDelay * Math.pow(2, attempt - 1); // Exponential backoff
          this.logger.warn(`Retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }
    
    throw new Error(`Failed to connect to database after ${this.maxRetries} attempts. Last error: ${lastError?.message}`);
  }

  async disconnect(): Promise<void> {
    if (this.connection && this.connection.isInitialized) {
      await this.connection.destroy();
      this.logger.log('Database disconnected');
    }
  }

  getConnection(): DataSource {
    if (!this.connection || !this.connection.isInitialized) {
      throw new Error('Database connection not initialized');
    }
    return this.connection;
  }

  async healthCheck(): Promise<boolean> {
    try {
      if (!this.connection || !this.connection.isInitialized) {
        return false;
      }
      await this.connection.query('SELECT 1');
      return true;
    } catch (error) {
      this.logger.error(`Database health check failed: ${error}`);
      return false;
    }
  }

  getTypeOrmConfig(): PostgresConfig {
    return this.config;
  }
}

const dataSource = new DataSource({
  ...dbConfig,
  migrations: [`${__dirname}/migrations/**/*{.ts,.js}`],
  logging: true,
});

export default dataSource; 
import { DataSource } from 'typeorm';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DatabaseConnection } from '../database.interface';
import { Logger } from '@nestjs/common';
import { getIntEnv } from '../../config/env.util';

type PostgresConfig = TypeOrmModuleOptions & {
  type: 'postgres';
};

// dbConfig를 모듈 최상단 const로 두면 이 파일이 require()되는 즉시(=Nest가
// ConfigModule.forRoot()로 .env를 로드하기 한참 전에) process.env를 읽어버린다.
// docker-compose처럼 OS 프로세스 환경에 값이 이미 박혀있는 배포 환경에서는
// 우연히 문제가 없었지만, .env 파일에만 의존하는 로컬 `npm run start:dev`에서는
// DB_HOST/DB_PORT 등이 전부 undefined인 채로 굳어버려 기본 포트(5432)로
// 연결을 시도하다 실패한다 (실제 로컬 부팅 테스트에서 재현됨). 그래서 실제
// 연결 시점(생성자 호출 시점)에 process.env를 읽도록 함수로 미룬다.
function buildDbConfig(): PostgresConfig {
  return {
    type: 'postgres',
    host: process.env.DB_HOST,
    port: getIntEnv('DB_PORT', 5432),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    entities: [`${__dirname}/../../**/*.entity{.ts,.js}`],
    synchronize: process.env.NODE_ENV !== 'production',
    // Connection pool settings for production. poolSize는 일부러 안 쓴다 —
    // TypeORM의 Postgres 드라이버가 pg Pool을 만들 때 extra를 poolSize 위에
    // Object.assign으로 덮어써서, poolSize를 아무리 낮게 설정해도 extra.max가
    // 항상 실제 상한이 된다(pg_stat_activity/max_connections 기준으로 커넥션
    // 수를 낮추려는 운영자가 DB_POOL_SIZE만 낮추고 DB_POOL_MAX는 안 건드리면
    // 여전히 기본값 50이 적용되는 죽은 설정이었다).
    extra: {
      max: getIntEnv('DB_POOL_MAX', 50),
      min: getIntEnv('DB_POOL_MIN', 5),
      idleTimeoutMillis: getIntEnv('DB_IDLE_TIMEOUT', 30000),
      connectionTimeoutMillis: getIntEnv('DB_CONNECTION_TIMEOUT', 10000),
    },
    logging: process.env.NODE_ENV === 'development',
  };
}

export class PostgresConnection implements DatabaseConnection<DataSource> {
  private connection!: DataSource;

  private readonly config: PostgresConfig;

  private readonly logger = new Logger(PostgresConnection.name);

  private readonly maxRetries = getIntEnv('DB_MAX_RETRIES', 5);

  private readonly retryDelay = getIntEnv('DB_RETRY_DELAY_MS', 2000);

  constructor() {
    this.config = buildDbConfig();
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

// TypeORM CLI(db:migration 등)는 docker compose exec로 컨테이너 안에서 실행되어
// OS 프로세스 환경변수가 이미 채워진 상태이므로 dotenv 타이밍 문제가 없다.
// 그래도 일관성을 위해 동일한 지연 빌더를 사용한다.
const dataSource = new DataSource({
  ...buildDbConfig(),
  migrations: [`${__dirname}/migrations/**/*{.ts,.js}`],
  logging: true,
});

export default dataSource;
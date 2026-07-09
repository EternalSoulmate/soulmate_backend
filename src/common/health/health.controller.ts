import { Controller, Get } from '@nestjs/common';
import { RedisConnection } from '../databases/redis/redisConnect';
import { DataSource } from 'typeorm';
import { Optional } from '@nestjs/common';

@Controller('health')
export class HealthController {
  constructor(
    @Optional() private readonly redisConnection: RedisConnection,
    @Optional() private readonly dataSource: DataSource,
  ) {}

  @Get()
  async healthCheck() {
    const dbHealth = await this.checkDatabase();
    const redisHealth = await this.checkRedis();

    const isHealthy = dbHealth.status === 'up' && redisHealth.status === 'up';

    return {
      status: isHealthy ? 'healthy' : 'unhealthy',
      timestamp: new Date().toISOString(),
      services: {
        database: dbHealth,
        redis: redisHealth,
      },
    };
  }

  private async checkDatabase() {
    try {
      if (this.dataSource && this.dataSource.isInitialized) {
        await this.dataSource.query('SELECT 1');
        return { status: 'up' };
      }
      return { status: 'down', message: 'Database not initialized' };
    } catch (error) {
      return { status: 'down', message: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  private async checkRedis() {
    try {
      if (this.redisConnection) {
        const isHealthy = await this.redisConnection.healthCheck();
        return { status: isHealthy ? 'up' : 'down' };
      }
      return { status: 'down', message: 'Redis not available' };
    } catch (error) {
      return { status: 'down', message: error instanceof Error ? error.message : 'Unknown error' };
    }
  }
}

import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

@ApiTags('시스템')
@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  @Get()
  @ApiOperation({
    summary: '서버 상태 확인',
    description: '서버가 정상적으로 동작하는지 확인합니다.',
  })
  @ApiResponse({ status: 200, description: '서버가 정상적으로 동작 중입니다.' })
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  @ApiOperation({
    summary: '헬스 체크',
    description: '데이터베이스 연결 등 서비스 상태를 확인합니다.',
  })
  @ApiResponse({ status: 200, description: '서비스가 정상입니다.' })
  @ApiResponse({ status: 503, description: '서비스에 문제가 있습니다.' })
  async healthCheck() {
    try {
      // Database connection check
      if (this.dataSource.isInitialized) {
        await this.dataSource.query('SELECT 1');
      }

      return {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        database: 'connected',
        uptime: process.uptime(),
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return {
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        database: 'disconnected',
        error: errorMessage,
      };
    }
  }
}

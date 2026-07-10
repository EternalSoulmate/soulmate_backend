import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import * as compression from 'compression';
import helmet from 'helmet';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ValidationPipe } from '@nestjs/common';
import { HttpErrorFilter } from './common/exceptions/http-exception.filter';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import { createBullBoard } from '@bull-board/api';
import { BullAdapter } from '@bull-board/api/bullAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { getQueueToken } from '@nestjs/bull';
import { getIntEnv } from './common/config/env.util';

process.env.TZ = process.env.TZ || 'Asia/Seoul';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log', 'debug'],
  });

  app.useStaticAssets(join(__dirname, '..', 'public'));
  app.useWebSocketAdapter(new IoAdapter(app));

  // 유효성 검증 파이프 적용
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      validationError: {
        target: false,
        value: false,
      },
    }),
  );

  // 예외 필터 적용
  app.useGlobalFilters(new HttpErrorFilter());

  // 보안 및 최적화 미들웨어 설정
  app.use(compression()); // 응답 압축
  app.use(helmet()); // 보안 헤더 설정

  // CORS 설정
  const origin = process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001,https://soulmate.kro.kr';
  const corsOrigin = origin.includes(',')
    ? origin
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    : origin;

  app.enableCors({
    origin: corsOrigin,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Signature', 'X-Timestamp', 'X-Nonce'],
    exposedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400, // 24 hours
  });

  // Swagger 문서 설정
  const config = new DocumentBuilder()
    .setTitle('소울메이트 API')
    .setDescription('소울메이트 백엔드 API 문서')
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        in: 'header',
        name: 'Authorization',
      },
      'access-token',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document);

  if (process.env.NODE_ENV !== 'production') {
    const serverAdapter = new ExpressAdapter();
    serverAdapter.setBasePath('/queues');

    const videoQueue = app.get(getQueueToken('video-processing'));

    createBullBoard({
      queues: [new BullAdapter(videoQueue)],
      serverAdapter,
    });

    app.use('/queues', serverAdapter.getRouter());
  }

  const port = getIntEnv('PORT', 3000);
  const server = await app.listen(port, '0.0.0.0');

  // Graceful shutdown
  const gracefulShutdown = async (signal: string) => {
    console.log(`\n${signal} received. Starting graceful shutdown...`);

    server.close(async () => {
      console.log('HTTP server closed');

      try {
        // 비디오 서비스 정리 (활성 세션 종료)
        try {
          const videoService = app.get('VideoService');
          if (videoService && typeof videoService.cleanupAllSessions === 'function') {
            await videoService.cleanupAllSessions();
            console.log('All video sessions cleaned up');
          } else {
            console.log('VideoService not available or cleanup method missing');
          }
        } catch (error) {
          console.error('Error during video session cleanup:', error);
        }

        // Close NestJS application
        await app.close();
        console.log('Application closed successfully');
        process.exit(0);
      } catch (error) {
        console.error('Error during application shutdown:', error);
        process.exit(1);
      }
    });

    // Force shutdown after 30 seconds (증가)
    setTimeout(() => {
      console.error('Forced shutdown after timeout');
      process.exit(1);
    }, 30000);
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}
bootstrap();

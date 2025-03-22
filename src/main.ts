import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import * as compression from 'compression';
import helmet from 'helmet';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // 보안 및 최적화 미들웨어 설정
  app.use(compression()); // 응답 압축
  app.use(helmet()); // 보안 헤더 설정
  
  // CORS 설정
  app.enableCors({
    origin: process.env.CORS_ORIGIN || '*',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });
  
  await app.listen(process.env.PORT || 3000);
}
bootstrap();


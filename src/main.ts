import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import * as compression from "compression";
import helmet from "helmet";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { ValidationPipe } from "@nestjs/common";
import { HttpErrorFilter } from "./common/exceptions/http-exception.filter";
import { IoAdapter } from "@nestjs/platform-socket.io";
import { NestExpressApplication } from "@nestjs/platform-express";
import { join } from "path";
import { createBullBoard } from '@bull-board/api';
import { BullAdapter } from '@bull-board/api/bullAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { getQueueToken } from '@nestjs/bull';

// Node.js 프로세스의 환경 변수를 통해 타임존 설정 (이 라인이 핵심)
process.env.TZ = 'Asia/Seoul';

// NestJS 애플리케이션 시작 전에 즉시 Node.js Date 객체 확인 (이 로그가 콘솔에 보여야 합니다!)
console.log(`[TIMEZONE CHECK] Node.js process.env.TZ: ${process.env.TZ}`);
console.log(`[TIMEZONE CHECK] Node.js new Date().toString(): ${new Date().toString()}`);
console.log(`[TIMEZONE CHECK] Node.js Date.now(): ${Date.now()}`);

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ["error", "warn", "log", "debug"],
  });

  app.useStaticAssets(join(__dirname, '..', 'public'));
  app.useWebSocketAdapter(new IoAdapter(app));

  // 유효성 검증 파이프 적용
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    })
  );

  // 예외 필터 적용
  app.useGlobalFilters(new HttpErrorFilter());

  // 보안 및 최적화 미들웨어 설정
  app.use(compression()); // 응답 압축
  app.use(helmet()); // 보안 헤더 설정

  // CORS 설정
  const origin = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN : "*";
  app.enableCors({
    origin: origin,
    methods: "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
    credentials: true,
  });

  // Swagger 문서 설정
  const config = new DocumentBuilder()
    .setTitle("소울메이트 API")
    .setDescription("소울메이트 백엔드 API 문서")
    .setVersion("1.0")
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        in: "header",
        name: "Authorization",
      },
      "access-token"
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api", app, document);

  // Bull Board 설정
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath('/queues'); // Bull Board 대시보드 URL 경로

  // 'video-processing' 큐 인스턴스 가져오기
  const videoQueue = app.get(getQueueToken('video-processing'));

  createBullBoard({
    queues: [new BullAdapter(videoQueue)],
    serverAdapter,
  });

  // Express 앱에 Bull Board 미들웨어 추가
  app.use('/queues', serverAdapter.getRouter());

  const port = process.env.PORT ? parseInt(process.env.PORT) : 3000;
  await app.listen(port, "0.0.0.0");
}
bootstrap();

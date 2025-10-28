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

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ["error", "warn", "log", "debug"], // verbose만 비활성화(쓸모없는 상세 로그 숨김)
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

  const port = process.env.PORT ? parseInt(process.env.PORT) : 3000;
  await app.listen(port, "0.0.0.0");

  // 콘솔 출력은 유지하지 않지만 필요 시 주석 해제 가능
  // console.log(`애플리케이션이 http://localhost:${port} 에서 실행 중입니다.`);
  // console.log(
  //   `API 문서는 http://localhost:${port}/api 에서 확인하실 수 있습니다.`
  // );
}
bootstrap();

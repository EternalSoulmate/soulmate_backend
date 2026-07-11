import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppController } from '../../src/app.controller';
import { AppService } from '../../src/app.service';

// AppModule 전체를 import하면 VideoSocketModule <-> LlmModule의 순환 forwardRef를
// @nestjs/testing의 TestingModule.compile()이 무한 재귀(스택 오버플로우)로 못 풀어내는
// 문제가 있었다(실제 NestFactory.create() 앱 부팅에서는 문제없이 동작 — 테스트 모듈
// 컴파일 경로에서만 발생하는 차이). 이 테스트는 AppController/AppService의 헬스체크
// 엔드포인트만 검증하면 되고 둘 다 외부 의존성이 없으므로, DB/Redis/큐가 필요한 나머지
// AppModule을 통째로 끌어오지 않고 필요한 것만 최소로 구성한다.
describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });
});

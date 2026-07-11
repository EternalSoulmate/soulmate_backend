import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import * as request from 'supertest';
import { DatabaseModule } from '../../src/common/databases/database.module';
import { AuthModule } from '../../src/auth/auth.module';
import { UsersModule } from '../../src/users/users.module';
import { DiariesModule } from '../../src/diaries/diaries.module';
import { EmailService } from '../../src/common/email/email.service';

/**
 * 실제 Postgres/Redis 컨테이너에 대고 도는 e2e 테스트.
 * 회원가입 -> 이메일 인증 -> 로그인 -> 일기 CRUD/소유권 검증까지
 * 이번 세션에서 고친 핵심 버그(로컬 로그인 relation 미로드, 다이어리 IDOR, unique 제약)를
 * 실제 DB를 통해 end-to-end로 검증한다.
 *
 * 사전 조건: docker run 으로 아래 컨테이너가 떠 있어야 한다.
 *   postgres:16-alpine  -> localhost:15432 (user/pass: test, db: soulmate_test)
 *   redis:7-alpine      -> localhost:16379
 */
describe('Auth + Users + Diaries (e2e, real Postgres/Redis)', () => {
  let app: INestApplication;
  const sentEmails: { to: string; content: string }[] = [];

  const mockEmailService = {
    sendEmail: jest.fn((to: string, _subject: string, content: string) => {
      sentEmails.push({ to, content });
      return Promise.resolve('mock-message-id');
    }),
  };

  beforeAll(async () => {
    process.env.DB_HOST = '127.0.0.1';
    process.env.DB_PORT = '15432';
    process.env.DB_USERNAME = 'test';
    process.env.DB_PASSWORD = 'test';
    process.env.DB_NAME = 'soulmate_test';
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '16379';
    process.env.REDIS_PASSWORD = '';
    process.env.JWT_SECRET = 'e2e-test-jwt-secret-32-characters!!';
    process.env.AWS_ACCESS_KEY_ID = 'dummy';
    process.env.AWS_SECRET_ACCESS_KEY = 'dummy';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        DatabaseModule,
        AuthModule,
        UsersModule,
        DiariesModule,
      ],
    })
      .overrideProvider(EmailService)
      .useValue(mockEmailService)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  }, 30000);

  afterAll(async () => {
    await app.close();
  });

  const password = 'P@ssword123';
  let accessToken: string;
  let verificationCode: string;
  const email = `e2e-${Date.now()}@example.com`;

  it('signs up a local user', async () => {
    const response = await request(app.getHttpServer())
      .post('/users/local')
      .field('email', email)
      .field('name', '테스터')
      .field('password', password)
      .expect(201);

    expect(response.body.success).toBe(true);
    expect(response.body.data.email).toBe(email);
  });

  it('rejects login before the email is verified', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ provider: 'email', email, password })
      .expect(401);
  });

  it('sent a real verification email through the (mocked) EmailService', () => {
    const sent = sentEmails.find((e) => e.to === email);
    expect(sent).toBeDefined();

    const match = /인증 코드는 ([A-Z0-9]{8})/.exec(sent!.content);
    expect(match).not.toBeNull();
    verificationCode = match![1];
  });

  it('verifies the email with the correct code', async () => {
    await request(app.getHttpServer())
      .post('/users/email')
      .query({ email, verificationCode })
      .expect(201);
  });

  // 회귀 테스트: 실제 DB에서 localAccount relation이 로드되어 로그인이 성공해야 한다
  it('logs in successfully after verification (local login regression)', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ provider: 'email', email, password })
      .expect(201);

    expect(response.body.accessToken).toBeDefined();
    accessToken = response.body.accessToken;
  });

  it('rejects unauthenticated access to /users', async () => {
    await request(app.getHttpServer()).get('/users').expect(401);
  });

  it('returns the current user with a valid access token', async () => {
    const response = await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body.email).toBe(email);
  });

  it('starts with an empty diary list', async () => {
    const response = await request(app.getHttpServer())
      .get('/diaries')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body).toEqual([]);
  });

  let diaryId: number;

  it('creates a diary for today', async () => {
    const response = await request(app.getHttpServer())
      .post('/diaries')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        todayDiary: '오늘은 좋은 하루였다',
        date: new Date().toISOString(),
        advice: '푹 쉬세요',
        emotionData: [{ emotion: 1, summary: '행복', cause: '좋은 하루' }],
      })
      .expect(201);

    expect(response.body.id).toBeDefined();
    diaryId = response.body.id;
  });

  // 회귀 테스트: (userId, date) unique 제약 - 같은 날 두 번째 요청은 새 row가 아니라 기존 row를 업데이트해야 한다
  it('creating a second diary for the same day updates the existing row instead of duplicating', async () => {
    const response = await request(app.getHttpServer())
      .post('/diaries')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        todayDiary: '수정된 일기',
        date: new Date().toISOString(),
        advice: '조언 업데이트',
        emotionData: [{ emotion: 2, summary: '슬픔', cause: '변경됨' }],
      })
      .expect(201);

    expect(response.body.id).toBe(diaryId);

    const listResponse = await request(app.getHttpServer())
      .get('/diaries')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(listResponse.body).toHaveLength(1);
  });

  describe('cross-user IDOR protection', () => {
    const otherEmail = `e2e-other-${Date.now()}@example.com`;
    let otherAccessToken: string;

    beforeAll(async () => {
      await request(app.getHttpServer())
        .post('/users/local')
        .field('email', otherEmail)
        .field('name', '다른유저')
        .field('password', password)
        .expect(201);

      const sent = sentEmails.find((e) => e.to === otherEmail);
      const match = /인증 코드는 ([A-Z0-9]{8})/.exec(sent!.content);
      const otherCode = match![1];

      await request(app.getHttpServer())
        .post('/users/email')
        .query({ email: otherEmail, verificationCode: otherCode })
        .expect(201);

      const loginResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ provider: 'email', email: otherEmail, password })
        .expect(201);

      otherAccessToken = loginResponse.body.accessToken;
    });

    // 회귀 테스트: 다른 사용자의 일기를 수정/삭제할 수 없어야 한다 (IDOR 버그)
    it('rejects another user updating this diary', async () => {
      await request(app.getHttpServer())
        .patch(`/diaries/${diaryId}`)
        .set('Authorization', `Bearer ${otherAccessToken}`)
        .send({ todayDiary: 'hacked' })
        .expect(404);
    });

    it('rejects another user deleting this diary', async () => {
      await request(app.getHttpServer())
        .delete(`/diaries/${diaryId}`)
        .set('Authorization', `Bearer ${otherAccessToken}`)
        .expect(404);
    });

    it("does not leak this user's diaries into the other user's diary list", async () => {
      const response = await request(app.getHttpServer())
        .get('/diaries')
        .set('Authorization', `Bearer ${otherAccessToken}`)
        .expect(200);

      expect(response.body).toEqual([]);
    });
  });

  it('the original owner can still update their own diary', async () => {
    await request(app.getHttpServer())
      .patch(`/diaries/${diaryId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ todayDiary: '정상적으로 수정됨' })
      .expect(200);
  });

  it('rejects an access token being used at the refresh endpoint (token-type regression)', async () => {
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: accessToken })
      .expect(401);
  });
});

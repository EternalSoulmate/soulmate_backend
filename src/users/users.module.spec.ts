import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UsersModule } from './users.module';
import { UsersService } from './users.service';
import { User } from '../common/databases/postgre/entity/user.entity';
import { LocalAuth } from '../common/databases/postgre/entity/localAuth.entity';
import { SocialAuth } from '../common/databases/postgre/entity/socialAuth.entity';
import { RedisConnection } from '../common/databases/redis/redisConnect';
import { TransactionManager } from '../common/databases/postgre/transaction.manager';
import { S3Connection } from '../common/databases/s3/s3Connect';
import emailConfig from '../common/email/email.config';

// UsersModule -> AuthModule이 RedisConnection을 요구하고, UsersService 자체도
// DatabaseModule(@Global())이 제공하는 TransactionManager/S3Connection/RedisConnection을
// 직접 주입받으므로(AuthGuard, auth.module.spec.ts와 동일한 이유) 전역으로 모두 제공해준다.
@Global()
@Module({
  providers: [
    { provide: RedisConnection, useValue: {} },
    { provide: TransactionManager, useValue: {} },
    { provide: S3Connection, useValue: {} },
  ],
  exports: [RedisConnection, TransactionManager, S3Connection],
})
class MockGlobalRedisModule {}

describe('UsersModule (DI graph)', () => {
  const originalUser = process.env.EMAIL_USER;
  const originalPassword = process.env.EMAIL_PASSWORD;

  beforeAll(() => {
    process.env.EMAIL_USER = 'test@example.com';
    process.env.EMAIL_PASSWORD = 'test-password';
  });

  afterAll(() => {
    process.env.EMAIL_USER = originalUser;
    process.env.EMAIL_PASSWORD = originalPassword;
  });

  it('resolves UsersService with User/LocalAuth/SocialAuth repositories, EmailModule, and AuthModule wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ load: [emailConfig], isGlobal: true }),
        MockGlobalRedisModule,
        UsersModule,
      ],
    })
      .overrideProvider(getRepositoryToken(User))
      .useValue({})
      .overrideProvider(getRepositoryToken(LocalAuth))
      .useValue({})
      .overrideProvider(getRepositoryToken(SocialAuth))
      .useValue({})
      .compile();

    expect(moduleRef.get(UsersService)).toBeInstanceOf(UsersService);
  });
});

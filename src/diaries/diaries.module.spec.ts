import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DiariesModule } from './diaries.module';
import { DiariesService } from './diaries.service';
import { Diary } from '../common/databases/postgre/entity/diary.entity';
import { User } from '../common/databases/postgre/entity/user.entity';
import { RedisConnection } from '../common/databases/redis/redisConnect';

// DiariesModule -> AuthModule이 RedisConnection을 선택적 생성자 인자로 요구하므로
// (AuthGuard, auth.module.spec.ts와 동일한 이유) 전역으로 하나 제공해준다.
@Global()
@Module({
  providers: [{ provide: RedisConnection, useValue: {} }],
  exports: [RedisConnection],
})
class MockGlobalRedisModule {}

describe('DiariesModule (DI graph)', () => {
  it('resolves DiariesService with its Diary repository and AuthModule dependency wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MockGlobalRedisModule, DiariesModule],
    })
      .overrideProvider(getRepositoryToken(Diary))
      .useValue({})
      .overrideProvider(getRepositoryToken(User))
      .useValue({})
      .compile();

    expect(moduleRef.get(DiariesService)).toBeInstanceOf(DiariesService);
  });
});

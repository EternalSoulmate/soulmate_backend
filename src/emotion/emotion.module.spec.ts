import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EmotionModule } from './emotion.module';
import { EmotionService } from './emotion.service';
import { Emotion } from '../common/databases/postgre/entity/emotion.entity';
import { User } from '../common/databases/postgre/entity/user.entity';
import { RedisConnection } from '../common/databases/redis/redisConnect';

// EmotionModule -> AuthModule이 RedisConnection을 선택적 생성자 인자로 요구하므로
// (AuthGuard, auth.module.spec.ts와 동일한 이유) 전역으로 하나 제공해준다.
@Global()
@Module({
  providers: [{ provide: RedisConnection, useValue: {} }],
  exports: [RedisConnection],
})
class MockGlobalRedisModule {}

describe('EmotionModule (DI graph)', () => {
  it('resolves EmotionService with its Emotion repository and AuthModule dependency wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MockGlobalRedisModule, EmotionModule],
    })
      .overrideProvider(getRepositoryToken(Emotion))
      .useValue({})
      .overrideProvider(getRepositoryToken(User))
      .useValue({})
      .compile();

    expect(moduleRef.get(EmotionService)).toBeInstanceOf(EmotionService);
  });
});

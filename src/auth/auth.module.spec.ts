import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuthModule } from './auth.module';
import { AuthService } from './auth.service';
import { AuthGuard } from './common/auth.guard';
import { User } from '../common/databases/postgre/entity/user.entity';
import { RedisConnection } from '../common/databases/redis/redisConnect';

// AuthGuard는 RedisConnection을 선택적(optional) 생성자 인자로 받지만, TypeScript의
// `?`는 Nest의 @Optional()과 다르다 — Nest DI는 여전히 타입 기준으로 주입을 시도하므로,
// 실제로는 DatabaseModule(@Global())이 제공하는 이 토큰이 테스트 트리에도 있어야 한다.
@Global()
@Module({
  providers: [{ provide: RedisConnection, useValue: {} }],
  exports: [RedisConnection],
})
class MockGlobalRedisModule {}

describe('AuthModule (DI graph)', () => {
  it('resolves AuthService, AuthGuard, and the IJwtService token', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MockGlobalRedisModule, AuthModule],
    })
      .overrideProvider(getRepositoryToken(User))
      .useValue({})
      .compile();

    expect(moduleRef.get(AuthService)).toBeInstanceOf(AuthService);
    expect(moduleRef.get(AuthGuard)).toBeInstanceOf(AuthGuard);
    expect(moduleRef.get('IJwtService')).toBeDefined();
    expect(moduleRef.get('IAuthRepository')).toBeDefined();
  });
});

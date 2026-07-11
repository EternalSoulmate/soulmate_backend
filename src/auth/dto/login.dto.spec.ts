import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from './login.dto';

describe('LoginDto', () => {
  // 회귀 테스트: email 로그인인데 password를 아예 안 보내면 서비스 레이어의
  // 검증 블록 자체를 건너뛰던 인증 우회 버그가 있었다. DTO 단계에서도
  // 이걸 막아야 ValidationPipe가 먼저 거부해준다.
  it('rejects an email-provider login with no password', async () => {
    const dto = plainToInstance(LoginDto, { provider: 'email', email: 'a@a.com' });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'password')).toBe(true);
  });

  it('rejects an email-provider login with an empty-string password', async () => {
    const dto = plainToInstance(LoginDto, { provider: 'email', email: 'a@a.com', password: '' });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'password')).toBe(true);
  });

  it('accepts an email-provider login with a password', async () => {
    const dto = plainToInstance(LoginDto, { provider: 'email', email: 'a@a.com', password: 'secret123' });

    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
  });

  it('does not require a password for social providers', async () => {
    const dto = plainToInstance(LoginDto, { provider: 'kakao', code: 'auth-code' });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'password')).toBe(false);
  });
});

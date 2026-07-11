import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { EmailModule } from './email.module';
import { EmailService } from './email.service';
import emailConfig from './email.config';

describe('EmailModule (DI graph)', () => {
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

  it('resolves EmailService with its ConfigModule dependency wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ load: [emailConfig], isGlobal: true }), EmailModule],
    }).compile();

    expect(moduleRef.get(EmailService)).toBeInstanceOf(EmailService);
  });
});

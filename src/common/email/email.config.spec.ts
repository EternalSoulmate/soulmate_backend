import emailConfig from './email.config';

describe('emailConfig', () => {
  const originalUser = process.env.EMAIL_USER;
  const originalPassword = process.env.EMAIL_PASSWORD;
  const originalService = process.env.EMAIL_SERVICE;

  afterEach(() => {
    process.env.EMAIL_USER = originalUser;
    process.env.EMAIL_PASSWORD = originalPassword;
    process.env.EMAIL_SERVICE = originalService;
  });

  it('throws when EMAIL_USER is missing', () => {
    delete process.env.EMAIL_USER;
    process.env.EMAIL_PASSWORD = 'pw';

    expect(() => emailConfig()).toThrow('Missing required environment variables');
  });

  it('throws when EMAIL_PASSWORD is missing', () => {
    process.env.EMAIL_USER = 'user@example.com';
    delete process.env.EMAIL_PASSWORD;

    expect(() => emailConfig()).toThrow('Missing required environment variables');
  });

  it('builds the EMAIL config with FROM defaulted to USER and SERVICE defaulted to gmail', () => {
    process.env.EMAIL_USER = 'user@example.com';
    process.env.EMAIL_PASSWORD = 'pw';
    delete process.env.EMAIL_SERVICE;

    expect(emailConfig()).toEqual({
      EMAIL: { USER: 'user@example.com', PASS: 'pw', FROM: 'user@example.com', SERVICE: 'gmail' },
    });
  });

  it('respects an explicit EMAIL_SERVICE override', () => {
    process.env.EMAIL_USER = 'user@example.com';
    process.env.EMAIL_PASSWORD = 'pw';
    process.env.EMAIL_SERVICE = 'outlook';

    expect(emailConfig().EMAIL.SERVICE).toBe('outlook');
  });
});

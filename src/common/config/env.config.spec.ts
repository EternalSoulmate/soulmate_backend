import envConfig from './env.config';

describe('envConfig', () => {
  const REQUIRED_VARS = [
    'DB_HOST',
    'DB_USERNAME',
    'DB_PASSWORD',
    'DB_NAME',
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_S3_BUCKET_NAME',
    'S3_BUCKET_NAME',
    'GOOGLE_CLOUD_PROJECT_ID',
    'GOOGLE_CLOUD_KEYFILE_PATH',
    'EMAIL_USER',
    'EMAIL_PASSWORD',
    'JWT_SECRET',
    'JWT_REFRESH_SECRET',
    'AI_API_GATEWAY_URL',
    'HMAC_SECRET_KEY',
    'ENCRYPTION_KEY',
  ];

  const originalEnv = { ...process.env };

  function setAllRequiredVars() {
    REQUIRED_VARS.forEach((key, i) => {
      process.env[key] = `value-${i}`;
    });
  }

  beforeEach(() => {
    process.env = { ...originalEnv };
    setAllRequiredVars();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('builds the config object when every required var is present', () => {
    const config = envConfig();

    expect(config.DB_HOST).toBe('value-0');
    expect(config.JWT_SECRET).toBe('value-12');
  });

  it('throws listing every missing required var when some are absent', () => {
    delete process.env.DB_HOST;
    delete process.env.JWT_SECRET;

    expect(() => envConfig()).toThrow(/DB_HOST/);
    expect(() => envConfig()).toThrow(/JWT_SECRET/);
  });

  it('falls back to sensible defaults for optional vars', () => {
    delete process.env.NODE_ENV;
    delete process.env.PORT;
    delete process.env.REDIS_HOST;

    const config = envConfig();

    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(3000);
    expect(config.REDIS_HOST).toBe('localhost');
  });

  it('parses numeric env vars via getIntEnv instead of leaving them as strings', () => {
    process.env.DB_PORT = '6543';

    const config = envConfig();

    expect(config.DB_PORT).toBe(6543);
    expect(typeof config.DB_PORT).toBe('number');
  });
});

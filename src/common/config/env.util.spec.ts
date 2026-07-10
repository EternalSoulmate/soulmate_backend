import { getIntEnv, getFloatEnv } from './env.util';

describe('getIntEnv', () => {
  const key = 'TEST_INT_ENV_VAR';

  afterEach(() => {
    delete process.env[key];
  });

  it('returns the default when the variable is not set', () => {
    expect(getIntEnv(key, 42)).toBe(42);
  });

  it('parses a valid integer string', () => {
    process.env[key] = '123';
    expect(getIntEnv(key, 42)).toBe(123);
  });

  it('falls back to the default for a non-numeric value', () => {
    process.env[key] = 'not-a-number';
    expect(getIntEnv(key, 42)).toBe(42);
  });

  it('truncates a float string to an integer', () => {
    process.env[key] = '10.9';
    expect(getIntEnv(key, 0)).toBe(10);
  });
});

describe('getFloatEnv', () => {
  const key = 'TEST_FLOAT_ENV_VAR';

  afterEach(() => {
    delete process.env[key];
  });

  it('returns the default when the variable is not set', () => {
    expect(getFloatEnv(key, 0.8)).toBe(0.8);
  });

  it('parses a valid float string', () => {
    process.env[key] = '0.42';
    expect(getFloatEnv(key, 0.8)).toBe(0.42);
  });

  it('falls back to the default for a non-numeric value', () => {
    process.env[key] = 'nope';
    expect(getFloatEnv(key, 0.8)).toBe(0.8);
  });
});

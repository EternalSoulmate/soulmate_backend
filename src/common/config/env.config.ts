import { registerAs } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { getIntEnv } from './env.util';

const logger = new Logger('EnvConfig');

const REQUIRED_ENV_VARS = [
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
] as const;

function getRequiredEnv(name: (typeof REQUIRED_ENV_VARS)[number]): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export default registerAs('env', () => {
  const missingVars = REQUIRED_ENV_VARS.filter((varName) => !process.env[varName]);

  if (missingVars.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missingVars.join(', ')}`,
    );
  }

  const env = {
    NODE_ENV: process.env.NODE_ENV || 'development',
    PORT: getIntEnv('PORT', 3000),
    TZ: process.env.TZ || 'Asia/Seoul',

    // Database
    DB_HOST: getRequiredEnv('DB_HOST'),
    DB_PORT: getIntEnv('DB_PORT', 5432),
    DB_USERNAME: getRequiredEnv('DB_USERNAME'),
    DB_PASSWORD: getRequiredEnv('DB_PASSWORD'),
    DB_NAME: getRequiredEnv('DB_NAME'),
    DB_POOL_SIZE: getIntEnv('DB_POOL_SIZE', 20),
    DB_POOL_MAX: getIntEnv('DB_POOL_MAX', 50),
    DB_POOL_MIN: getIntEnv('DB_POOL_MIN', 5),
    DB_IDLE_TIMEOUT: getIntEnv('DB_IDLE_TIMEOUT', 30000),
    DB_CONNECTION_TIMEOUT: getIntEnv('DB_CONNECTION_TIMEOUT', 10000),

    // Redis
    REDIS_HOST: process.env.REDIS_HOST || 'localhost',
    REDIS_PORT: getIntEnv('REDIS_PORT', 6379),
    REDIS_PASSWORD: process.env.REDIS_PASSWORD || '',
    REDIS_PREFIX: process.env.REDIS_PREFIX || 'soulmate:',
    REDIS_LOCAL_PORT: getIntEnv('REDIS_LOCAL_PORT', 6380),

    // AWS S3
    AWS_REGION: process.env.AWS_REGION || 'ap-northeast-2',
    AWS_ACCESS_KEY_ID: getRequiredEnv('AWS_ACCESS_KEY_ID'),
    AWS_SECRET_ACCESS_KEY: getRequiredEnv('AWS_SECRET_ACCESS_KEY'),
    AWS_S3_BUCKET_NAME: getRequiredEnv('AWS_S3_BUCKET_NAME'),
    S3_BUCKET_NAME: getRequiredEnv('S3_BUCKET_NAME'),

    // Google Cloud
    GOOGLE_CLOUD_PROJECT_ID: getRequiredEnv('GOOGLE_CLOUD_PROJECT_ID'),
    GOOGLE_CLOUD_KEYFILE_PATH: getRequiredEnv('GOOGLE_CLOUD_KEYFILE_PATH'),

    // Email
    EMAIL_USER: getRequiredEnv('EMAIL_USER'),
    EMAIL_PASSWORD: getRequiredEnv('EMAIL_PASSWORD'),
    EMAIL_SERVICE: process.env.EMAIL_SERVICE || 'gmail',

    // JWT
    JWT_SECRET: getRequiredEnv('JWT_SECRET'),
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '1h',
    JWT_REFRESH_SECRET: getRequiredEnv('JWT_REFRESH_SECRET'),
    JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
    JWT_SALT: getIntEnv('JWT_SALT', 10),

    // CORS
    CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001',

    // Video Processing
    VIDEO_SEGMENT_UPLOAD_INTERVAL_MS: getIntEnv('VIDEO_SEGMENT_UPLOAD_INTERVAL_MS', 5000),
    VIDEO_FRAME_BUFFER_SIZE: getIntEnv('VIDEO_FRAME_BUFFER_SIZE', 300),
    MAX_CONCURRENT_SESSIONS: getIntEnv('MAX_CONCURRENT_SESSIONS', 50),
    MAX_REQUESTS_PER_SECOND: getIntEnv('MAX_REQUESTS_PER_SECOND', 500),

    // Security
    HMAC_SECRET_KEY: getRequiredEnv('HMAC_SECRET_KEY'),
    ENCRYPTION_KEY: getRequiredEnv('ENCRYPTION_KEY'),

    // AI
    AI_API_GATEWAY_URL: getRequiredEnv('AI_API_GATEWAY_URL'),
  };

  logger.log('Environment variables validated successfully');

  return env;
});

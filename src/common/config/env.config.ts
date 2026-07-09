import { registerAs } from '@nestjs/config';
import { Logger } from '@nestjs/common';

const logger = new Logger('EnvConfig');

export default registerAs('env', () => {
  const requiredEnvVars = [
    'DB_HOST',
    'DB_USERNAME',
    'DB_PASSWORD',
    'DB_DATABASE',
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

  const missingVars = requiredEnvVars.filter(
    (varName) => !process.env[varName],
  );

  if (missingVars.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missingVars.join(', ')}`,
    );
  }

  const env = {
    NODE_ENV: process.env.NODE_ENV || 'development',
    PORT: parseInt(process.env.PORT) || 3000,
    TZ: process.env.TZ || 'Asia/Seoul',
    
    // Database
    DB_HOST: process.env.DB_HOST,
    DB_PORT: parseInt(process.env.DB_PORT) || 5432,
    DB_USERNAME: process.env.DB_USERNAME,
    DB_PASSWORD: process.env.DB_PASSWORD,
    DB_DATABASE: process.env.DB_DATABASE,
    DB_POOL_SIZE: parseInt(process.env.DB_POOL_SIZE) || 20,
    DB_POOL_MAX: parseInt(process.env.DB_POOL_MAX) || 50,
    DB_POOL_MIN: parseInt(process.env.DB_POOL_MIN) || 5,
    DB_IDLE_TIMEOUT: parseInt(process.env.DB_IDLE_TIMEOUT) || 30000,
    DB_CONNECTION_TIMEOUT: parseInt(process.env.DB_CONNECTION_TIMEOUT) || 10000,
    
    // Redis
    REDIS_HOST: process.env.REDIS_HOST || 'localhost',
    REDIS_PORT: parseInt(process.env.REDIS_PORT) || 6379,
    REDIS_PASSWORD: process.env.REDIS_PASSWORD || '',
    REDIS_PREFIX: process.env.REDIS_PREFIX || 'soulmate:',
    REDIS_LOCAL_PORT: parseInt(process.env.REDIS_LOCAL_PORT) || 6380,
    
    // AWS S3
    AWS_REGION: process.env.AWS_REGION || 'ap-northeast-2',
    AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
    AWS_S3_BUCKET_NAME: process.env.AWS_S3_BUCKET_NAME,
    S3_BUCKET_NAME: process.env.S3_BUCKET_NAME,
    
    // Google Cloud
    GOOGLE_CLOUD_PROJECT_ID: process.env.GOOGLE_CLOUD_PROJECT_ID,
    GOOGLE_CLOUD_KEYFILE_PATH: process.env.GOOGLE_CLOUD_KEYFILE_PATH,
    
    // Email
    EMAIL_USER: process.env.EMAIL_USER,
    EMAIL_PASSWORD: process.env.EMAIL_PASSWORD,
    EMAIL_SERVICE: process.env.EMAIL_SERVICE || 'gmail',
    
    // JWT
    JWT_SECRET: process.env.JWT_SECRET,
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '1h',
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
    JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
    JWT_SALT: parseInt(process.env.JWT_SALT) || 10,
    
    // CORS
    CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001',
    
    // Video Processing
    VIDEO_SEGMENT_UPLOAD_INTERVAL_MS: parseInt(process.env.VIDEO_SEGMENT_UPLOAD_INTERVAL_MS) || 5000,
    VIDEO_FRAME_BUFFER_SIZE: parseInt(process.env.VIDEO_FRAME_BUFFER_SIZE) || 300,
    MAX_CONCURRENT_SESSIONS: parseInt(process.env.MAX_CONCURRENT_SESSIONS) || 50,
    MAX_REQUESTS_PER_SECOND: parseInt(process.env.MAX_REQUESTS_PER_SECOND) || 500,
    
    // Security
    HMAC_SECRET_KEY: process.env.HMAC_SECRET_KEY,
    ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
    
    // AI
    AI_API_GATEWAY_URL: process.env.AI_API_GATEWAY_URL,
  };

  logger.log('Environment variables validated successfully');

  return env;
});

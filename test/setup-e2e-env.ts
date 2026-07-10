// postgre.config.ts 등 일부 설정 모듈이 import 시점에 process.env를 읽어 고정시키기 때문에,
// 테스트 파일의 import 문이 평가되기 전에(=setupFiles 단계에서) 미리 env를 세팅해야 한다.
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.DB_PORT || '15432';
process.env.DB_USERNAME = process.env.DB_USERNAME || 'test';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test';
process.env.DB_NAME = process.env.DB_NAME || 'soulmate_test';
process.env.REDIS_HOST = process.env.REDIS_HOST || '127.0.0.1';
process.env.REDIS_PORT = process.env.REDIS_PORT || '16379';
process.env.REDIS_PASSWORD = process.env.REDIS_PASSWORD || '';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e-test-jwt-secret-32-characters!!';
process.env.AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID || 'dummy';
process.env.AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY || 'dummy';

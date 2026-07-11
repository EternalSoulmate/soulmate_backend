import { PutObjectCommand, S3Client, S3ClientConfig } from '@aws-sdk/client-s3';
import { DatabaseConnection } from '../database.interface';
import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';

type S3Config = S3ClientConfig;

// S3Client 자체는 AWS_REGION이 없으면 이 기본값으로 폴백하는데, URL을 직접 문자열로
// 조립하는 곳들(여기 + video-s3.service.ts)이 폴백 없이 process.env.AWS_REGION만
// 그대로 꽂아 넣어서, 환경변수가 비어있으면 업로드는 성공해도 반환/저장되는 URL이
// `https://bucket.s3.undefined.amazonaws.com/...`처럼 깨진 링크가 되는 불일치가 있었다.
export const DEFAULT_AWS_REGION = 'ap-northeast-2';

const ALLOWED_IMAGE_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

@Injectable()
export class S3Connection implements DatabaseConnection<S3Client>, OnModuleInit, OnModuleDestroy {
  private connection: S3Client | null = null;

  private readonly config: S3Config;

  private readonly logger = new Logger(S3Connection.name);

  constructor() {
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;

    if (!accessKeyId || !secretAccessKey) {
      throw new Error(
        'Missing required environment variables: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY',
      );
    }

    this.config = {
      region: process.env.AWS_REGION || DEFAULT_AWS_REGION,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    };
  }

  async onModuleInit(): Promise<void> {
    await this.connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.disconnect();
  }

  async connect(): Promise<void> {
    if (!this.connection) {
      this.connection = new S3Client(this.config);
      this.logger.log('S3 client initialized');
    }
  }

  async disconnect(): Promise<void> {
    if (this.connection) {
      this.connection.destroy();
      this.connection = null;
      this.logger.log('S3 client disconnected');
    }
  }

  getConnection(): S3Client {
    if (!this.connection) {
      this.connection = new S3Client(this.config);
    }
    return this.connection;
  }

  getS3Config(): S3Config {
    return this.config;
  }

  async saveUserImage(userImage: Express.Multer.File): Promise<string> {
    const bucketName =
      process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME;
    if (!bucketName) {
      throw new Error(
        'S3 bucket is not configured. Set AWS_S3_BUCKET_NAME or S3_BUCKET_NAME.',
      );
    }

    // 컨트롤러의 Multer fileFilter가 이미 이미지 mimetype만 통과시키지만,
    // 이 메서드가 다른 경로에서도 재사용될 수 있으므로 여기서도 한 번 더 검증한다
    // (심층 방어). 클라이언트가 보낸 originalname을 S3 키에 그대로 쓰면 URL을
    // 깨뜨리는 문자나 예상 밖의 값이 섞일 수 있어, 검증된 확장자 + 랜덤 키로 대체한다.
    const extension = ALLOWED_IMAGE_MIME_TYPES[userImage.mimetype];
    if (!extension) {
      throw new BadRequestException('허용되지 않는 이미지 형식입니다.');
    }

    if (!this.connection) {
      await this.connect();
    }

    const key = `users/${Date.now()}-${randomUUID()}.${extension}`;

    await this.getConnection().send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        Body: userImage.buffer,
        ContentType: userImage.mimetype,
      }),
    );

    const imageUrl = `https://${bucketName}.s3.${process.env.AWS_REGION || DEFAULT_AWS_REGION}.amazonaws.com/${key}`;

    return imageUrl;
  }
}

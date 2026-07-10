import { PutObjectCommand, S3Client, S3ClientConfig } from '@aws-sdk/client-s3';
import { DatabaseConnection } from '../database.interface';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

type S3Config = S3ClientConfig;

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
      region: process.env.AWS_REGION || 'ap-northeast-2',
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

    if (!this.connection) {
      await this.connect();
    }

    const key = `users/${Date.now()}-${userImage.originalname}`;

    await this.getConnection().send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        Body: userImage.buffer,
        ContentType: userImage.mimetype,
      }),
    );

    const imageUrl = `https://${bucketName}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;

    return imageUrl;
  }
}

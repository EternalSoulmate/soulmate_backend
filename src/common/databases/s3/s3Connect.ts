import { S3Client, S3ClientConfig } from '@aws-sdk/client-s3';
import { DatabaseConnection } from '../database.interface';

type S3Config = S3ClientConfig;

export class S3Connection implements DatabaseConnection<S3Client> {
  private connection: S3Client;
  private readonly config: S3Config;

  constructor() {
    this.config = {
      region: process.env.AWS_REGION,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      },
    };
  }

  async connect(): Promise<void> {
    this.connection = new S3Client(this.config);
    await this.connection.config.credentials();
  }

  async disconnect(): Promise<void> {
    await this.connection?.destroy();
  }

  getConnection(): S3Client {
    return this.connection;
  }

  getS3Config(): S3Config {
    return this.config;
  }
}

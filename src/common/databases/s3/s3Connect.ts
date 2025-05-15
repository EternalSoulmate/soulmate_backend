import { PutObjectCommand, S3Client, S3ClientConfig } from "@aws-sdk/client-s3";
import { DatabaseConnection } from "../database.interface";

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
    this.connection = new S3Client(this.config); // s3와 통신 인스턴스를 생성
    await this.connection.config.credentials(); // 자격이 되는지 증명, 로드 함
  }

  async disconnect(): Promise<void> {
    // s3는 stateless이고 연결을 끊지 않아도 되기 때문에 굳이 함수를 사용하지 않아도 됨
    await this.connection.destroy();
  } // test, 긴 연결 이후에 cleanup 용도로 사용

  async saveToS3(
    file: Express.Multer.File,
    keyDirName: string
  ): Promise<string> {
    const key = `${keyDirName}/${Date.now()}-${file.originalname}`;

    await this.connection.send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET_NAME,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
      })
    );

    const imageUrl = `https://${process.env.S3_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;

    return imageUrl;
  }
  async saveUserImage(userImage: Express.Multer.File): Promise<string> {
    return this.saveToS3(userImage, "users");
  }
  async saveDiaryImage(diaryImage: Express.Multer.File): Promise<string> {
    return this.saveToS3(diaryImage, "diary");
  }

  async saveVideo(video: Express.Multer.File): Promise<string> {
    return this.saveToS3(video, "videos");
  }

  async getS3FileUrl(key: string): Promise<string> {
    return `https://${process.env.S3_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;
  }

  async getUserImageUrl(key: string): Promise<string> {
    return this.getS3FileUrl(`users/${key}`);
  }

  async getDiaryImageUrl(key: string): Promise<string> {
    return this.getS3FileUrl(`diary/${key}`);
  }

  async getVideoUrl(key: string): Promise<string> {
    return this.getS3FileUrl(`videos/${key}`);
  }
}

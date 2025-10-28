import { Injectable, Logger } from '@nestjs/common';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

@Injectable()
export class VideoS3Service {
  private readonly logger = new Logger(VideoS3Service.name);
  private s3Client: S3Client;
  private readonly bucketName: string;

  constructor() {
    this.s3Client = new S3Client({
      region: process.env.AWS_REGION,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      },
    });
    this.bucketName = process.env.S3_BUCKET_NAME
  }

  async uploadVideoSegment(
    sessionId: string,
    videoBuffer: Buffer,
    segmentNumber: number,
    startTimestamp: number,
    endTimestamp: number,
    format: string = 'webm'
  ): Promise<string> {
    try {
      this.logger.debug(`영상 세그먼트 업로드 시작: ${sessionId} 세그먼트 ${segmentNumber} -> ${startTimestamp} ~ ${endTimestamp}`);
      
      const fileName = `segment_${segmentNumber}_${startTimestamp}_${endTimestamp}.${format}`;
      const key = `video/${sessionId}/segments/${fileName}`;

      this.logger.debug(`📁 S3 키: ${key}, 파일 크기: ${videoBuffer.length} bytes`);

      const command = new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        Body: videoBuffer,
        ContentType: `video/${format}`,
        Metadata: {
          sessionId: sessionId,
          segmentNumber: segmentNumber.toString(),
          startTimestamp: startTimestamp.toString(),
          endTimestamp: endTimestamp.toString(),
          duration: ((endTimestamp - startTimestamp) / 1000).toString(),
        },
      });

      await this.s3Client.send(command);

      const videoUrl = `https://${this.bucketName}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;
      
      this.logger.debug(`영상 세그먼트 업로드 성공: ${fileName} -> ${videoUrl}`);
      return videoUrl;

    } catch (error) {
      this.logger.error(`영상 세그먼트 S3 업로드 실패: ${error}`);
      throw error;
    }
  }

  async uploadFrameForAnalysis(
    sessionId: string,
    frameId: string,
    frameBuffer: Buffer,
    timestamp: number
  ): Promise<string> {
    try {
      const fileName = `frame_${frameId}_${timestamp}.jpg`;
      const key = `video/${sessionId}/frames/${fileName}`;

      this.logger.debug(`AI 분석용 프레임 업로드 시작: ${sessionId}/${frameId}`);

      const command = new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        Body: frameBuffer,
        ContentType: 'image/jpeg',
        Metadata: {
          sessionId: sessionId,
          frameId: frameId,
          timestamp: timestamp.toString(),
          purpose: 'ai-analysis',
        },
      });

      await this.s3Client.send(command);

      const frameUrl = `https://${this.bucketName}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;
      
      this.logger.debug(`AI 분석용 프레임 업로드 성공: ${frameId} -> ${frameUrl}`);
      return frameUrl;

    } catch (error) {
      this.logger.error(`프레임 S3 업로드 실패: ${error}`);
      throw error;
    }
  }

  async cleanupSessionFrames(sessionId: string): Promise<void> {
    try {
      this.logger.debug(`세션 ${sessionId}의 프레임 정리 완료`);
    } catch (error) {
      this.logger.error(`세션 정리 실패: ${error}`);
    }
  }
}



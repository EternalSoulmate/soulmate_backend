import { Injectable, Logger, Inject } from '@nestjs/common';
import { PutObjectCommand, S3Client, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { S3Connection } from './s3Connect';

@Injectable()
export class VideoS3Service {
  private readonly logger = new Logger(VideoS3Service.name);

  private readonly bucketName: string;

  constructor(
    @Inject(S3Connection) private readonly s3Connection: S3Connection,
  ) {
    const bucketName = process.env.S3_BUCKET_NAME;
    if (!bucketName) {
      throw new Error('Missing required environment variable: S3_BUCKET_NAME');
    }
    this.bucketName = bucketName;
  }

  private get s3Client(): S3Client {
    return this.s3Connection.getConnection();
  }

  async uploadVideoSegment(
    sessionId: string,
    videoBuffer: Buffer,
    segmentNumber: number,
    startTimestamp: number,
    endTimestamp: number,
    format: string = 'webm',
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
    timestamp: number,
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
      this.logger.log(`Starting cleanup for session ${sessionId}`);
      
      // Delete video segments
      await this.deleteSessionObjects(sessionId, 'segments');
      
      // Delete frames
      await this.deleteSessionObjects(sessionId, 'frames');
      
      this.logger.log(`Session cleanup completed for ${sessionId}`);
    } catch (error) {
      this.logger.error(`Session cleanup failed for ${sessionId}: ${error}`);
      throw error;
    }
  }

  private async deleteSessionObjects(sessionId: string, objectType: 'segments' | 'frames'): Promise<void> {
    const prefix = `video/${sessionId}/${objectType}/`;
    
    try {
      const listCommand = new ListObjectsV2Command({
        Bucket: this.bucketName,
        Prefix: prefix,
      });

      const response = await this.s3Client.send(listCommand);
      
      if (response.Contents && response.Contents.length > 0) {
        const deleteKeys = response.Contents.map(obj => ({ Key: obj.Key }));
        
        if (deleteKeys.length > 0) {
          const deleteCommand = new DeleteObjectsCommand({
            Bucket: this.bucketName,
            Delete: {
              Objects: deleteKeys,
              Quiet: false,
            },
          });
          
          const deleteResponse = await this.s3Client.send(deleteCommand);
          this.logger.debug(`Deleted ${deleteKeys.length} ${objectType} for session ${sessionId}`);
          
          if (deleteResponse.Errors && deleteResponse.Errors.length > 0) {
            this.logger.warn(`Some objects failed to delete: ${JSON.stringify(deleteResponse.Errors)}`);
          }
        }
      } else {
        this.logger.debug(`No ${objectType} found for session ${sessionId}`);
      }
    } catch (error) {
      this.logger.error(`Failed to delete ${objectType} for session ${sessionId}: ${error}`);
      throw error;
    }
  }
}



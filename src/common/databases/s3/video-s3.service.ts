import { Injectable, Logger, Inject } from '@nestjs/common';
import { PutObjectCommand, S3Client, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { S3Connection, DEFAULT_AWS_REGION } from './s3Connect';
import { CryptoService } from '../../security/crypto.service';

@Injectable()
export class VideoS3Service {
  private readonly logger = new Logger(VideoS3Service.name);

  private readonly bucketName: string;

  constructor(
    @Inject(S3Connection) private readonly s3Connection: S3Connection,
    private readonly cryptoService: CryptoService,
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

      // 얼굴이 담긴 원본 영상을 평문으로 S3에 두지 않도록, 업로드 전 AES-256-GCM으로
      // 암호화한다. 이 영상 세그먼트는 사용자에게 재생 URL로 노출되지 않고
      // Lambda 감정분석 job에서만 s3://.. 로 내려받아 쓰므로(video.service.ts의
      // callLambdaForAnalysisSegment), 복호화는 Lambda 쪽에서 iv/authTag 메타데이터로 수행한다.
      const { encrypted, iv, authTag } = this.cryptoService.encryptBuffer(videoBuffer);

      this.logger.debug(`📁 S3 키: ${key}, 파일 크기(암호화 전): ${videoBuffer.length} bytes`);

      const command = new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        Body: encrypted,
        ContentType: 'application/octet-stream',
        // AWS SDK가 업로드 전 클라이언트 쪽에서 체크섬을 계산해 같이 보내고,
        // S3가 서버에서 받은 바이트로 직접 재계산해서 비교한다 — 안 맞으면
        // 업로드 자체가 실패한다. 전송 중 손상을 우리가 따로 해시 대조 코드를
        // 짜지 않고도 S3가 잡아주는 표준적인 방법.
        ChecksumAlgorithm: 'SHA256',
        Metadata: {
          sessionId: sessionId,
          segmentNumber: segmentNumber.toString(),
          startTimestamp: startTimestamp.toString(),
          endTimestamp: endTimestamp.toString(),
          duration: ((endTimestamp - startTimestamp) / 1000).toString(),
          encrypted: 'aes-256-gcm',
          iv,
          authtag: authTag,
        },
      });

      await this.s3Client.send(command);

      const videoUrl = `https://${this.bucketName}.s3.${process.env.AWS_REGION || DEFAULT_AWS_REGION}.amazonaws.com/${key}`;
      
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

      const { encrypted, iv, authTag } = this.cryptoService.encryptBuffer(frameBuffer);

      const command = new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        Body: encrypted,
        ContentType: 'application/octet-stream',
        ChecksumAlgorithm: 'SHA256',
        Metadata: {
          sessionId: sessionId,
          frameId: frameId,
          timestamp: timestamp.toString(),
          purpose: 'ai-analysis',
          encrypted: 'aes-256-gcm',
          iv,
          authtag: authTag,
        },
      });

      await this.s3Client.send(command);

      const frameUrl = `https://${this.bucketName}.s3.${process.env.AWS_REGION || DEFAULT_AWS_REGION}.amazonaws.com/${key}`;
      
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
      // ListObjectsV2는 한 번에 최대 1000개까지만 반환한다. 화상통화 세션은
      // 초 단위로 프레임을 계속 업로드하므로 세션당 객체 수가 쉽게 1000개를
      // 넘을 수 있어, IsTruncated/ContinuationToken으로 전체를 순회해야
      // 나머지가 S3에 orphan으로 영구히 남는 걸 막을 수 있다.
      const allKeys: { Key: string }[] = [];
      let continuationToken: string | undefined;

      do {
        const listCommand = new ListObjectsV2Command({
          Bucket: this.bucketName,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        });

        const response = await this.s3Client.send(listCommand);
        if (response.Contents) {
          for (const obj of response.Contents) {
            if (obj.Key) {
              allKeys.push({ Key: obj.Key });
            }
          }
        }
        continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
      } while (continuationToken);

      if (allKeys.length === 0) {
        this.logger.debug(`No ${objectType} found for session ${sessionId}`);
        return;
      }

      // DeleteObjectsCommand도 한 번에 최대 1000개까지만 처리하므로 배치로 나눠서 삭제한다.
      const BATCH_SIZE = 1000;
      let deletedCount = 0;
      for (let i = 0; i < allKeys.length; i += BATCH_SIZE) {
        const batch = allKeys.slice(i, i + BATCH_SIZE);
        const deleteCommand = new DeleteObjectsCommand({
          Bucket: this.bucketName,
          Delete: {
            Objects: batch,
            Quiet: false,
          },
        });

        const deleteResponse = await this.s3Client.send(deleteCommand);
        deletedCount += batch.length;

        if (deleteResponse.Errors && deleteResponse.Errors.length > 0) {
          this.logger.warn(`Some objects failed to delete: ${JSON.stringify(deleteResponse.Errors)}`);
        }
      }

      this.logger.debug(`Deleted ${deletedCount} ${objectType} for session ${sessionId}`);
    } catch (error) {
      this.logger.error(`Failed to delete ${objectType} for session ${sessionId}: ${error}`);
      throw error;
    }
  }
}



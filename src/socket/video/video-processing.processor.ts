import { Process, Processor } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import { VideoService } from './video.service';

const execAsync = promisify(exec);

@Processor('video-processing')
export class VideoProcessingProcessor {
  private readonly logger = new Logger(VideoProcessingProcessor.name);

  constructor(
    private readonly videoS3Service: VideoS3Service,
    private readonly videoService: VideoService,
  ) {}

  @Process('merge-video')
  async handleVideoMerge(job: Job) {
    const { sessionId, frames, segmentNumber, startTimestamp, endTimestamp } = job.data;
    
    if (frames.length === 0) {
      throw new Error('병합할 프레임이 없습니다');
    }

    const tempDir = `/tmp/video-frames-${Date.now()}`;
    const outputPath = `/tmp/output-${Date.now()}.mp4`;

    try {
      // 기존 임시 디렉토리 및 파일 정리 (시작 시)
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
      if (fs.existsSync(outputPath)) {
        fs.unlinkSync(outputPath);
      }

      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }

      for (let i = 0; i < frames.length; i++) {
        const framePath = path.join(tempDir, `frame_${i.toString().padStart(4, '0')}.jpg`);
        const frameBuffer = Buffer.from(frames[i].frameBuffer, 'base64');
        fs.writeFileSync(framePath, frameBuffer);
      }

      const ffmpegCommand = [
        'ffmpeg',
        '-y', // 덮어쓰기
        '-r 10', // 10fps (초당 10프레임)
        `-i ${tempDir}/frame_%04d.jpg`, // 입력 파일 패턴
        '-c:v libx264', // H.264 코덱
        '-pix_fmt yuv420p', // 픽셀 포맷
        '-movflags +faststart', // 웹 최적화
        '-b:v 1500k', // 비디오 비트레이트
        '-crf 23', // 품질
        '-preset superfast', // 인코딩 속도 프리셋
        outputPath // 출력 파일
      ].join(' ');
      const { stdout, stderr } = await execAsync(ffmpegCommand);
      
      if (stderr) {
        this.logger.error(`FFmpeg stderr: ${stderr}`);
      }

      if (!fs.existsSync(outputPath)) {
        throw new Error('FFmpeg로 영상 파일이 생성되지 않았습니다');
      }

      const videoBuffer = fs.readFileSync(outputPath);

      const videoUrl = await this.videoS3Service.uploadVideoSegment(
        sessionId,
        videoBuffer,
        segmentNumber,
        startTimestamp,
        endTimestamp,
        'mp4'
      );

      const aiResponse = await this.videoService.processVideoSegmentWithAI(
        sessionId,
        videoUrl,
        segmentNumber,
        startTimestamp,
        endTimestamp
      );
      this.logger.debug(`[VideoProcessingProcessor] AI Response: ${JSON.stringify(aiResponse)}`);
      
      if (aiResponse && aiResponse.emotions && aiResponse.emotions.length > 0) {
        this.logger.debug(`[VideoProcessingProcessor] AI Response Emotions: ${JSON.stringify(aiResponse.emotions)}`);
        await this.videoService.generateRealtimeDiaryFromEmotion(sessionId, aiResponse.emotions);
      }
      
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true });
      }
      if (fs.existsSync(outputPath)) {
        fs.unlinkSync(outputPath);
      }
      const webmOutputPath = outputPath.replace('.mp4', '.webm');
      if (fs.existsSync(webmOutputPath)) {
        fs.unlinkSync(webmOutputPath);
      }

      return { success: true, videoUrl };

    } catch (error) {
      this.logger.error(`❌ FFmpeg 영상 병합 실패: ${error}`);
      
      try {
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true });
        }
        if (fs.existsSync(outputPath)) {
          fs.unlinkSync(outputPath);
        }
        const webmOutputPath = outputPath.replace('.mp4', '.webm');
        if (fs.existsSync(webmOutputPath)) {
          fs.unlinkSync(webmOutputPath);
        }
      } catch (cleanupError) {
        this.logger.error(`임시 파일 정리 실패: ${cleanupError}`);
      }
      
      throw error;
    }
  }
}

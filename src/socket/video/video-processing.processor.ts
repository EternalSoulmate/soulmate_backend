import { Process, Processor } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';

const execAsync = promisify(exec);

@Processor('video-processing')
export class VideoProcessingProcessor {
  private readonly logger = new Logger(VideoProcessingProcessor.name);

  constructor(private readonly videoS3Service: VideoS3Service) {}

  @Process('merge-video')
  async handleVideoMerge(job: Job) {
    const { sessionId, frames, segmentNumber, startTimestamp, endTimestamp } = job.data;
    
    this.logger.log(`🎬 [Queue] FFmpeg로 ${frames.length}개 프레임을 영상으로 병합 시작... (세션: ${sessionId}, 세그먼트: ${segmentNumber})`);
    
    if (frames.length === 0) {
      throw new Error('병합할 프레임이 없습니다');
    }

    const tempDir = `/tmp/video-frames-${Date.now()}`;
    const outputPath = `/tmp/output-${Date.now()}.mp4`;

    try {
      // 임시 디렉토리 생성
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }

      this.logger.log(`📁 [Queue] 임시 디렉토리 생성: ${tempDir}`);

      // Base64 문자열을 다시 Buffer로 변환하여 파일로 저장
      for (let i = 0; i < frames.length; i++) {
        const framePath = path.join(tempDir, `frame_${i.toString().padStart(4, '0')}.jpg`);
        const frameBuffer = Buffer.from(frames[i].frameBuffer, 'base64'); // Base64 -> Buffer
        fs.writeFileSync(framePath, frameBuffer);
      }

      this.logger.log(`💾 [Queue] ${frames.length}개 프레임 파일 저장 완료`);

      // FFmpeg 명령어로 영상 생성
      const ffmpegCommand = [
        'ffmpeg',
        '-y', // 덮어쓰기
        '-r 10', // 10fps
        `-i ${tempDir}/frame_%04d.jpg`, // 입력 파일 패턴
        '-c:v libx264', // H.264 코덱
        '-pix_fmt yuv420p', // 픽셀 포맷
        '-movflags +faststart', // 웹 최적화
        outputPath
      ].join(' ');

      this.logger.log(`🎬 [Queue] FFmpeg 실행: ${ffmpegCommand}`);
      
      const { stdout, stderr } = await execAsync(ffmpegCommand);
      
      if (stderr) {
        this.logger.debug(`[Queue] FFmpeg stderr: ${stderr}`);
      }

      // 생성된 영상 파일이 존재하는지 확인
      if (!fs.existsSync(outputPath)) {
        throw new Error('FFmpeg로 영상 파일이 생성되지 않았습니다');
      }

      // 생성된 영상 파일 읽기
      const videoBuffer = fs.readFileSync(outputPath);
      this.logger.log(`📹 [Queue] 영상 파일 생성 완료: ${videoBuffer.length} bytes`);

      // S3에 영상 세그먼트 업로드
      const videoUrl = await this.videoS3Service.uploadVideoSegment(
        sessionId,
        videoBuffer,
        segmentNumber,
        startTimestamp,
        endTimestamp
      );

      this.logger.log(`✅ [Queue] 영상 세그먼트 업로드 완료: ${sessionId} 세그먼트 ${segmentNumber} -> ${videoUrl}`);

      // 임시 파일들 정리
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true });
      }
      if (fs.existsSync(outputPath)) {
        fs.unlinkSync(outputPath);
      }

      return { success: true, videoUrl };

    } catch (error) {
      this.logger.error(`❌ [Queue] FFmpeg 영상 병합 실패: ${error}`);
      
      // 에러 발생 시 임시 파일들 정리
      try {
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true });
        }
        if (fs.existsSync(outputPath)) {
          fs.unlinkSync(outputPath);
        }
      } catch (cleanupError) {
        this.logger.error(`[Queue] 임시 파일 정리 실패: ${cleanupError}`);
      }
      
      throw error;
    }
  }

  @Process('merge-audio')
  async handleAudioMerge(job: Job) {
    const { sessionId, frames, segmentNumber, startTimestamp, endTimestamp, format } = job.data;
    
    this.logger.log(`🎵 [Queue] ${frames.length}개 음성 프레임을 병합 시작... (세션: ${sessionId}, 세그먼트: ${segmentNumber})`);
    
    if (frames.length === 0) {
      throw new Error('병합할 음성 프레임이 없습니다');
    }

    try {
      // Base64 문자열을 다시 Buffer로 변환하여 병합
      const audioBuffers = frames.map(frame =>
        Buffer.from(frame.audioBuffer, 'base64') // Base64 -> Buffer
      );
      const combinedBuffer = Buffer.concat(audioBuffers);
      
      this.logger.log(`✅ [Queue] 음성 병합 완료: ${frames.length}개 프레임 -> ${combinedBuffer.length} bytes`);

      // S3에 음성 세그먼트 업로드
      const audioUrl = await this.videoS3Service.uploadAudioSegment(
        sessionId,
        combinedBuffer,
        segmentNumber,
        startTimestamp,
        endTimestamp,
        format
      );

      this.logger.log(`✅ [Queue] 음성 세그먼트 업로드 완료: ${sessionId} 세그먼트 ${segmentNumber} -> ${audioUrl}`);

      return { success: true, audioUrl };

    } catch (error) {
      this.logger.error(`❌ [Queue] 음성 병합 실패: ${error}`);
      throw error;
    }
  }
}

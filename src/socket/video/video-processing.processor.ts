import { Process, Processor } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job } from 'bull';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import { VideoService } from './video.service'; // VideoService 임포트 추가

const execAsync = promisify(exec);

@Processor('video-processing')
export class VideoProcessingProcessor {
  private readonly logger = new Logger(VideoProcessingProcessor.name);

  constructor(
    private readonly videoS3Service: VideoS3Service,
    private readonly videoService: VideoService, // VideoService 주입
  ) {}

  @Process('merge-video')
  async handleVideoMerge(job: Job) {
    const { sessionId, frames, segmentNumber, startTimestamp, endTimestamp } = job.data;
    
    this.logger.debug(`🎬 [Queue] FFmpeg로 ${frames.length}개 프레임을 영상으로 병합 시작... (세션: ${sessionId}, 세그먼트: ${segmentNumber})`);
    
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

      this.logger.debug(`📁 [Queue] 임시 디렉토리 생성: ${tempDir}`);

      // Base64 문자열을 다시 Buffer로 변환하여 파일로 저장
      for (let i = 0; i < frames.length; i++) {
        const framePath = path.join(tempDir, `frame_${i.toString().padStart(4, '0')}.jpg`);
        const frameBuffer = Buffer.from(frames[i].frameBuffer, 'base64'); // Base64 -> Buffer
        fs.writeFileSync(framePath, frameBuffer);
      }

      this.logger.debug(`💾 [Queue] ${frames.length}개 프레임 파일 저장 완료`);

      // FFmpeg 명령어로 영상 생성
      const ffmpegCommand = [
        'ffmpeg',
        '-y', // 덮어쓰기
        '-r 10', // 10fps (초당 10프레임)
        `-i ${tempDir}/frame_%04d.jpg`, // 입력 파일 패턴
        '-c:v libx264', // VP9 코덱 -> H.264 코덱 사용
        '-pix_fmt yuv420p', // 픽셀 포맷
        '-b:v 3M', // 비디오 비트레이트 (2M -> 3M로 조정)
        '-crf 15', // 품질 (18 -> 15로 조정, 낮을수록 고품질)
        '-preset fast', // 인코딩 속도 프리셋
        outputPath // 이미 .mp4이므로 replace 제거
      ].join(' ');

      this.logger.debug(`🎬 [Queue] FFmpeg 실행: ${ffmpegCommand}`);
      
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
      this.logger.debug(`📹 [Queue] 영상 파일 생성 완료: ${videoBuffer.length} bytes`);

      // S3에 영상 세그먼트 업로드
      const videoUrl = await this.videoS3Service.uploadVideoSegment(
        sessionId,
        videoBuffer,
        segmentNumber,
        startTimestamp,
        endTimestamp,
        'mp4' // 포맷 변경 전달
      );

      this.logger.debug(`✅ [Queue] 영상 세그먼트 업로드 완료: ${sessionId} 세그먼트 ${segmentNumber} -> ${videoUrl}`);

      // VideoService를 통해 AI 분석 요청 (새로 추가된 로직)
      const aiResponse = await this.videoService.processVideoSegmentWithAI(
        sessionId,
        videoUrl,
        segmentNumber,
        startTimestamp,
        endTimestamp
      );
      this.logger.debug(`🤖 [Queue] 영상 세그먼트 AI 분석 요청 완료: ${sessionId} 세그먼트 ${segmentNumber}`);
      
      // AI 분석 결과를 바탕으로 실시간 일기 생성 요청 (추가된 로직)
      if (aiResponse && aiResponse.emotions && aiResponse.emotions.length > 0) {
        await this.videoService.generateRealtimeDiaryFromEmotion(sessionId, aiResponse.emotions);
      }
      
      // 임시 파일들 정리
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true });
      }
      if (fs.existsSync(outputPath)) {
        fs.unlinkSync(outputPath); // .mp4 파일 정리
      }
      // 기존 .webm 파일이 혹시 남아있을 경우 대비 (안전 장치)
      const webmOutputPath = outputPath.replace('.mp4', '.webm');
      if (fs.existsSync(webmOutputPath)) {
        fs.unlinkSync(webmOutputPath);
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
          fs.unlinkSync(outputPath); // .mp4 파일 정리
        }
        const webmOutputPath = outputPath.replace('.mp4', '.webm');
        if (fs.existsSync(webmOutputPath)) {
          fs.unlinkSync(webmOutputPath);
        }
      } catch (cleanupError) {
        this.logger.error(`[Queue] 임시 파일 정리 실패: ${cleanupError}`);
      }
      
      throw error;
    }
  }
}

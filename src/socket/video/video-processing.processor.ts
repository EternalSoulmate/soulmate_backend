import { InjectQueue, OnQueueFailed, OnQueueStalled, Process, Processor } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job, Queue } from 'bull';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import { VideoService } from './video.service';
import { SerializedVideoFrameData } from './type/video.types';
import { getIntEnv } from '../../common/config/env.util';

interface VideoMergeJobData {
  sessionId: string;
  frames: SerializedVideoFrameData[];
  segmentNumber: number;
  startTimestamp: number;
  endTimestamp: number;
}

interface SegmentAnalysisJobData {
  sessionId: string;
  videoUrl: string;
  segmentNumber: number;
  startTimestamp: number;
  endTimestamp: number;
}

const execAsync = promisify(exec);

// merge-video(FFmpeg 병합, CPU 바운드)와 analyze-segment(Lambda 호출, I/O 바운드)를
// 같은 job으로 묶어서 처리하면, concurrency를 아무리 올려도 CPU 바운드인 FFmpeg
// 쪽 한계에 전체가 끌려간다(코어 수 넘게 병렬로 돌리면 서로 자원만 뺏어먹음).
// Lambda 호출은 서버 CPU를 거의 안 쓰고 네트워크 응답만 기다리는 작업이라 훨씬
// 높은 동시성을 감당할 수 있는데, 그 여유를 못 쓰고 있었다. 두 job으로 분리해서
// 각자 자기 병목(CPU vs I/O)에 맞는 concurrency를 따로 갖게 한다.
const MERGE_CONCURRENCY = getIntEnv('VIDEO_MERGE_CONCURRENCY', 2);
const ANALYZE_CONCURRENCY = getIntEnv('VIDEO_ANALYZE_CONCURRENCY', 20);

@Processor('video-processing')
export class VideoProcessingProcessor {
  private readonly logger = new Logger(VideoProcessingProcessor.name);

  constructor(
    private readonly videoS3Service: VideoS3Service,
    private readonly videoService: VideoService,
    @InjectQueue('video-processing') private readonly videoQueue: Queue,
  ) {}

  @OnQueueFailed()
  handleFailed(job: Job<VideoMergeJobData | SegmentAnalysisJobData>, error: Error): void {
    this.logger.error(
      `❌ ${job.name} job 최종 실패 (attempt ${job.attemptsMade}/${job.opts.attempts}, session: ${job.data?.sessionId}, segment: ${job.data?.segmentNumber}): ${error.message}`,
    );
  }

  @OnQueueStalled()
  handleStalled(job: Job<VideoMergeJobData | SegmentAnalysisJobData>): void {
    this.logger.warn(
      `⚠️ ${job.name} job stalled — 워커가 응답 없이 멈춘 것으로 감지됨 (session: ${job.data?.sessionId}, segment: ${job.data?.segmentNumber})`,
    );
  }

  @Process({ name: 'merge-video', concurrency: MERGE_CONCURRENCY })
  async handleVideoMerge(job: Job<VideoMergeJobData>) {
    const { sessionId, frames, segmentNumber, startTimestamp, endTimestamp } = job.data;

    if (frames.length === 0) {
      throw new Error('병합할 프레임이 없습니다');
    }

    // 고유한 임시 파일 경로 생성 (UUID 사용)
    const uniqueId = `${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
    const tempDir = `/tmp/video-frames-${uniqueId}-${sessionId}`;
    const outputPath = `/tmp/output-${uniqueId}-${sessionId}.mp4`;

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
        // job data는 Redis 왕복(JSON 직렬화)을 거치므로 frameBuffer는 base64
        // 문자열로 들어온다 — Buffer로 되돌려야 한다.
        const frameBuffer = Buffer.from(frames[i].frameBuffer, 'base64');
        fs.writeFileSync(framePath, frameBuffer);
      }

      this.logger.debug(`[VideoProcessingProcessor] Starting FFmpeg for session ${sessionId}, segment ${segmentNumber}`);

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
        '-threads 4', // 멀티스레딩
        outputPath, // 출력 파일
      ].join(' ');

      const { stderr } = await execAsync(ffmpegCommand, {
        timeout: 60000, // 60초 타임아웃
        maxBuffer: 1024 * 1024 * 10, // 10MB 버퍼
      });

      if (stderr) {
        this.logger.debug(`FFmpeg stderr: ${stderr}`);
      }

      if (!fs.existsSync(outputPath)) {
        throw new Error('FFmpeg로 영상 파일이 생성되지 않았습니다');
      }

      const videoBuffer = fs.readFileSync(outputPath);
      this.logger.debug(`[VideoProcessingProcessor] Video segment created: ${videoBuffer.length} bytes`);

      const videoUrl = await this.videoS3Service.uploadVideoSegment(
        sessionId,
        videoBuffer,
        segmentNumber,
        startTimestamp,
        endTimestamp,
        'mp4',
      );

      this.logger.debug(`[VideoProcessingProcessor] Video uploaded to S3: ${videoUrl}`);

      const sessionMetadata = this.videoService.getActiveStream(sessionId);
      if (sessionMetadata && sessionMetadata.aiProcessingEnabled === false) {
        this.logger.debug(`[VideoProcessingProcessor] aiProcessingEnabled=false로 세션 ${sessionId}의 AI 처리를 건너뜁니다.`);
        this.cleanupTempFiles(tempDir, outputPath);
        return { success: true, videoUrl };
      }

      // Lambda 호출(I/O 바운드)은 별도 job으로 넘겨서 analyze-segment 전용
      // concurrency로 처리한다 — merge-video 워커를 붙잡고 있지 않아도 된다.
      await this.videoQueue.add(
        'analyze-segment',
        { sessionId, videoUrl, segmentNumber, startTimestamp, endTimestamp } satisfies SegmentAnalysisJobData,
        { attempts: 1, removeOnComplete: true, removeOnFail: 50 },
      );

      // Cleanup
      this.cleanupTempFiles(tempDir, outputPath);

      return { success: true, videoUrl };

    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`❌ FFmpeg 영상 병합 실패 (Session: ${sessionId}, Segment: ${segmentNumber}): ${errorMessage}`);

      // Cleanup on error
      this.cleanupTempFiles(tempDir, outputPath);

      throw error;
    }
  }

  @Process({ name: 'analyze-segment', concurrency: ANALYZE_CONCURRENCY })
  async handleSegmentAnalysis(job: Job<SegmentAnalysisJobData>) {
    const { sessionId, videoUrl, segmentNumber, startTimestamp, endTimestamp } = job.data;

    try {
      const aiResponse = await this.videoService.processVideoSegmentWithAI(
        sessionId,
        videoUrl,
        segmentNumber,
        startTimestamp,
        endTimestamp,
      );
      this.logger.debug(`[VideoProcessingProcessor] AI Response: ${JSON.stringify(aiResponse)}`);

      if (aiResponse && aiResponse.emotions && aiResponse.emotions.length > 0) {
        this.logger.debug(`[VideoProcessingProcessor] AI Response Emotions: ${JSON.stringify(aiResponse.emotions)}`);
        await this.videoService.generateRealtimeDiaryFromEmotion(sessionId, aiResponse.emotions);
      }

      return { success: true };
    } catch (aiError) {
      // 영상 업로드(merge-video)는 이미 완료된 뒤라, AI 분석 실패가 그 결과를
      // 되돌리진 않는다 — 로그만 남기고 이 job만 실패로 끝낸다.
      this.logger.error(`[VideoProcessingProcessor] AI 처리 실패 (session: ${sessionId}, segment: ${segmentNumber}): ${aiError}`);
      throw aiError;
    }
  }

  private cleanupTempFiles(tempDir: string, outputPath: string): void {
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
    } catch (cleanupError: unknown) {
      const cleanupErrorMessage = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      this.logger.error(`임시 파일 정리 실패: ${cleanupErrorMessage}`);
    }
  }
}

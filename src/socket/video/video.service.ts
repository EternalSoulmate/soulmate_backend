import { Injectable, Logger } from '@nestjs/common';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import { 
  VideoStreamStatus, 
  VideoMetadata, 
  VideoFrameData, 
  VideoStreamConfig,
  AIVideoResponse,
  AudioFrameData,
  AudioMetadata
} from './type/video.types';
import { 
  StartVideoStreamDto, 
  VideoFrameDto, 
  StopVideoStreamDto,
  AudioFrameDto
} from './dto/video.dto';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';

const execAsync = promisify(exec);

@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);
  private activeStreams = new Map<string, VideoMetadata>();
  private frameBuffer = new Map<string, VideoFrameData[]>();
  private audioBuffer = new Map<string, AudioFrameData[]>();
  private videoSegmentIntervals = new Map<string, NodeJS.Timeout>();
  private audioSegmentIntervals = new Map<string, NodeJS.Timeout>();
  private segmentCounters = new Map<string, number>();
  private audioSegmentCounters = new Map<string, number>();

  constructor(private readonly videoS3Service: VideoS3Service) {}

  // 영상+음성 스트림 시작
  async startVideoStream(startStreamDto: StartVideoStreamDto): Promise<VideoMetadata> {
    const { sessionId, userId, quality } = startStreamDto;

    const metadata: VideoMetadata = {
      sessionId,
      userId,
      timestamp: Date.now(),
      quality,
      format: 'webm'
    };

    this.activeStreams.set(sessionId, metadata);
    this.frameBuffer.set(sessionId, []);
    this.audioBuffer.set(sessionId, []);
    this.segmentCounters.set(sessionId, 0);
    this.audioSegmentCounters.set(sessionId, 0);

    // 10초마다 영상 세그먼트 생성 및 업로드 시작
    this.startVideoSegmentUpload(sessionId);
    // 10초마다 음성 세그먼트 생성 및 업로드 시작
    this.startAudioSegmentUpload(sessionId);

    this.logger.log(`영상+음성 스트림 시작: ${sessionId} (사용자: ${userId})`);
    return metadata;
  }

  // 10초마다 영상 세그먼트 생성 및 업로드
  private startVideoSegmentUpload(sessionId: string): void {
    const segmentInterval = setInterval(async () => {
      await this.createAndUploadVideoSegment(sessionId);
    }, 10000); // 10초마다

    this.videoSegmentIntervals.set(sessionId, segmentInterval);
    this.logger.log(`영상 세그먼트 업로드 스케줄 시작: ${sessionId} (10초 간격)`);
  }

  // 10초마다 음성 세그먼트 생성 및 업로드
  private startAudioSegmentUpload(sessionId: string): void {
    const segmentInterval = setInterval(async () => {
      await this.createAndUploadAudioSegment(sessionId);
    }, 10000); // 10초마다

    this.audioSegmentIntervals.set(sessionId, segmentInterval);
    this.logger.log(`음성 세그먼트 업로드 스케줄 시작: ${sessionId} (10초 간격)`);
  }

  // 10초 영상 세그먼트 생성 및 업로드
  private async createAndUploadVideoSegment(sessionId: string): Promise<void> {
    try {
      const frames = this.frameBuffer.get(sessionId);
      if (!frames || frames.length === 0) {
        this.logger.debug(`영상 세그먼트 생성할 프레임이 없습니다: ${sessionId}`);
        return;
      }

      const currentTime = Date.now();
      const tenSecondsAgo = currentTime - 10000;
      const segmentFrames = frames.filter(frame => frame.timestamp >= tenSecondsAgo);

      if (segmentFrames.length === 0) {
        this.logger.debug(`10초 구간에 영상 프레임이 없습니다: ${sessionId}`);
        return;
      }

      const segmentNumber = this.segmentCounters.get(sessionId) + 1;
      this.segmentCounters.set(sessionId, segmentNumber);

      // 프레임들을 영상으로 병합
      const videoBuffer = await this.mergeFramesToVideo(segmentFrames);
      
      const startTimestamp = segmentFrames[0].timestamp;
      const endTimestamp = segmentFrames[segmentFrames.length - 1].timestamp;

      // S3에 영상 세그먼트 업로드
      const videoUrl = await this.videoS3Service.uploadVideoSegment(
        sessionId,
        videoBuffer,
        segmentNumber,
        startTimestamp,
        endTimestamp
      );

      this.logger.log(`영상 세그먼트 생성 완료: ${sessionId} 세그먼트 ${segmentNumber} -> ${videoUrl}`);

      // 업로드된 프레임들은 버퍼에서 제거 (메모리 절약)
      const remainingFrames = frames.filter(frame => frame.timestamp > endTimestamp);
      this.frameBuffer.set(sessionId, remainingFrames);

    } catch (error) {
      this.logger.error(`영상 세그먼트 생성 실패 (${sessionId}): ${error}`);
    }
  }

  // 10초 음성 세그먼트 생성 및 업로드
  private async createAndUploadAudioSegment(sessionId: string): Promise<void> {
    try {
      const frames = this.audioBuffer.get(sessionId);
      if (!frames || frames.length === 0) {
        this.logger.debug(`음성 세그먼트 생성할 프레임이 없습니다: ${sessionId}`);
        return;
      }

      const currentTime = Date.now();
      const tenSecondsAgo = currentTime - 10000;
      const segmentFrames = frames.filter(frame => frame.timestamp >= tenSecondsAgo);

      if (segmentFrames.length === 0) {
        this.logger.debug(`10초 구간에 음성 프레임이 없습니다: ${sessionId}`);
        return;
      }

      const segmentNumber = this.audioSegmentCounters.get(sessionId) + 1;
      this.audioSegmentCounters.set(sessionId, segmentNumber);

      // 음성 프레임들을 병합
      const audioBuffer = await this.mergeAudioFrames(segmentFrames);
      
      const startTimestamp = segmentFrames[0].timestamp;
      const endTimestamp = segmentFrames[segmentFrames.length - 1].timestamp;

      // S3에 음성 세그먼트 업로드
      const audioUrl = await this.videoS3Service.uploadAudioSegment(
        sessionId,
        audioBuffer,
        segmentNumber,
        startTimestamp,
        endTimestamp,
        'webm'
      );

      this.logger.log(`음성 세그먼트 생성 완료: ${sessionId} 세그먼트 ${segmentNumber} -> ${audioUrl}`);

      // 업로드된 프레임들은 버퍼에서 제거
      const remainingFrames = frames.filter(frame => frame.timestamp > endTimestamp);
      this.audioBuffer.set(sessionId, remainingFrames);

    } catch (error) {
      this.logger.error(`음성 세그먼트 생성 실패 (${sessionId}): ${error}`);
    }
  }

  // FFmpeg를 사용한 영상 병합
  private async mergeFramesToVideo(frames: VideoFrameData[]): Promise<Buffer> {
    this.logger.log(`🎬 FFmpeg로 ${frames.length}개 프레임을 영상으로 병합 시작...`);
    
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

      this.logger.log(`📁 임시 디렉토리 생성: ${tempDir}`);

      // 프레임들을 개별 이미지 파일로 저장
      const framePaths: string[] = [];
      for (let i = 0; i < frames.length; i++) {
        const framePath = path.join(tempDir, `frame_${i.toString().padStart(4, '0')}.jpg`);
        fs.writeFileSync(framePath, frames[i].frameBuffer);
        framePaths.push(framePath);
      }

      this.logger.log(`💾 ${framePaths.length}개 프레임 파일 저장 완료`);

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

      this.logger.log(`🎬 FFmpeg 실행: ${ffmpegCommand}`);
      
      const { stdout, stderr } = await execAsync(ffmpegCommand);
      
      if (stderr) {
        this.logger.log(`FFmpeg stderr: ${stderr}`);
      }

      // 생성된 영상 파일이 존재하는지 확인
      if (!fs.existsSync(outputPath)) {
        throw new Error('FFmpeg로 영상 파일이 생성되지 않았습니다');
      }

      // 생성된 영상 파일 읽기
      const videoBuffer = fs.readFileSync(outputPath);
      this.logger.log(`📹 영상 파일 생성 완료: ${videoBuffer.length} bytes`);

      // 임시 파일들 정리
      framePaths.forEach(framePath => {
        if (fs.existsSync(framePath)) {
          fs.unlinkSync(framePath);
        }
      });
      
      if (fs.existsSync(outputPath)) {
        fs.unlinkSync(outputPath);
      }
      
      // 임시 디렉토리 삭제
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true });
      }

      this.logger.log(`✅ FFmpeg 영상 병합 완료: ${frames.length}개 프레임 -> ${videoBuffer.length} bytes`);
      return videoBuffer;

    } catch (error) {
      this.logger.error(`❌ FFmpeg 영상 병합 실패: ${error}`);
      
      // 에러 발생 시 임시 파일들 정리
      try {
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true });
        }
        if (fs.existsSync(outputPath)) {
          fs.unlinkSync(outputPath);
        }
      } catch (cleanupError) {
        this.logger.error(`임시 파일 정리 실패: ${cleanupError}`);
      }
      
      throw error;
    }
  }

  private async mergeAudioFrames(frames: AudioFrameData[]): Promise<Buffer> {
    this.logger.log(`🎵 ${frames.length}개 음성 프레임을 단순 연결로 병합 시작...`);
    
    if (frames.length === 0) {
      throw new Error('병합할 음성 프레임이 없습니다');
    }

    try {
      // 모든 음성 프레임을 단순히 연결
      const audioBuffers = frames.map(frame => frame.audioBuffer);
      const combinedBuffer = Buffer.concat(audioBuffers);
      
      this.logger.log(`✅ 음성 병합 완료: ${frames.length}개 프레임 -> ${combinedBuffer.length} bytes`);
      return combinedBuffer;

    } catch (error) {
      this.logger.error(`❌ 음성 병합 실패: ${error}`);
      throw error;
    }
  }

  // 영상 프레임 처리
  async processVideoFrame(frameDto: VideoFrameDto): Promise<void> {
    const { sessionId, frameId, frameData, timestamp, sequenceNumber } = frameDto;

    if (!this.activeStreams.has(sessionId)) {
      throw new Error(`활성화된 스트림을 찾을 수 없습니다: ${sessionId}`);
    }

    const metadata = this.activeStreams.get(sessionId);
    
    // Base64 디코딩하여 Buffer로 변환
    const frameBuffer = Buffer.from(frameData, 'base64');

    const videoFrame: VideoFrameData = {
      frameId,
      sessionId,
      timestamp,
      frameBuffer,
      metadata: {
        width: metadata.quality.width,
        height: metadata.quality.height,
        format: metadata.format,
        sequenceNumber
      }
    };

    // 프레임 버퍼에 저장 (최대 300프레임까지 유지 - 10초 * 30fps)
    const frames = this.frameBuffer.get(sessionId);
    frames.push(videoFrame);
    if (frames.length > 300) {
      frames.shift(); // 오래된 프레임 제거
    }

    this.logger.debug(`영상 프레임 처리 완료: ${frameId} (세션: ${sessionId})`);
  }

  // 음성 프레임 처리
  async processAudioFrame(audioFrameDto: AudioFrameDto): Promise<void> {
    const { sessionId, frameId, audioData, timestamp, sequenceNumber, format } = audioFrameDto;

    if (!this.activeStreams.has(sessionId)) {
      throw new Error(`활성화된 스트림을 찾을 수 없습니다: ${sessionId}`);
    }

    // Base64 디코딩하여 Buffer로 변환
    const audioBuffer = Buffer.from(audioData, 'base64');

    const audioFrame: AudioFrameData = {
      frameId,
      sessionId,
      timestamp,
      audioBuffer,
      metadata: {
        format: format || 'webm',
        sampleRate: 44100, // 기본값
        channels: 1, // 기본값
        sequenceNumber
      }
    };

    // 음성 버퍼에 저장 (최대 300프레임까지 유지)
    const frames = this.audioBuffer.get(sessionId);
    frames.push(audioFrame);
    if (frames.length > 300) {
      frames.shift(); // 오래된 프레임 제거
    }

    this.logger.debug(`음성 프레임 처리 완료: ${frameId} (세션: ${sessionId})`);
  }

  // AI 서버로 프레임 전송
  async sendFrameToAI(sessionId: string, frameId: string): Promise<AIVideoResponse> {
    const frames = this.frameBuffer.get(sessionId);
    const frame = frames?.find(f => f.frameId === frameId);

    if (!frame) {
      throw new Error(`프레임을 찾을 수 없습니다: ${frameId}`);
    }

    // TODO: 실제 AI 서버로 HTTP 요청 또는 다른 통신 방식 구현
    const aiResponse: AIVideoResponse = {
      frameId,
      sessionId,
      analysis: {
        emotions: ['happy', 'neutral'],
        objects: ['person', 'face'],
        faces: 1,
        confidence: 0.85
      },
      timestamp: Date.now()
    };

    this.logger.log(`AI 분석 완료: ${frameId} (신뢰도: ${aiResponse.analysis.confidence})`);
    return aiResponse;
  }

  // 영상+음성 스트림 중지
  async stopVideoStream(stopStreamDto: StopVideoStreamDto): Promise<void> {
    const { sessionId, reason } = stopStreamDto;

    if (this.activeStreams.has(sessionId)) {
      // 영상 세그먼트 업로드 인터벌 중지
      const segmentInterval = this.videoSegmentIntervals.get(sessionId);
      if (segmentInterval) {
        clearInterval(segmentInterval);
        this.videoSegmentIntervals.delete(sessionId);
        this.logger.log(`영상 세그먼트 업로드 스케줄 중지: ${sessionId}`);
      }

      // 음성 세그먼트 업로드 인터벌 중지
      const audioSegmentInterval = this.audioSegmentIntervals.get(sessionId);
      if (audioSegmentInterval) {
        clearInterval(audioSegmentInterval);
        this.audioSegmentIntervals.delete(sessionId);
        this.logger.log(`음성 세그먼트 업로드 스케줄 중지: ${sessionId}`);
      }

      // 마지막 세그먼트들 생성 및 업로드
      await this.createAndUploadVideoSegment(sessionId);
      await this.createAndUploadAudioSegment(sessionId);

      // 세션 정리
      this.activeStreams.delete(sessionId);
      this.frameBuffer.delete(sessionId);
      this.audioBuffer.delete(sessionId);
      this.segmentCounters.delete(sessionId);
      this.audioSegmentCounters.delete(sessionId);
      
      // S3 세션 폴더 정리 (선택사항)
      await this.videoS3Service.cleanupSessionFrames(sessionId);
      
      this.logger.log(`영상+음성 스트림 중지: ${sessionId} (이유: ${reason || '사용자 요청'})`);
    }
  }

  // 수동으로 현재 세그먼트 S3에 업로드
  async uploadCurrentSegmentToS3(sessionId: string): Promise<string | null> {
    try {
      await this.createAndUploadVideoSegment(sessionId);
      await this.createAndUploadAudioSegment(sessionId);
      const videoSegmentNumber = this.segmentCounters.get(sessionId);
      const audioSegmentNumber = this.audioSegmentCounters.get(sessionId);
      this.logger.log(`수동 세그먼트 업로드 완료: ${sessionId} 영상 ${videoSegmentNumber}, 음성 ${audioSegmentNumber}`);
      return `영상 세그먼트 ${videoSegmentNumber}, 음성 세그먼트 ${audioSegmentNumber} 업로드 완료`;
    } catch (error) {
      this.logger.error(`수동 세그먼트 업로드 실패: ${error}`);
      return null;
    }
  }

  // 활성 스트림 조회
  getActiveStream(sessionId: string): VideoMetadata | undefined {
    return this.activeStreams.get(sessionId);
  }

  // 모든 활성 스트림 조회
  getAllActiveStreams(): VideoMetadata[] {
    return Array.from(this.activeStreams.values());
  }

  // 스트림 상태 확인
  getStreamStatus(sessionId: string): VideoStreamStatus {
    if (this.activeStreams.has(sessionId)) {
      return VideoStreamStatus.STREAMING;
    }
    return VideoStreamStatus.STOPPED;
  }

  // 스트림 통계 조회
  getStreamStatistics(sessionId: string): any {
    const videoFrames = this.frameBuffer.get(sessionId);
    const audioFrames = this.audioBuffer.get(sessionId);
    const stream = this.activeStreams.get(sessionId);
    const videoSegmentCount = this.segmentCounters.get(sessionId) || 0;
    const audioSegmentCount = this.audioSegmentCounters.get(sessionId) || 0;

    if (!stream) {
      return null;
    }

    const now = Date.now();
    const recentVideoFrames = videoFrames?.filter(f => (now - f.timestamp) < 10000) || [];
    const recentAudioFrames = audioFrames?.filter(f => (now - f.timestamp) < 10000) || [];

    return {
      sessionId,
      video: {
        totalFrames: videoFrames?.length || 0,
        recentFrames: recentVideoFrames.length,
        avgFrameRate: recentVideoFrames.length / 10,
        totalSegments: videoSegmentCount,
        segmentUploadActive: this.videoSegmentIntervals.has(sessionId),
      },
      audio: {
        totalFrames: audioFrames?.length || 0,
        recentFrames: recentAudioFrames.length,
        totalSegments: audioSegmentCount,
        segmentUploadActive: this.audioSegmentIntervals.has(sessionId),
      },
      streamDuration: now - stream.timestamp,
      quality: stream.quality,
    };
  }

  // 스트림 품질 업데이트
  async updateStreamQuality(sessionId: string, quality: any): Promise<void> {
    const stream = this.activeStreams.get(sessionId);
    if (!stream) {
      throw new Error(`스트림을 찾을 수 없습니다: ${sessionId}`);
    }

    stream.quality = quality;
    this.activeStreams.set(sessionId, stream);
    
    this.logger.log(`스트림 품질 업데이트: ${sessionId} - ${quality.width}x${quality.height}@${quality.frameRate}fps`);
  }

  // 세그먼트 업로드 간격 변경
  changeSegmentUploadInterval(sessionId: string, intervalMs: number): void {
    // 영상 세그먼트 간격 변경
    const currentVideoInterval = this.videoSegmentIntervals.get(sessionId);
    if (currentVideoInterval) {
      clearInterval(currentVideoInterval);
    }

    const newVideoInterval = setInterval(async () => {
      await this.createAndUploadVideoSegment(sessionId);
    }, intervalMs);

    this.videoSegmentIntervals.set(sessionId, newVideoInterval);

    // 음성 세그먼트 간격 변경
    const currentAudioInterval = this.audioSegmentIntervals.get(sessionId);
    if (currentAudioInterval) {
      clearInterval(currentAudioInterval);
    }

    const newAudioInterval = setInterval(async () => {
      await this.createAndUploadAudioSegment(sessionId);
    }, intervalMs);

    this.audioSegmentIntervals.set(sessionId, newAudioInterval);

    this.logger.log(`영상+음성 세그먼트 업로드 간격 변경: ${sessionId} -> ${intervalMs}ms`);
  }

  // 모든 세션의 세그먼트 업로드 상태 조회
  getSegmentUploadStatus(): { sessionId: string; video: any; audio: any }[] {
    const allSessions = Array.from(this.activeStreams.keys());
    return allSessions.map(sessionId => ({
      sessionId,
      video: {
        active: this.videoSegmentIntervals.has(sessionId),
        segmentCount: this.segmentCounters.get(sessionId) || 0
      },
      audio: {
        active: this.audioSegmentIntervals.has(sessionId),
        segmentCount: this.audioSegmentCounters.get(sessionId) || 0
      }
    }));
  }

  // 특정 세션의 세그먼트 목록 조회
  getSessionSegments(sessionId: string): { video: any; audio: any } {
    const videoSegmentCount = this.segmentCounters.get(sessionId) || 0;
    const audioSegmentCount = this.audioSegmentCounters.get(sessionId) || 0;
    return {
      video: {
        segmentNumber: videoSegmentCount,
        totalSegments: videoSegmentCount
      },
      audio: {
        segmentNumber: audioSegmentCount,
        totalSegments: audioSegmentCount
      }
    };
  }
}
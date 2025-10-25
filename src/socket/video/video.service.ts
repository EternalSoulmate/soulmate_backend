import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { 
  VideoStreamStatus, 
  VideoMetadata, 
  VideoFrameData, 
  VideoStreamConfig,
  AIVideoResponse,
  AudioFrameData,
  AudioMetadata,
  EmotionScore,
  LambdaAIResponse
} from './type/video.types';
import { 
  StartVideoStreamDto, 
  VideoFrameDto, 
  StopVideoStreamDto,
  AudioFrameDto
} from './dto/video.dto';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import axios from 'axios';
import { LLMService } from '../llm/llm.service';
import { DiariesService } from '../../diaries/diaries.service';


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
  private lambdaClient: any; // LambdaClient 대신 axios 사용
  private sessionEmotions = new Map<string, AIVideoResponse[]>(); // 세션별 감정 데이터 저장
  private sessionDiaries = new Map<string, any>(); // 세션별 실시간 일기 저장

  constructor(
    private readonly videoS3Service: VideoS3Service,
    private readonly llmService: LLMService,
    private readonly diariesService: DiariesService,
    @InjectQueue('video-processing') private readonly videoQueue: Queue,
  ) {
    // this.lambdaClient = new LambdaClient({ // LambdaClient 대신 axios 사용
    //   region: 'ap-northeast-2',
    //   credentials: {
    //     accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    //     secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    //   },
    // });
  }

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

    // LLM 대화 세션 초기화
    const systemPrompt = `당신은 공감 능력이 뛰어난 AI 친구입니다. 사용자의 감정을 이해하고, 따뜻하게 대화하며, 하루를 정리하는 일기를 작성해주세요.`;
    this.llmService.initializeConversation(sessionId, systemPrompt);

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

  // 10초 영상 세그먼트 생성 및 업로드 (Bull Queue 사용)
  private async createAndUploadVideoSegment(sessionId: string): Promise<void> {
    try {
      const frames = this.frameBuffer.get(sessionId);
      if (!frames) {
        this.logger.debug(`영상 세그먼트 생성할 프레임이 없습니다: ${sessionId}`);
        return;
      }
      if (frames.length === 0) {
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
      
      const startTimestamp = segmentFrames[0].timestamp;
      const endTimestamp = segmentFrames[segmentFrames.length - 1].timestamp;

      // Buffer를 Base64로 직렬화
      const serializedFrames = segmentFrames.map(frame => ({
        ...frame,
        frameBuffer: frame.frameBuffer.toString('base64') // Buffer -> Base64
      }));

      // Queue에 작업 추가 (블로킹 없음!)
      await this.videoQueue.add('merge-video', {
        sessionId,
        frames: serializedFrames,
        segmentNumber,
        startTimestamp,
        endTimestamp
      });

      this.logger.log(`📤 [Queue] 영상 세그먼트 작업 추가됨: ${sessionId} 세그먼트 ${segmentNumber} (${segmentFrames.length}개 프레임)`);

      // 업로드된 프레임들은 버퍼에서 제거 (메모리 절약)
      const remainingFrames = frames.filter(frame => frame.timestamp > endTimestamp);
      this.frameBuffer.set(sessionId, remainingFrames);

    } catch (error) {
      this.logger.error(`영상 세그먼트 작업 추가 실패 (${sessionId}): ${error}`);
    }
  }

  // 10초 음성 세그먼트 생성 및 업로드 (Bull Queue 사용)
  private async createAndUploadAudioSegment(sessionId: string): Promise<void> {
    try {
      const frames = this.audioBuffer.get(sessionId);
      if (!frames) {
        this.logger.debug(`음성 세그먼트 생성할 프레임이 없습니다: ${sessionId}`);
        return;
      }
      if (frames.length === 0) {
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
      
      const startTimestamp = segmentFrames[0].timestamp;
      const endTimestamp = segmentFrames[segmentFrames.length - 1].timestamp;

      // Buffer를 Base64로 직렬화
      const serializedFrames = segmentFrames.map(frame => ({
        ...frame,
        audioBuffer: frame.audioBuffer.toString('base64') // Buffer -> Base64
      }));

      // Queue에 작업 추가 (블로킹 없음!)
      await this.videoQueue.add('merge-audio', {
        sessionId,
        frames: serializedFrames,
        segmentNumber,
        startTimestamp,
        endTimestamp,
        format: 'webm'
      });

      this.logger.log(`📤 [Queue] 음성 세그먼트 작업 추가됨: ${sessionId} 세그먼트 ${segmentNumber} (${segmentFrames.length}개 프레임)`);

      // 업로드된 프레임들은 버퍼에서 제거
      const remainingFrames = frames.filter(frame => frame.timestamp > endTimestamp);
      this.audioBuffer.set(sessionId, remainingFrames);

    } catch (error) {
      this.logger.error(`음성 세그먼트 작업 추가 실패 (${sessionId}): ${error}`);
    }
  }

  // FFmpeg 병합과 음성 병합은 video-processing.processor.ts로 이동됨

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
        format: format ? format : 'webm',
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

  // AI 서버로 프레임 전송 (S3 업로드 + Lambda 호출)
  async sendFrameToAI(sessionId: string, frameId: string): Promise<AIVideoResponse> {
    const frames = this.frameBuffer.get(sessionId);
    const frame = frames?.find(f => f.frameId === frameId);

    if (!frame) {
      throw new Error(`프레임을 찾을 수 없습니다: ${frameId}`);
    }

    try {
      // 1단계: 프레임을 S3에 업로드
      const frameUrl = await this.uploadFrameToS3(sessionId, frameId, frame);

      // 2단계: S3 URL을 Lambda로 전송하여 AI 분석
      const aiResponse = await this.callLambdaForAnalysis(sessionId, frameId, frameUrl, frame.timestamp);

      // 3단계: 감정 데이터 저장 (세션별 누적)
      this.saveEmotionData(sessionId, aiResponse);

      return aiResponse;
    } catch (error) {
      this.logger.error(`AI 분석 실패: ${error}`);
      
      // 에러 시 기본값 반환
      const defaultResponse: AIVideoResponse = {
        frameId,
        sessionId,
        frameUrl: '', // 에러로 인해 URL 없음
        emotions: [{ type: 'neutral', score: 1.0 }],
        timestamp: new Date().toISOString(),
      };
      return defaultResponse;
    }
  }

  // 프레임을 S3에 업로드
  private async uploadFrameToS3(
    sessionId: string,
    frameId: string,
    frame: VideoFrameData
  ): Promise<string> {
    this.logger.log(`🔼 S3 업로드 시작: ${frameId}`);
    
    const frameUrl = await this.videoS3Service.uploadFrameForAnalysis(
      sessionId,
      frameId,
      frame.frameBuffer,
      frame.timestamp
    );

    this.logger.log(`✅ S3 업로드 완료: ${frameId} -> ${frameUrl}`);
    return frameUrl;
  }

  // Lambda로 AI 분석 요청
  private async callLambdaForAnalysis(
    sessionId: string,
    frameId: string,
    frameUrl: string,
    timestamp: number
  ): Promise<AIVideoResponse> {
    // 🧪 테스트 모드: 임시 응답 데이터 (Lambda 완성 전까지 사용)
    const USE_MOCK_DATA = false; // ✅ Lambda 완성되면 false로 변경
    
    if (USE_MOCK_DATA) {
      this.logger.log(`🧪 테스트 모드: Mock 데이터 사용 (${frameId})`);
      
      // 랜덤한 감정 생성 (테스트용)
      const emotions = [
        { type: 'happy', score: Math.random() * 0.5 + 0.3 },      // 30-80%
        { type: 'excited', score: Math.random() * 0.3 },          // 0-30%
        { type: 'neutral', score: Math.random() * 0.2 },          // 0-20%          // 0-10%
      ].sort((a, b) => b.score - a.score); // 점수 높은 순 정렬

      // 점수 합이 1이 되도록 정규화
      const total = emotions.reduce((sum, e) => sum + e.score, 0);
      emotions.forEach(e => e.score = e.score / total);

      const mockResponse: AIVideoResponse = {
        frameId,
        sessionId,
        frameUrl,
        emotions,
        timestamp: new Date().toISOString(),
      };

      const emotionTypes = mockResponse.emotions.map(e => `${e.type}(${(e.score * 100).toFixed(0)}%)`).join(', ');
      this.logger.log(`✅ Mock 분석 완료: ${frameId} - 감정: ${emotionTypes}`);
      
      return mockResponse;
    }

    // 🚀 실제 API Gateway 호출
    const API_GATEWAY_URL = 'https://i8o8udksg2.execute-api.ap-northeast-2.amazonaws.com/soulmate/soulmate-processor'; // API Gateway 엔드포인트

    const requestBody = {
      videoURL: frameUrl, // S3 URL을 videoURL 필드로 전송
    };

    this.logger.log(`🤖 API Gateway 호출 시작: ${frameId} (URL: ${API_GATEWAY_URL}, videoURL: ${frameUrl})`);

    try {
      const apiResponse = await axios.post(API_GATEWAY_URL, requestBody);
      const responsePayload = apiResponse.data;

      this.logger.log(`📥 API Gateway 원본 응답: ${JSON.stringify(responsePayload)}`);

      // AI 응답 파싱 (emotions와 timestamp만 반환)
      const emotions = responsePayload.emotions && Array.isArray(responsePayload.emotions)
        ? responsePayload.emotions
        : [{ type: 'neutral', score: 1.0 }];

      const aiResponse: AIVideoResponse = {
        frameId,        // 우리가 보낸 값 사용
        sessionId,      // 우리가 보낸 값 사용
        frameUrl,       // 우리가 보낸 값 사용
        emotions,       // AI 분석 결과 (안전하게 처리)
        timestamp: responsePayload.timestamp ? responsePayload.timestamp : new Date().toISOString(),
      };

      const emotionTypes = aiResponse.emotions.map(e => `${e.type}(${(e.score * 100).toFixed(0)}%)`).join(', ');
      this.logger.log(`✅ API Gateway 분석 완료: ${frameId} - 감정: ${emotionTypes}`);
      return aiResponse;
    } catch (error) {
      this.logger.error(`API Gateway 호출 실패: ${error}`);
      
      // 에러 시 기본값 반환
      const defaultResponse: AIVideoResponse = {
        frameId,
        sessionId,
        frameUrl: '', // 에러로 인해 URL 없음
        emotions: [{ type: 'neutral', score: 1.0 }],
        timestamp: new Date().toISOString(),
      };
      return defaultResponse;
    }
  }

  // 감정 데이터 저장
  private saveEmotionData(sessionId: string, aiResponse: AIVideoResponse): void {
    const existingEmotions = this.sessionEmotions.get(sessionId);
    if (existingEmotions) {
      existingEmotions.push(aiResponse);
    } else {
      this.sessionEmotions.set(sessionId, [aiResponse]);
    }
    
    const count = this.sessionEmotions.get(sessionId).length;
    this.logger.log(`💾 감정 데이터 저장: ${sessionId} (누적: ${count}개)`);
  }

  // 영상+음성 스트림 중지
  async stopVideoStream(stopStreamDto: StopVideoStreamDto): Promise<void> {
    const { sessionId, reason } = stopStreamDto;

    if (!this.activeStreams.has(sessionId)) {
      this.logger.debug(`비활성 스트림 또는 이미 처리된 세션: ${sessionId}`);
      return;
    }

    // 세션을 즉시 비활성 상태로 표시하여 다른 중복 호출 방지
    const metadata = this.activeStreams.get(sessionId);
    this.activeStreams.delete(sessionId); // 여기서 세션 삭제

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

    // 🎯 최종 일기 생성 (세션 종료 시) - 이제 세션이 activeStreams에서 삭제되었으므로 중복 호출 방지
    try {
      const finalDiary = await this.generateAndSaveFinalDiary(sessionId);
      if (finalDiary) {
        this.logger.log(`📖 최종 일기가 생성되었습니다: ${sessionId}`);
        // TODO: Gateway를 통해 프론트에 최종 일기 전송
        // this.server.to(sessionId).emit('final-diary', finalDiary);
      }
    } catch (error) {
      this.logger.error(`최종 일기 생성 중 오류 발생: ${error}`);
    }

    // 나머지 세션 정리 (activeStreams는 이미 위에서 삭제됨)
    this.frameBuffer.delete(sessionId);
    this.audioBuffer.delete(sessionId);
    this.segmentCounters.delete(sessionId);
    this.audioSegmentCounters.delete(sessionId);
    
    // S3 세션 폴더 정리 (선택사항)
    await this.videoS3Service.cleanupSessionFrames(sessionId);
    
    const stopReason = reason ? reason : '사용자 요청';
    this.logger.log(`영상+음성 스트림 중지: ${sessionId} (이유: ${stopReason})`);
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
    const videoSegmentCount = this.segmentCounters.get(sessionId);
    const audioSegmentCount = this.audioSegmentCounters.get(sessionId);

    if (!stream) {
      return null;
    }

    const now = Date.now();
    const recentVideoFrames = videoFrames ? videoFrames.filter(f => (now - f.timestamp) < 10000) : [];
    const recentAudioFrames = audioFrames ? audioFrames.filter(f => (now - f.timestamp) < 10000) : [];

    return {
      sessionId,
      video: {
        totalFrames: videoFrames ? videoFrames.length : 0,
        recentFrames: recentVideoFrames.length,
        avgFrameRate: recentVideoFrames.length / 10,
        totalSegments: videoSegmentCount ? videoSegmentCount : 0,
        segmentUploadActive: this.videoSegmentIntervals.has(sessionId),
      },
      audio: {
        totalFrames: audioFrames ? audioFrames.length : 0,
        recentFrames: recentAudioFrames.length,
        totalSegments: audioSegmentCount ? audioSegmentCount : 0,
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
    return allSessions.map(sessionId => {
      const videoCount = this.segmentCounters.get(sessionId);
      const audioCount = this.audioSegmentCounters.get(sessionId);
      return {
      sessionId,
      video: {
        active: this.videoSegmentIntervals.has(sessionId),
          segmentCount: videoCount ? videoCount : 0
      },
      audio: {
        active: this.audioSegmentIntervals.has(sessionId),
          segmentCount: audioCount ? audioCount : 0
      }
      };
    });
  }

  // 특정 세션의 세그먼트 목록 조회
  getSessionSegments(sessionId: string): { video: any; audio: any } {
    const videoSegmentCount = this.segmentCounters.get(sessionId);
    const audioSegmentCount = this.audioSegmentCounters.get(sessionId);
    const videoCount = videoSegmentCount ? videoSegmentCount : 0;
    const audioCount = audioSegmentCount ? audioSegmentCount : 0;
    return {
      video: {
        segmentNumber: videoCount,
        totalSegments: videoCount
      },
      audio: {
        segmentNumber: audioCount,
        totalSegments: audioCount
      }
    };
  }

  // ========== 감정 데이터 관련 메서드 ==========

  // 세션의 감정 데이터 가져오기
  getSessionEmotions(sessionId: string): AIVideoResponse[] {
    const emotions = this.sessionEmotions.get(sessionId);
    return emotions ? emotions : [];
  }

  // 세션의 음성 데이터 가져오기 (텍스트 변환용)
  getSessionAudioFrames(sessionId: string): AudioFrameData[] {
    const audioFrames = this.audioBuffer.get(sessionId);
    return audioFrames ? audioFrames : [];
  }

  // 세션의 전체 음성 데이터를 하나의 Buffer로 병합
  getSessionAudioBuffer(sessionId: string): Buffer {
    const audioFrames = this.getSessionAudioFrames(sessionId);
    if (audioFrames.length === 0) {
      return Buffer.alloc(0);
    }
    
    const buffers = audioFrames.map(frame => frame.audioBuffer);
    const mergedBuffer = Buffer.concat(buffers);
    
    this.logger.log(
      `🎤 음성 데이터 병합: ${sessionId} - ${audioFrames.length}개 프레임, 총 ${mergedBuffer.length} bytes`
    );
    
    return mergedBuffer;
  }

  // 세션 감정 데이터 요약 (LLM 전달용)
  getSessionEmotionSummary(sessionId: string): {
    averageEmotions: { type: string; score: number }[];
    dominantEmotions: string[];
    emotionTimeline: AIVideoResponse[];
    totalFramesAnalyzed: number;
  } {
    const emotions = this.getSessionEmotions(sessionId);
    
    if (emotions.length === 0) {
      return {
        averageEmotions: [{ type: 'neutral', score: 1.0 }],
        dominantEmotions: ['neutral'],
        emotionTimeline: [],
        totalFramesAnalyzed: 0,
      };
    }

    // 감정별 평균 점수 계산
    const emotionScores: { [key: string]: number[] } = {};
    
    emotions.forEach(response => {
      response.emotions.forEach(emotion => {
        if (!emotionScores[emotion.type]) {
          emotionScores[emotion.type] = [];
        }
        emotionScores[emotion.type].push(emotion.score);
      });
    });

    // 평균 계산
    const averageEmotions = Object.entries(emotionScores).map(([type, scores]) => ({
      type,
      score: scores.reduce((a, b) => a + b, 0) / scores.length,
    }));

    // 우세 감정 추출 (상위 3개)
    const dominantEmotions = averageEmotions
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(e => e.type);

    this.logger.log(
      `📊 감정 요약: ${sessionId} - 분석 프레임: ${emotions.length}개, 우세 감정: ${dominantEmotions.join(', ')}`
    );

    return {
      averageEmotions,
      dominantEmotions,
      emotionTimeline: emotions,
      totalFramesAnalyzed: emotions.length,
    };
  }

  // 실시간 일기 생성 (감정 데이터 기반, 대화 내역 포함)
  async generateRealtimeDiaryFromEmotion(
    sessionId: string,
    emotions: EmotionScore[]
  ): Promise<any> {
    try {
      this.logger.log(`📝 실시간 일기 생성 요청: ${sessionId}`);
      
      const diary = await this.llmService.generateRealtimeDiary(sessionId, emotions);
      
      // 세션별로 최신 일기 저장 (DB에는 저장 안 함)
      this.sessionDiaries.set(sessionId, diary);
      
      return diary;
    } catch (error) {
      this.logger.error(`실시간 일기 생성 실패: ${error}`);
      throw error;
    }
  }

  // 최종 일기 생성 및 저장 (세션 종료 시)
  async generateAndSaveFinalDiary(sessionId: string): Promise<any> {
    try {
      // 세션 메타데이터에서 userId 가져오기
      const metadata = this.activeStreams.get(sessionId);
      if (!metadata) {
        this.logger.warn(`세션 메타데이터를 찾을 수 없습니다: ${sessionId}`);
        return null;
      }

      const userId = metadata.userId;

      // 누적된 모든 감정 데이터 가져오기
      const allEmotions = this.sessionEmotions.get(sessionId) || [];
      
      if (allEmotions.length === 0) {
        this.logger.warn(`감정 데이터가 없어서 최종 일기를 생성할 수 없습니다: ${sessionId}`);
        return null;
      }

      // 감정 데이터를 평탄화
      const flattenedEmotions: EmotionScore[] = [];
      allEmotions.forEach(aiResponse => {
        flattenedEmotions.push(...aiResponse.emotions);
      });

      this.logger.log(`📝 최종 일기 생성 시작: ${sessionId} (감정 데이터: ${flattenedEmotions.length}개)`);
      
      // 🔢 감정 타입별로 합산 (AI 반환값 그대로 사용)
      const emotionSums = new Map<string, number>();
      flattenedEmotions.forEach(emotion => {
        const currentSum = emotionSums.get(emotion.type) || 0;
        emotionSums.set(emotion.type, currentSum + emotion.score);
      });

      // 합계가 큰 순으로 정렬하고 상위 3개만 선택
      const top3Emotions = Array.from(emotionSums.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([type, score]) => ({ type, score }));

      this.logger.log(`📊 최종 감정 분석 (상위 3개): ${top3Emotions.map(e => `${e.type}(${e.score.toFixed(2)})`).join(', ')}`);
      
      // 최종 일기 생성 (대화 내역 기반)
      const finalDiary = await this.llmService.generateFinalDiary(sessionId, top3Emotions);
      
      this.logger.log(`✅ 최종 일기 생성 완료: ${sessionId}`);
      
      // 📁 DB에 저장 (AI 반환값을 DB 형식으로 변환)
      try {
        // AI 감정 타입 → DB EmotionType 매핑
        const emotionTypeMap = {
          happy: 1,      // HAPPY
          surprised: 2,  // SURPRISED
          excited: 2,    // SURPRISED (흥분 → 놀람)
          angry: 3,      // ANGRY
          sad: 4,        // SAD
          disgusted: 5,  // DISGUSTED
          hate: 6,       // HATE
          fear: 7,       // FEAR
          neutral: 1,    // HAPPY (중립 → 행복)
        };

        const savedDiary = await this.diariesService.createDiary(userId, {
          todayDiary: finalDiary.todayDiary,
          date: finalDiary.date,
          advice: finalDiary.advice,
          emotionData: top3Emotions.map(emotion => ({
            emotion: emotionTypeMap[emotion.type] || 1,  // DB enum 값
            summary: `${emotion.type} 감정이 ${emotion.score.toFixed(2)}점 감지되었습니다`,
            cause: '영상 통화 중 누적된 감정 분석 결과'
          })),
          isScrap: false,
          isPublic: true,
          image: undefined,
          singURL: undefined,
          beforeId: undefined,
        });
        
        this.logger.log(`💾 일기 DB 저장 완료: ${sessionId} (일기 ID: ${savedDiary.id})`);
      } catch (dbError) {
        this.logger.error(`일기 DB 저장 실패: ${dbError}`);
        // DB 저장 실패해도 일기 생성은 성공으로 처리
      }
      
      // 메모리 정리
      this.clearSessionEmotions(sessionId);
      this.sessionDiaries.delete(sessionId);
      
      return finalDiary;
    } catch (error) {
      this.logger.error(`최종 일기 생성 실패: ${error}`);
      throw error;
    }
  }

  // 세션 감정 데이터 삭제 (일기 생성 후)
  clearSessionEmotions(sessionId: string): void {
    this.sessionEmotions.delete(sessionId);
    this.logger.log(`🗑️ 세션 감정 데이터 삭제: ${sessionId}`);
  }
}
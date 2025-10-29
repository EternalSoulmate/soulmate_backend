import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { SpeechClient, protos } from '@google-cloud/speech';
import {
  VideoStreamStatus,
  VideoMetadata,
  VideoFrameData,
  VideoStreamConfig,
  AIVideoResponse,
  AudioFrameData,
  AudioMetadata,
  EmotionScore,
  LambdaAIResponse,
  LambdaFullResponse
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
import { LambdaEmotionType } from './type/video.types';
import { EmotionType } from '../../common/databases/postgre/entity/diary.entity';
import { DiaryGenerationResponse } from '../llm/type/llm.types';


@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);
  private activeStreams = new Map<string, VideoMetadata>();
  private frameBuffer = new Map<string, VideoFrameData[]>();
  private videoSegmentIntervals = new Map<string, NodeJS.Timeout>();
  private segmentCounters = new Map<string, number>();
  private lambdaClient: any;
  private sessionEmotions = new Map<string, AIVideoResponse[]>();
  private sessionDiaries = new Map<string, any>();
  private speechClient: SpeechClient;

  constructor(
    private readonly videoS3Service: VideoS3Service,
    private readonly llmService: LLMService,
    private readonly diariesService: DiariesService,
    @InjectQueue('video-processing') private readonly videoQueue: Queue,
  ) {
    try {
      this.speechClient = new SpeechClient({
        projectId: process.env.GOOGLE_CLOUD_PROJECT_ID,
        keyFilename: process.env.GOOGLE_CLOUD_KEYFILE_PATH,
      });
    } catch (error) {
      this.logger.error(`Google Cloud Speech-to-Text 클라이언트 초기화 실패: ${error}`);
      throw error;
    }
  }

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
    this.segmentCounters.set(sessionId, 0);

    const systemPrompt = `당신은 공감 능력이 뛰어난 AI 친구입니다. 사용자의 감정을 이해하고, 따뜻하게 대화하며, 하루를 정리하는 일기를 작성해주세요.`;
    this.llmService.initializeConversation(sessionId, systemPrompt);

    this.startVideoSegmentUpload(sessionId, Number(process.env.VIDEO_SEGMENT_UPLOAD_INTERVAL_MS) || 10000);

    return metadata;
  }

  private startVideoSegmentUpload(sessionId: string, intervalMs: number): void {
    const segmentInterval = setInterval(async () => {
      await this.createAndUploadVideoSegment(sessionId);
    }, intervalMs);

    this.videoSegmentIntervals.set(sessionId, segmentInterval);
  }

  private async createAndUploadVideoSegment(sessionId: string): Promise<void> {
    try {
      const frames = this.frameBuffer.get(sessionId);
      if (!frames) {
        return;
      }
      if (frames.length === 0) {
        return;
      }

      const currentTime = Date.now();
      const tenSecondsAgo = currentTime - 10000;
      const segmentFrames = frames.filter(frame => frame.timestamp >= tenSecondsAgo);

      if (segmentFrames.length === 0) {
        return;
      }

      const segmentNumber = this.segmentCounters.get(sessionId) + 1;
      this.segmentCounters.set(sessionId, segmentNumber);
      
      const startTimestamp = segmentFrames[0].timestamp;
      const endTimestamp = segmentFrames[segmentFrames.length - 1].timestamp;

      const serializedFrames = segmentFrames.map(frame => ({
        ...frame,
        frameBuffer: frame.frameBuffer.toString('base64')
      }));

      await this.videoQueue.add('merge-video', {
        sessionId,
        frames: serializedFrames,
        segmentNumber,
        startTimestamp,
        endTimestamp
      });

      const remainingFrames = frames.filter(frame => frame.timestamp > endTimestamp);
      this.frameBuffer.set(sessionId, remainingFrames);

    } catch (error) {
      this.logger.error(`영상 세그먼트 작업 추가 실패 (${sessionId}): ${error}`);
    }
  }

  async processVideoFrame(frameDto: VideoFrameDto): Promise<void> {
    const { sessionId, frameId, frameData, timestamp, sequenceNumber } = frameDto;

    if (!this.activeStreams.has(sessionId)) {
      return;
    }

    const metadata = this.activeStreams.get(sessionId);
    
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

    const frames = this.frameBuffer.get(sessionId);
    frames.push(videoFrame);
    if (frames.length > (Number(process.env.VIDEO_FRAME_BUFFER_SIZE) || 300)) {
      frames.shift();
    }
  }

  async processAudioFrame(audioFrameDto: AudioFrameDto): Promise<string | null> {
    const { sessionId, frameId, audioData, timestamp, sequenceNumber, format } = audioFrameDto;

    if (!this.activeStreams.has(sessionId)) {
      return null;
    }

    const audioBuffer = Buffer.from(audioData, 'base64');

    if (audioBuffer.length < 8000) {
      return null;
    }

    try {
      const audioConfig = {
        encoding: protos.google.cloud.speech.v1.RecognitionConfig.AudioEncoding.WEBM_OPUS,
        sampleRateHertz: 48000,
        languageCode: 'ko-KR',
        enableAutomaticPunctuation: true,
      };

      const audio = { content: audioBuffer.toString('base64') };

      const request = {
        audio: audio,
        config: audioConfig,
      };

      let response;
      try {
        [response] = await (this.speechClient.recognize(request) as any);
      } catch (apiError: any) {
        this.logger.error(`❌ STT API 호출 오류 (${frameId}): ${apiError?.message || apiError}`);
        if (apiError?.code !== undefined) {
          this.logger.error(`STT 오류 코드: ${apiError.code}`);
        }
        if (apiError?.details) {
          this.logger.error(`STT 오류 상세: ${apiError.details}`);
        }
        if (apiError?.stack) {
          this.logger.error(`STT 스택: ${String(apiError.stack).substring(0, 500)}...`);
        }
        this.logger.error(`STT 요청 요약: encoding=WEBM_OPUS, bytes=${audioBuffer.length}, lang=ko-KR`);
        throw apiError;
      }

      let transcription = '';
      try {
        transcription = response.results
          .map((result: any) => result.alternatives?.[0]?.transcript || '')
          .filter((t: string) => t.length > 0)
          .join('\n');
      } catch (parseError: any) {
        this.logger.error(`❌ STT 응답 파싱 오류 (${frameId}): ${parseError?.message || parseError}`);
        this.logger.error(`원시 응답 샘플: ${JSON.stringify(response).substring(0, 500)}...`);
        throw parseError;
      }

      if (transcription) {
        
        await this.llmService.callGeminiWithHistory(
          sessionId,
          `사용자 음성: ${transcription}`,
          { model: 'gemini-2.0-flash-lite' },
        );
        return transcription;
      } else {
        return null;
      }
    } catch (sttError: any) {
      this.logger.error(`❌ STT 변환 실패 (${frameId}): ${sttError?.message || sttError}`);
      if (sttError?.code !== undefined) {
        this.logger.error(`STT 오류 코드: ${sttError.code}`);
      }
      if (sttError?.details) {
        this.logger.error(`STT 오류 상세: ${sttError.details}`);
      }
      if (sttError?.stack) {
        this.logger.error(`STT 스택: ${String(sttError.stack).substring(0, 500)}...`);
      }
      this.logger.error(`STT 요청 요약: encoding=WEBM_OPUS, bytes=${audioBuffer.length}, lang=ko-KR`);
      return null;
    }
  }

  private async callLambdaForAnalysis(
    sessionId: string,
    frameId: string,
    frameUrl: string,
    timestamp: number
  ): Promise<AIVideoResponse> {
    const API_GATEWAY_URL = process.env.AI_API_GATEWAY_URL || 'https://i8o8udksg2.execute-api.ap-northeast-2.amazonaws.com/soulmate/soulmate-processor';

    const requestBody = {
      videoUrl: frameUrl,
    };

    try {
      const headers = {
        'Content-Type': 'application/json',
        'X-API-Key': process.env.AI_API_GATEWAY_KEY || 'YOUR_API_KEY',
      };

      const response = await axios.post<any>(API_GATEWAY_URL, requestBody, { headers });

      let responsePayload: LambdaFullResponse;

      if (response.data && typeof response.data.body === 'string') {
        responsePayload = JSON.parse(response.data.body);
      } else if (response.data) {
        responsePayload = response.data as LambdaFullResponse;
      } else {
        throw new Error('API Gateway 응답 데이터가 유효하지 않습니다.');
      }

      const emotions = responsePayload.frames?.[0]?.emotions && Array.isArray(responsePayload.frames[0].emotions)
        ? responsePayload.frames[0].emotions
        : [];

      const responseTimestamp = responsePayload.frames?.[0]?.timestamp || new Date().toISOString();

      return { frameId, sessionId, frameUrl, emotions, timestamp: responseTimestamp };
    } catch (error) {
      this.logger.error(`API Gateway 호출 실패: ${error}`);
      throw error;
    }
  }

  private saveEmotionData(sessionId: string, aiResponse: AIVideoResponse): void {
    const existingEmotions = this.sessionEmotions.get(sessionId);
    if (existingEmotions) {
      existingEmotions.push(aiResponse);
    } else {
      this.sessionEmotions.set(sessionId, [aiResponse]);
    }
  }

  async stopVideoStream(stopStreamDto: StopVideoStreamDto): Promise<void> {
    const { sessionId, reason } = stopStreamDto;

    if (!this.activeStreams.has(sessionId)) {
      return;
    }

    const metadata = this.activeStreams.get(sessionId);

    const segmentInterval = this.videoSegmentIntervals.get(sessionId);
    if (segmentInterval) {
      clearInterval(segmentInterval);
      this.videoSegmentIntervals.delete(sessionId);
    }

    await this.createAndUploadVideoSegment(sessionId);

    try {
      const userId = metadata?.userId;
      if (userId) {
        const finalDiary: DiaryGenerationResponse | null = await this.generateAndSaveFinalDiary(sessionId, userId);
      } else {
        this.logger.warn(`사용자 ID를 찾을 수 없어 최종 일기를 생성할 수 없습니다: ${sessionId}`);
      }
    } catch (error) {
      this.logger.error(`최종 일기 생성 중 오류 발생: ${error}`);
    }
    
    this.activeStreams.delete(sessionId);

    this.frameBuffer.delete(sessionId);
    this.segmentCounters.delete(sessionId);
    
    await this.videoS3Service.cleanupSessionFrames(sessionId);
    
  }

  async uploadCurrentSegmentToS3(sessionId: string): Promise<string | null> {
    try {
      await this.createAndUploadVideoSegment(sessionId);
      const videoSegmentNumber = this.segmentCounters.get(sessionId);
      return `영상 세그먼트 ${videoSegmentNumber} 업로드 완료`;
    } catch (error) {
      this.logger.error(`수동 세그먼트 업로드 실패: ${error}`);
      return null;
    }
  }

  getActiveStream(sessionId: string): VideoMetadata | undefined {
    return this.activeStreams.get(sessionId);
  }

  getAllActiveStreams(): VideoMetadata[] {
    return Array.from(this.activeStreams.values());
  }

  getStreamStatus(sessionId: string): VideoStreamStatus {
    if (this.activeStreams.has(sessionId)) {
      return VideoStreamStatus.STREAMING;
    }
    return VideoStreamStatus.STOPPED;
  }

  getStreamStatistics(sessionId: string): any {
    const videoFrames = this.frameBuffer.get(sessionId);
    const stream = this.activeStreams.get(sessionId);
    const videoSegmentCount = this.segmentCounters.get(sessionId);

    if (!stream) {
      return null;
    }

    const now = Date.now();
    const recentVideoFrames = videoFrames ? videoFrames.filter(f => (now - f.timestamp) < 10000) : [];

    return {
      sessionId,
      video: {
        totalFrames: videoFrames ? videoFrames.length : 0,
        recentFrames: recentVideoFrames.length,
        avgFrameRate: recentVideoFrames.length / 10,
        totalSegments: videoSegmentCount ? videoSegmentCount : 0,
        segmentUploadActive: this.videoSegmentIntervals.has(sessionId),
      },
      streamDuration: now - stream.timestamp,
      quality: stream.quality,
    };
  }

  async updateStreamQuality(sessionId: string, quality: any): Promise<void> {
    const stream = this.activeStreams.get(sessionId);
    if (!stream) {
      throw new Error(`스트림을 찾을 수 없습니다: ${sessionId}`);
    }

    stream.quality = quality;
    this.activeStreams.set(sessionId, stream);
  }

  changeSegmentUploadInterval(sessionId: string, intervalMs: number): void {
    const currentVideoInterval = this.videoSegmentIntervals.get(sessionId);
    if (currentVideoInterval) {
      clearInterval(currentVideoInterval);
    }

    const newVideoInterval = setInterval(async () => {
      await this.createAndUploadVideoSegment(sessionId);
    }, intervalMs);

    this.videoSegmentIntervals.set(sessionId, newVideoInterval);
  }

  getSegmentUploadStatus(): { sessionId: string; video: any }[] {
    const allSessions = Array.from(this.activeStreams.keys());
    return allSessions.map(sessionId => {
      const videoCount = this.segmentCounters.get(sessionId);
      return {
      sessionId,
      video: {
        active: this.videoSegmentIntervals.has(sessionId),
          segmentCount: videoCount ? videoCount : 0
      }
      };
    });
  }

  getSessionSegments(sessionId: string): { video: any } {
    const videoSegmentCount = this.segmentCounters.get(sessionId);
    const videoCount = videoSegmentCount ? videoSegmentCount : 0;
    return {
      video: {
        segmentNumber: videoCount,
        totalSegments: videoCount
      }
    };
  }

  getSessionEmotions(sessionId: string): AIVideoResponse[] {
    const emotions = this.sessionEmotions.get(sessionId);
    return emotions ? emotions : [];
  }

  getSessionEmotionSummary(sessionId: string): {
    averageEmotions: { type: string; score: number }[];
    dominantEmotions: string[];
    emotionTimeline: AIVideoResponse[];
    totalFramesAnalyzed: number;
  } {
    const emotions = this.getSessionEmotions(sessionId);

    if (emotions.length === 0) {
      return {
        averageEmotions: [],
        dominantEmotions: [],
        emotionTimeline: [],
        totalFramesAnalyzed: 0,
      };
    }

    const emotionScores: { [key: string]: number[] } = {};
    
    emotions.forEach(response => {
      response.emotions.forEach(emotion => {
        if (!emotionScores[emotion.type]) {
          emotionScores[emotion.type] = [];
        }
        emotionScores[emotion.type].push(emotion.score);
      });
    });

    const averageEmotions = Object.entries(emotionScores).map(([type, scores]) => ({
      type,
      score: scores.reduce((a, b) => a + b, 0) / scores.length,
    }));

    const dominantEmotions = averageEmotions
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(e => e.type);

    return {
      averageEmotions,
      dominantEmotions,
      emotionTimeline: emotions,
      totalFramesAnalyzed: emotions.length,
    };
  }

  async generateRealtimeDiaryFromEmotion(
    sessionId: string,
    emotions: EmotionScore[]
  ): Promise<any> {
    try {
      
      const diary = await this.llmService.generateRealtimeDiary(sessionId, emotions);
      
      this.sessionDiaries.set(sessionId, diary);
      
      return diary;
    } catch (error) {
      this.logger.error(`실시간 일기 생성 실패: ${error}`);
      throw error;
    }
  }

  async generateAndSaveFinalDiary(sessionId: string, userId: string): Promise<DiaryGenerationResponse | null> {
    try {
      const metadata = this.activeStreams.get(sessionId);
      if (!metadata) {
        this.logger.warn(`세션 메타데이터를 찾을 수 없습니다: ${sessionId}`);
        return null;
      }

      const allEmotions = this.sessionEmotions.get(sessionId) || [];
      
      if (allEmotions.length === 0) {
        this.logger.warn(`감정 데이터가 없어서 최종 일기를 생성할 수 없습니다: ${sessionId}`);
        return null;
      }

      const flattenedEmotions: EmotionScore[] = [];
      allEmotions.forEach(aiResponse => {
        flattenedEmotions.push(...aiResponse.emotions);
      });

      const emotionSums = new Map<string, number>();
      flattenedEmotions.forEach(emotion => {
        const currentSum = emotionSums.get(emotion.type) || 0;
        emotionSums.set(emotion.type, currentSum + emotion.score);
      });

      const top3Emotions = Array.from(emotionSums.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([type, score]) => ({ type, score }));
      
      const finalDiary: DiaryGenerationResponse = await this.llmService.generateFinalDiary(sessionId, top3Emotions);
      
      try {
        const emotionTypeMap = {
          [LambdaEmotionType.HAPPINESS]: EmotionType.HAPPINESS,
          [LambdaEmotionType.ANGER]: EmotionType.ANGER,
          [LambdaEmotionType.SADNESS]: EmotionType.SADNESS,
          [LambdaEmotionType.ANXIETY]: EmotionType.ANXIETY,
          [LambdaEmotionType.PANIC]: EmotionType.PANIC,
          [LambdaEmotionType.WOUND]: EmotionType.WOUND,
        };

        const savedDiary = await this.diariesService.createDiary(userId, {
          todayDiary: finalDiary.todayDiary,
          date: finalDiary.date,
          advice: finalDiary.advice,
          emotionData: top3Emotions.map(emotion => ({
            emotion: emotionTypeMap[emotion.type] || EmotionType.HAPPINESS,
            summary: `${emotion.type} 감정이 ${emotion.score.toFixed(2)}점 감지되었습니다`,
            cause: '영상 통화 중 누적된 감정 분석 결과'
          })),
          isScrap: false,
          isPublic: true,
          image: undefined,
          singURL: undefined,
          beforeId: undefined,
        });
        
      } catch (dbError) {
        this.logger.error(`일기 DB 저장 실패: ${dbError}`);
      }
      
      this.clearSessionEmotions(sessionId);
      this.sessionDiaries.delete(sessionId);
      
      return finalDiary;
    } catch (error) {
      this.logger.error(`최종 일기 생성 실패: ${error}`);
      throw error;
    }
  }

  clearSessionEmotions(sessionId: string): void {
    this.sessionEmotions.delete(sessionId);
  }

  async processVideoSegmentWithAI(
    sessionId: string,
    videoUrl: string,
    segmentNumber: number,
    startTimestamp: number,
    endTimestamp: number,
  ): Promise<AIVideoResponse> {
    
    try {
      const aiResponse = await this.callLambdaForAnalysisSegment(sessionId, videoUrl, startTimestamp, endTimestamp);

      this.saveEmotionData(sessionId, aiResponse);

      return aiResponse;
    } catch (error) {
      this.logger.error(`AI 세그먼트 분석 실패 (${sessionId}, 세그먼트 ${segmentNumber}): ${error}`);
      throw error;
    }
  }

  private async callLambdaForAnalysisSegment(
    sessionId: string,
    videoUrl: string,
    startTimestamp: number,
    endTimestamp: number,
  ): Promise<AIVideoResponse> {
    const API_GATEWAY_URL = process.env.AI_API_GATEWAY_URL || 'https://i8o8udksg2.execute-api.ap-northeast-2.amazonaws.com/soulmate/soulmate-processor';

    const requestBody = {
      videoUrl: videoUrl,
    };

    try {
      const headers = {
        'Content-Type': 'application/json',
        'X-API-Key': process.env.AI_API_GATEWAY_KEY || 'YOUR_API_KEY',
      };

      const response = await axios.post<any>(API_GATEWAY_URL, requestBody, { headers });

      let responsePayload: LambdaFullResponse;

      if (response.data && typeof response.data.body === 'string') {
        responsePayload = JSON.parse(response.data.body);
      } else if (response.data) {
        responsePayload = response.data as LambdaFullResponse;
      } else {
        throw new Error('API Gateway 응답 데이터가 유효하지 않습니다.');
      }
      
      const emotions = responsePayload.frames?.[0]?.emotions && Array.isArray(responsePayload.frames[0].emotions)
        ? responsePayload.frames[0].emotions
        : [];

      const timestamp = responsePayload.frames?.[0]?.timestamp || new Date().toISOString();

      if (emotions.length === 0) {
        throw new Error('Lambda AI 모듈에서 감정 분석 결과가 없습니다.');
      }
      return { frameId: sessionId, sessionId, frameUrl: videoUrl, emotions, timestamp };
    } catch (error) {
      this.logger.error(`API Gateway 호출 실패 (세그먼트): ${error}`);
      throw error;
    }
  }
}
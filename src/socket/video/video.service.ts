import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { SpeechClient, protos } from '@google-cloud/speech';
import {
  VideoStreamStatus,
  VideoMetadata,
  VideoFrameData,
  AIVideoResponse,
  EmotionScore,
  LambdaFullResponse,
  LambdaEmotionType,
} from './type/video.types';
import {
  StartVideoStreamDto,
  VideoFrameDto,
  StopVideoStreamDto,
  AudioFrameDto,
} from './dto/video.dto';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import axios from 'axios';
import { LLMService } from '../llm/llm.service';
import { DiariesService } from '../../diaries/diaries.service';
// --- ↓↓↓ [수정] EmotionData도 import 합니다. ↓↓↓ ---
import {
  EmotionType,
  EmotionData,
} from '../../common/databases/postgre/entity/diary.entity';
// --- ↑↑↑ [수정] ---
import { DiaryGenerationResponse } from '../llm/type/llm.types';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

// --- ↓↓↓ [추가] LLM 문자열 -> DB Enum(숫자) 변환 맵 ↓↓↓ ---
const emotionStringToEnumMap: { [key: string]: EmotionType } = {
  happiness: EmotionType.HAPPINESS, // 1
  anger: EmotionType.ANGER, // 2
  anxiety: EmotionType.ANXIETY, // 3
  neutral: EmotionType.NEUTRAL, // 4
  panic: EmotionType.PANIC, // 5
  sadness: EmotionType.SADNESS, // 6
  wound: EmotionType.WOUND, // 7
};
// --- ↑↑↑ [추가] ---

@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);
  private activeStreams = new Map<string, VideoMetadata>();
  private frameBuffer = new Map<string, VideoFrameData[]>();
  private videoSegmentIntervals = new Map<string, NodeJS.Timeout>();
  private segmentCounters = new Map<string, number>();
  // private lambdaClient: any; // 사용되지 않음
  private sessionEmotions = new Map<string, AIVideoResponse[]>();
  private sessionDiaries = new Map<string, any>();
  private speechClient: SpeechClient;
  private AI_API_GATEWAY_URL: string;

  constructor(
    private readonly videoS3Service: VideoS3Service,
    private readonly llmService: LLMService,
    private readonly diariesService: DiariesService,
    @InjectQueue('video-processing') private readonly videoQueue: Queue,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
  ) {
    this.AI_API_GATEWAY_URL =
      this.configService.get<string>('AI_API_GATEWAY_URL') ||
      'https://i8o8udksg2.execute-api.ap-northeast-2.amazonaws.com/soulmate/soulmate-processor'; // 💡 기본 URL 추가

    try {
      this.speechClient = new SpeechClient({
        projectId: process.env.GOOGLE_CLOUD_PROJECT_ID,
        keyFilename: process.env.GOOGLE_CLOUD_KEYFILE_PATH,
      });
    } catch (error) {
      this.logger.error(
        `Google Cloud Speech-to-Text 클라이언트 초기화 실패: ${error}`,
      );
      if (!process.env.GOOGLE_CLOUD_KEYFILE_PATH) {
        this.logger.warn(
          'GOOGLE_CLOUD_KEYFILE_PATH 환경변수가 설정되지 않았습니다. STT 기능이 작동하지 않을 수 있습니다.',
        );
      }
    }
  }

  async startVideoStream(
    startStreamDto: StartVideoStreamDto,
  ): Promise<VideoMetadata> {
    const { sessionId, userId, quality } = startStreamDto; // enableAudio 제거

    const metadata: VideoMetadata = {
      sessionId,
      userId,
      timestamp: Date.now(),
      quality,
      format: 'mp4',
    };

    this.activeStreams.set(sessionId, metadata);
    this.frameBuffer.set(sessionId, []);
    this.segmentCounters.set(sessionId, 0);

    this.startVideoSegmentUpload(
      sessionId,
      Number(process.env.VIDEO_SEGMENT_UPLOAD_INTERVAL_MS) || 5000, // 💡 10초는 너무 길어서 5초로 수정
    );

    return metadata;
  }

  private startVideoSegmentUpload(sessionId: string, intervalMs: number): void {
    // ... (이하 동일, 내용 생략) ...
    const segmentInterval = setInterval(async () => {
      await this.createAndUploadVideoSegment(sessionId);
    }, intervalMs);

    this.videoSegmentIntervals.set(sessionId, segmentInterval);
  }

  private async createAndUploadVideoSegment(sessionId: string): Promise<void> {
    // ... (이하 동일, 내용 생략) ...
    try {
      const frames = this.frameBuffer.get(sessionId);
      if (!frames || frames.length === 0) {
        this.logger.warn(`세션 ${sessionId}에 처리할 프레임이 없습니다. 세그먼트 업로드를 건너뜜니다.`);
        return;
      }
      const segmentNumber = (this.segmentCounters.get(sessionId) || 0) + 1;
      this.segmentCounters.set(sessionId, segmentNumber);

      const startTimestamp = frames[0].timestamp;
      const endTimestamp = frames[frames.length - 1].timestamp;
      const serializedFrames = frames.map(frame => ({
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
    // ... (이하 동일, 내용 생략) ...
    const { sessionId, frameId, frameData, timestamp, sequenceNumber } = frameDto;
    if (!this.activeStreams.has(sessionId)) {
      return;
    }
    const metadata = this.activeStreams.get(sessionId);

    const frameBuffer = Buffer.from(frameData, 'base64');
    if (frameBuffer.length === 0) {
      this.logger.warn(`세션 ${sessionId}의 비어있는 프레임 ${frameId} 수신. 무시합니다.`);
      return;
    }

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
    const frames = this.frameBuffer.get(sessionId) || [];
    frames.push(videoFrame);
    if (frames.length > (Number(process.env.VIDEO_FRAME_BUFFER_SIZE) || 300)) {
      frames.shift();
    }
    this.frameBuffer.set(sessionId, frames);
  }

  async processAudioFrame(
    audioFrameDto: AudioFrameDto,
  ): Promise<string | null> {
    // ... (이하 동일, 내용 생략) ...
    const { sessionId, frameId, audioData } = audioFrameDto;

    if (!this.activeStreams.has(sessionId)) {
      return null;
    }
    
    if (!this.speechClient) {
      this.logger.warn('[VideoService] STT Client가 초기화되지 않아 오디오 처리를 건너뜁니다.');
      return null;
    }

    const audioBuffer = Buffer.from(audioData, 'base64');

    if (audioBuffer.length < 100) {
      return null;
    }

    this.logger.debug(`[VideoService] STT API 호출 시도... (오디오 크기: ${audioBuffer.length} bytes)`);

    try {
      const audioConfig = {
        encoding:
          protos.google.cloud.speech.v1.RecognitionConfig.AudioEncoding
            .WEBM_OPUS,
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
        const sttStartTime = Date.now();
        this.logger.debug(`[LATENCY] (2) STT API 호출 시작... (ID: ${frameId})`);
        
        [response] = await (this.speechClient.recognize(request) as any);
        
        const sttEndTime = Date.now();
        this.logger.debug(`[LATENCY] (2) STT API 처리 시간: ${sttEndTime - sttStartTime}ms (ID: ${frameId})`);

      } catch (apiError: any) {
        this.logger.error(
          `❌ STT API 호출 오류 (${frameId}): ${apiError?.message || apiError}`,
        );
        throw apiError;
      }

      let transcription = '';
      try {
        transcription = response.results
          .map((result: any) => result.alternatives?.[0]?.transcript || '')
          .filter((t: string) => t.length > 0)
          .join('\n');
      } catch (parseError: any) {
        this.logger.error(
          `❌ STT 응답 파싱 오류 (${frameId}): ${parseError?.message || parseError}`,
        );
        throw parseError;
      }

      if (transcription) {
        this.logger.debug(`[VideoService] STT Transcription Result: ${transcription}`);
        await this.llmService.callGeminiWithHistory(
          sessionId,
          transcription,
          { provider: 'gemini', model: 'gemini-2.5-flash-lite' },
          'VideoService.processAudioFrame', // 💡 호출자 정보 전달
        );
        return transcription;
      } else {
        this.logger.warn(`[VideoService] STT API는 성공했으나, 변환된 텍스트가 없습니다. (Empty Result)`);
        return null;
      }
    } catch (sttError: any) {
      this.logger.error(
        `❌ STT 변환 실패 (${frameId}): ${sttError?.message || sttError}`,
      );
      return null;
    }
  }

  // private async callLambdaForAnalysis(...) // 💡 사용되지 않으므로 생략

  private saveEmotionData(sessionId: string, aiResponse: AIVideoResponse): void {
    // ... (이하 동일, 내용 생략) ...
    const existingEmotions = this.sessionEmotions.get(sessionId) || [];
    existingEmotions.push(aiResponse);
    this.sessionEmotions.set(sessionId, existingEmotions);
  }

  async stopVideoStream(stopStreamDto: StopVideoStreamDto): Promise<void> {
    const { sessionId } = stopStreamDto; // reason 제거

    if (!this.activeStreams.has(sessionId)) {
      this.logger.warn(`[VideoService] 중지 요청: 세션(${sessionId})이 활성 상태가 아님.`);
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
        this.llmService.setCurrentSessionId(sessionId); // 💡 [추가] 최종 일기 생성 전 세션 ID 설정
        await this.generateAndSaveFinalDiary(sessionId, userId);
      } else {
        this.logger.warn(
          `사용자 ID를 찾을 수 없어 최종 일기를 생성할 수 없습니다: ${sessionId}`,
        );
      }
    } catch (error) {
      this.logger.error(`최종 일기 생성 중 오류 발생: ${error}`);
      // throw error; // 💡 스트림 중단을 막지 않기 위해 throw 제거
    }

    // 세션 관련 데이터 정리
    this.activeStreams.delete(sessionId);
    this.frameBuffer.delete(sessionId);
    this.segmentCounters.delete(sessionId);
    this.clearSessionEmotions(sessionId);
    this.sessionDiaries.delete(sessionId);
    
    // --- 💡 [추가] LLM 서비스의 대화 기록 삭제 ---
    this.llmService.clearConversation(sessionId);
    // --- 💡 [추가 끝] ---

    await this.videoS3Service.cleanupSessionFrames(sessionId);
    this.logger.log(`[VideoService] 스트림 종료 및 리소스 정리 완료: ${sessionId}`);
  }

  // ... (getActiveStream, getStreamStatus 등 보조 함수 생략) ...
  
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
    const recentVideoFrames = videoFrames
      ? videoFrames.filter((f) => now - f.timestamp < 10000)
      : [];

    return {
      sessionId,
      video: {
        totalFrames: videoFrames ? videoFrames.length : 0,
        recentFrames: recentVideoFrames.length,
        avgFrameRate: recentVideoFrames.length / 10,
        totalSegments: videoSegmentCount || 0,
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
    return allSessions.map((sessionId) => {
      const videoCount = this.segmentCounters.get(sessionId);
      return {
        sessionId,
        video: {
          active: this.videoSegmentIntervals.has(sessionId),
          segmentCount: videoCount || 0,
        },
      };
    });
  }

  getSessionSegments(sessionId: string): { video: any } {
    const videoSegmentCount = this.segmentCounters.get(sessionId);
    const videoCount = videoSegmentCount || 0;
    return {
      video: {
        segmentNumber: videoCount,
        totalSegments: videoCount,
      },
    };
  }

  getSessionEmotions(sessionId: string): AIVideoResponse[] {
    return this.sessionEmotions.get(sessionId) || [];
  }

  getSessionEmotionSummary(sessionId: string): {
    averageEmotions: { type: string; score: number }[];
    dominantEmotions: string[];
    emotionTimeline: AIVideoResponse[];
    totalFramesAnalyzed: number;
  } {
    // ... (이하 동일, 내용 생략) ...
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

    emotions.forEach((response) => {
      if (response.emotions && Array.isArray(response.emotions)) {
        response.emotions.forEach((emotion) => {
          if (!emotionScores[emotion.type]) {
            emotionScores[emotion.type] = [];
          }
          emotionScores[emotion.type].push(emotion.score);
        });
      }
    });

    const averageEmotions = Object.entries(emotionScores).map(
      ([type, scores]) => ({
        type,
        score: scores.reduce((a, b) => a + b, 0) / scores.length,
      }),
    );

    const dominantEmotions = averageEmotions
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((e) => e.type);

    return {
      averageEmotions,
      dominantEmotions,
      emotionTimeline: emotions,
      totalFramesAnalyzed: emotions.length,
    };
  }

  async generateRealtimeDiaryFromEmotion(
    sessionId: string,
    emotions: EmotionScore[],
  ): Promise<any> {
    this.logger.debug(`[VideoService] generateRealtimeDiaryFromEmotion called for sessionId: ${sessionId}, emotions: ${JSON.stringify(emotions)}`);
    try {
      this.llmService.setCurrentSessionId(sessionId); // 💡 [추가] 실시간 일기 생성 전 세션 ID 설정
      // 💡 [수정] generateRealtimeDiaryStream에 호출자 정보 전달
      await this.llmService.generateRealtimeDiaryStream(
        sessionId,
        emotions
      );
      this.logger.debug(`[VideoService] Realtime Diary Stream 요청 완료`);
      
    } catch (error) {
      this.logger.error(`실시간 일기 생성 실패: ${error}`);
      try {
        this.llmService.videoGateway.server.to(sessionId).emit('diary-stream-error', { error: '실시간 일기 생성 중 오류 발생' });
      } catch (e) {
        this.logger.warn('스트림 에러 emit 실패');
      }
    }
  }

  // ---
  // ---
  // --- 💡 [수정된 핵심 로직] 💡 ---
  // ---
  // ---
  async generateAndSaveFinalDiary(
    sessionId: string,
    userId: string,
  ): Promise<DiaryGenerationResponse | null> {
    this.logger.log(
      `[VideoService] 최종 일기 생성 시작. (Session: ${sessionId}, User: ${userId})`,
    );
    try {
      // 1. Lambda (영상) 감정 분석 데이터 집계
      const allEmotions = this.sessionEmotions.get(sessionId) || [];
      this.logger.debug(
        `[VideoService] 세션(${sessionId})의 누적 Lambda 감정 프레임 수: ${allEmotions.length}`,
      );

      const flattenedEmotions: EmotionScore[] = [];
      allEmotions.forEach((aiResponse) => {
        if (aiResponse.emotions && Array.isArray(aiResponse.emotions)) {
          flattenedEmotions.push(...aiResponse.emotions);
        }
      });

      // [수정] 합계(sum)와 횟수(count)를 함께 기록
      const emotionStats = new Map<string, { sum: number; count: number }>();

      flattenedEmotions.forEach((emotion) => {
        const emotionTypeString = emotion.type as string;
        const currentStat = emotionStats.get(emotionTypeString) || { sum: 0, count: 0 };
        
        currentStat.sum += emotion.score;
        currentStat.count += 1;
        
        emotionStats.set(emotionTypeString, currentStat);
      });

      // [수정] 평균(average)을 계산하고, 평균값으로 정렬
      const top3Emotions = Array.from(emotionStats.entries())
        .map(([type, stats]) => ({
            type,
            score: stats.sum / (stats.count || 1), // 👈 평균 계산
        }))
        .sort((a, b) => b.score - a.score) // 👈 '평균값'으로 정렬
        .slice(0, 3);

      this.logger.debug(
        `[VideoService] 세션(${sessionId}) Top 3 Lambda 감정: ${JSON.stringify(
          top3Emotions,
        )}`,
      );

      // 2. LLM을 호출하여 최종 일기 (JSON) 생성 (이때 date는 KST Date 객체)
      const finalDiary: DiaryGenerationResponse =
        await this.llmService.generateFinalDiary(sessionId, top3Emotions);

      this.logger.debug(
        `[VideoService] LLM 최종 일기 생성 완료. (Date: ${finalDiary.date}, todayDiary Length: ${finalDiary.todayDiary.length}, advice Length: ${finalDiary.advice.length}, emotionData Count: ${finalDiary.emotionData.length})`,
      );
      this.logger.debug(`[VideoService] LLM Final Diary Raw Object: ${JSON.stringify(finalDiary)}`);

      // 3. 🚨 [수정] LLM 응답(문자열 감정) -> DB 형식(숫자 감정)으로 변환
      let processedEmotionData: EmotionData[] = [];

      if (finalDiary.emotionData && Array.isArray(finalDiary.emotionData)) {
        this.logger.debug(`[VideoService] Raw LLM EmotionData for processing: ${JSON.stringify(finalDiary.emotionData)}`);
        // (any) 캐스팅으로 TypeScript 오류 회피
        processedEmotionData = (finalDiary.emotionData as any[])
          .filter((llmEmotion) => {
            const isValid = llmEmotion && llmEmotion.type;
            if (!isValid) {
              this.logger.warn(`[VideoService] 필터링된 LLM Emotion (유효하지 않음): ${JSON.stringify(llmEmotion)}`);
            }
            return isValid;
          })
          .map((llmEmotion: any) => {
            this.logger.debug(`[VideoService] 매핑 중인 llmEmotion: ${JSON.stringify(llmEmotion)}`);

            // 1. EmotionType 결정 (LLM 응답의 emotion 또는 람다의 type 사용)
            const emotionString = String(llmEmotion.emotion || llmEmotion.type).toLowerCase();
            const emotionEnum = emotionStringToEnumMap[emotionString] || EmotionType.NEUTRAL;
            this.logger.debug(`[VideoService] 변환된 emotionString: ${emotionString}, 매핑된 emotionEnum: ${emotionEnum}`);

            // 2. ScoreText 결정 (LLM 응답의 다양한 점수 필드 처리)
            let rawScore: number | undefined;
            if (llmEmotion.score !== undefined) {
              rawScore = Number(llmEmotion.score);
            } else if (llmEmotion.percentage !== undefined) {
              rawScore = Number(llmEmotion.percentage);
            } else if (llmEmotion.intensity !== undefined) {
              rawScore = Number(llmEmotion.intensity);
            } else if (llmEmotion.value !== undefined) {
              rawScore = Number(llmEmotion.value);
            }
            const scoreText = rawScore !== undefined ? `${rawScore.toFixed(0)}% 감지` : '감지';
            this.logger.debug(`[VideoService] 최종 scoreText: ${scoreText}`);

            // 3. Summary 및 Cause 결정 (LLM이 제공하면 사용, 아니면 기본값 생성)
            const summary = llmEmotion.summary;
            const cause = llmEmotion.cause;

            if (summary === undefined || summary === null || String(summary).trim() === '') {
                const errorMessage = `[VideoService] LLM이 summary를 생성하지 못했거나 비어있습니다. (llmEmotion: ${JSON.stringify(llmEmotion)})`;
                this.logger.error(errorMessage);
                throw new Error(errorMessage);
            }
            if (cause === undefined || cause === null || String(cause).trim() === '') {
                const errorMessage = `[VideoService] LLM이 cause를 생성하지 못했거나 비어있습니다. (llmEmotion: ${JSON.stringify(llmEmotion)})`;
                this.logger.error(errorMessage);
                throw new Error(errorMessage);
            }

            const processed = {
              emotion: emotionEnum,
              summary: summary,
              cause: cause,
            };
            this.logger.debug(`[VideoService] 최종 processedEmotion: ${JSON.stringify(processed)}`);
            return processed;
          });
      } else {
        this.logger.warn(
          `[VideoService] LLM이 감정 데이터를 반환하지 않았습니다. (Session: ${sessionId})`,
        );
      }
      this.logger.debug(`[VideoService] Processed Emotion Data: ${JSON.stringify(processedEmotionData)}`);

      // 4. DB에 저장 (Create or Update)
      try {
        const createDiaryDto = {
          todayDiary: finalDiary.todayDiary,
          date: finalDiary.date, // 👈 [핵심] KST Date 객체를 그대로 전달
          advice: finalDiary.advice,
          emotionData: processedEmotionData,
          isScrap: false,
          isPublic: true,
          image: undefined,
          singURL: undefined,
          beforeId: undefined,
        };
        this.logger.debug(`[VideoService] CreateDiaryDto before DB Save: ${JSON.stringify(createDiaryDto)}`);
        const savedDiary = await this.diariesService.createDiary(userId, createDiaryDto);
        this.logger.log(
          `[VideoService] 최종 일기 DB 저장/업데이트 완료. (Diary ID: ${savedDiary.id})`,
        );
      } catch (dbError) {
        this.logger.error(`일기 DB 저장 실패: ${dbError}`);
        if (dbError instanceof Error) {
            this.logger.error(`DB Error Message: ${dbError.message}`);
            this.logger.error(`DB Error Stack: ${dbError.stack}`);
        } else {
            this.logger.error(`Unknown DB Error: ${JSON.stringify(dbError)}`);
        }
      }

      // 5. (참고) 세션 데이터 정리는 stopVideoStream에서 수행
      // this.clearSessionEmotions(sessionId);
      // this.sessionDiaries.delete(sessionId);

      return finalDiary;
    } catch (error) {
      this.logger.error(`최종 일기 생성 실패: ${error}`);
      throw error;
    }
  }
  // ---
  // --- 💡 [수정된 핵심 로직 끝] 💡 ---
  // ---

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
    // ... (이하 동일, 내용 생략) ...
    try {
      const aiResponse = await this.callLambdaForAnalysisSegment(
        sessionId,
        videoUrl,
        startTimestamp,
        endTimestamp,
      );
      this.logger.debug(`[VideoService] processVideoSegmentWithAI result: ${JSON.stringify(aiResponse)}`);

      if (aiResponse.emotions && aiResponse.emotions.length > 0) {
        this.saveEmotionData(sessionId, aiResponse);
      } else {
        this.logger.warn(`[VideoService] AI 세그먼트(Seg: ${segmentNumber})에서 감정 데이터가 반환되지 않음.`);
      }

      return aiResponse;
    } catch (error) {
      this.logger.error(
        `AI 세그먼트 분석 실패 (${sessionId}, 세그먼트 ${segmentNumber}): ${error}`,
      );
      throw error;
    }
  }

  private async callLambdaForAnalysisSegment(
    sessionId: string,
    videoUrl: string, // 👈 'https://...' URL이 여기로 들어옵니다.
    startTimestamp: number,
    endTimestamp: number,
  ): Promise<AIVideoResponse> {
    // ... (이하 동일, 내용 생략) ...
    this.logger.debug(`[VideoService] callLambdaForAnalysisSegment called with videoUrl: ${videoUrl}`);
    const API_GATEWAY_URL = this.AI_API_GATEWAY_URL; // 💡 생성자에서 주입받은 URL 사용

    const s3Uri = videoUrl.replace(
        /^https:\/\/([^.]+)\.s3\.[^.]+\.amazonaws\.com\/(.*)$/, // 💡 유연한 S3 URI 변환
        's3://$1/$2'
    );
    
    if (!s3Uri.startsWith('s3://')) {
        this.logger.error(`S3 URI 변환 실패: ${videoUrl}`);
        throw new Error('S3 URI 변환에 실패했습니다.');
    }

    const requestBody = {
      videoUrl: s3Uri,
    };

    this.logger.debug(`[VideoService] Lambda Request Body: ${JSON.stringify(requestBody)}`);
    try {
      const headers = {
        'Content-Type': 'application/json',
      };
      
      const lambdaStartTime = Date.now();
      this.logger.debug(`[LATENCY] (1) Lambda API 호출 시작... (URI: ${s3Uri})`);
      
      const response = await axios.post<any>(API_GATEWAY_URL, requestBody, { headers });
      
      const lambdaEndTime = Date.now();
      this.logger.debug(`[LATENCY] (1) Lambda API 처리 시간: ${lambdaEndTime - lambdaStartTime}ms`);

      let responsePayload: LambdaFullResponse; 
      this.logger.debug(`[VideoService] Lambda Raw Response Data: ${JSON.stringify(response.data)}`);
      
      // 💡 [추가] Lambda 응답 파싱 강화
      if (response.data && typeof response.data.body === 'string') {
        try {
            responsePayload = JSON.parse(response.data.body) as LambdaFullResponse;
        } catch (parseError) {
            this.logger.error(`Lambda 응답 (body 문자열) 파싱 실패: ${parseError}`);
            responsePayload = response.data as LambdaFullResponse;
        }
      } else if (response.data) {
        responsePayload = response.data as LambdaFullResponse;
      } else {
        this.logger.error(`API Gateway 응답 데이터가 유효하지 않습니다.`);
        throw new Error('API Gateway 응답 데이터가 유효하지 않습니다.');
      }
      
      const summaryFromLambda =
        responsePayload.summary && Array.isArray(responsePayload.summary)
          ? responsePayload.summary
          : [];

      const emotionsForNest: EmotionScore[] = summaryFromLambda.map(
        (emotion) => ({
          type: emotion.type as LambdaEmotionType, 
          score: emotion.avg_score, 
        }),
      );
      const timestamp = new Date().toISOString(); 
      return {
        frameId: `${sessionId}-${startTimestamp}`, // 💡 고유 ID 생성
        sessionId,
        frameUrl: videoUrl,
        emotions: emotionsForNest, 
        timestamp,
      };
    } catch (error) {
      this.logger.error(`API Gateway 호출 실패 (세그먼트): ${error}`);
      if (axios.isAxiosError(error) && error.response) {
        this.logger.error(`Axios Error Details: ${JSON.stringify(error.response.data)}`);
      }
      throw error;
    }
  }
}
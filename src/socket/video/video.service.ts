import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { SpeechClient, protos } from '@google-cloud/speech'; // protos 임포트 추가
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
import { DiaryGenerationResponse } from '../llm/type/llm.types'; // Import DiaryGenerationResponse


@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);
  private activeStreams = new Map<string, VideoMetadata>();
  private frameBuffer = new Map<string, VideoFrameData[]>();
  // private audioBuffer = new Map<string, AudioFrameData[]>(); // 음성 버퍼 제거
  private videoSegmentIntervals = new Map<string, NodeJS.Timeout>();
  // private audioSegmentIntervals = new Map<string, NodeJS.Timeout>(); // 음성 세그먼트 인터벌 제거
  private segmentCounters = new Map<string, number>();
  // private audioSegmentCounters = new Map<string, number>(); // 음성 세그먼트 카운터 제거
  private lambdaClient: any; // LambdaClient 대신 axios 사용
  private sessionEmotions = new Map<string, AIVideoResponse[]>(); // 세션별 감정 데이터 저장
  private sessionDiaries = new Map<string, any>(); // 세션별 실시간 일기 저장
  private speechClient: SpeechClient; // SpeechClient 인스턴스 추가

  constructor(
    private readonly videoS3Service: VideoS3Service,
    private readonly llmService: LLMService,
    private readonly diariesService: DiariesService,
    @InjectQueue('video-processing') private readonly videoQueue: Queue,
  ) {
    // Google Cloud Speech-to-Text 클라이언트 초기화
    try {
      this.speechClient = new SpeechClient({
        projectId: process.env.GOOGLE_CLOUD_PROJECT_ID, // 환경 변수 사용
        keyFilename: process.env.GOOGLE_CLOUD_KEYFILE_PATH, // 환경 변수 사용
      });
      this.logger.debug('Google Cloud Speech-to-Text 클라이언트 초기화 완료');
    } catch (error) {
      this.logger.error(`Google Cloud Speech-to-Text 클라이언트 초기화 실패: ${error}`);
      // 초기화 실패 시 서비스가 동작하지 않을 수 있으므로, 적절한 에러 처리 또는 폴백 로직 추가 필요
      throw error; // 서비스 시작을 중단하여 설정 오류를 명확히 알림
    }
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
    // this.audioBuffer.set(sessionId, []); // 음성 버퍼 제거
    this.segmentCounters.set(sessionId, 0);
    // this.audioSegmentCounters.set(sessionId, 0); // 음성 세그먼트 카운터 제거

    // LLM 대화 세션 초기화
    const systemPrompt = `당신은 공감 능력이 뛰어난 AI 친구입니다. 사용자의 감정을 이해하고, 따뜻하게 대화하며, 하루를 정리하는 일기를 작성해주세요.`;
    this.llmService.initializeConversation(sessionId, systemPrompt);

    // 영상 세그먼트 생성 및 업로드 시작 (환경 변수 사용)
    this.startVideoSegmentUpload(sessionId, Number(process.env.VIDEO_SEGMENT_UPLOAD_INTERVAL_MS) || 10000);
    // this.startAudioSegmentUpload(sessionId, Number(process.env.AUDIO_SEGMENT_UPLOAD_INTERVAL_MS) || 10000); // 음성 세그먼트 생성 및 업로드 제거

    this.logger.debug(`영상+음성 스트림 시작: ${sessionId} (사용자: ${userId})`);
    return metadata;
  }

  // 10초마다 영상 세그먼트 생성 및 업로드
  private startVideoSegmentUpload(sessionId: string, intervalMs: number): void {
    const segmentInterval = setInterval(async () => {
      await this.createAndUploadVideoSegment(sessionId);
    }, intervalMs); // 10초마다

    this.videoSegmentIntervals.set(sessionId, segmentInterval);
    this.logger.debug(`영상 세그먼트 업로드 스케줄 시작: ${sessionId} (${intervalMs / 1000}초 간격)`);
  }

  // 10초마다 음성 세그먼트 생성 및 업로드
  // private startAudioSegmentUpload(sessionId: string, intervalMs: number): void {
  //   const segmentInterval = setInterval(async () => {
  //     await this.createAndUploadAudioSegment(sessionId);
  //   }, intervalMs); // 10초마다
  //   this.audioSegmentIntervals.set(sessionId, segmentInterval);
  //   this.logger.debug(`음성 세그먼트 업로드 스케줄 시작: ${sessionId} (${intervalMs / 1000}초 간격)`);
  // }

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

      this.logger.debug(`📤 [Queue] 영상 세그먼트 작업 추가됨: ${sessionId} 세그먼트 ${segmentNumber} (${segmentFrames.length}개 프레임)`);

      // 업로드된 프레임들은 버퍼에서 제거 (메모리 절약)
      const remainingFrames = frames.filter(frame => frame.timestamp > endTimestamp);
      this.frameBuffer.set(sessionId, remainingFrames);

    } catch (error) {
      this.logger.error(`영상 세그먼트 작업 추가 실패 (${sessionId}): ${error}`);
    }
  }

  // 10초 음성 세그먼트 생성 및 업로드 (Bull Queue 사용)
  // private async createAndUploadAudioSegment(sessionId: string): Promise<void> {
  //   try {
  //     const frames = this.audioBuffer.get(sessionId);
  //     if (!frames) {
  //       this.logger.debug(`음성 세그먼트 생성할 프레임이 없습니다: ${sessionId}`);
  //       return;
  //     }
  //     if (frames.length === 0) {
  //       this.logger.debug(`음성 세그먼트 생성할 프레임이 없습니다: ${sessionId}`);
  //       return;
  //     }

  //     const currentTime = Date.now();
  //     const tenSecondsAgo = currentTime - 10000;
  //     const segmentFrames = frames.filter(frame => frame.timestamp >= tenSecondsAgo);

  //     if (segmentFrames.length === 0) {
  //       this.logger.debug(`10초 구간에 음성 프레임이 없습니다: ${sessionId}`);
  //       return;
  //     }

  //     const segmentNumber = this.audioSegmentCounters.get(sessionId) + 1;
  //     this.audioSegmentCounters.set(sessionId, segmentNumber);
      
  //     const startTimestamp = segmentFrames[0].timestamp;
  //     const endTimestamp = segmentFrames[segmentFrames.length - 1].timestamp;

  //     // Buffer를 Base64로 직렬화
  //     const serializedFrames = segmentFrames.map(frame => ({
  //       ...frame,
  //       audioBuffer: frame.audioBuffer.toString('base64') // Buffer -> Base64
  //     }));

  //     // Queue에 작업 추가 (블로킹 없음!)
  //     await this.videoQueue.add('merge-audio', {
  //       sessionId,
  //       frames: serializedFrames,
  //       segmentNumber,
  //       startTimestamp,
  //       endTimestamp,
  //       format: 'webm'
  //     });

  //     this.logger.debug(`📤 [Queue] 음성 세그먼트 작업 추가됨: ${sessionId} 세그먼트 ${segmentNumber} (${segmentFrames.length}개 프레임)`);

  //     // 업로드된 프레임들은 버퍼에서 제거
  //     const remainingFrames = frames.filter(frame => frame.timestamp > endTimestamp);
  //     this.audioBuffer.set(sessionId, remainingFrames);

  //   } catch (error) {
  //     this.logger.error(`음성 세그먼트 작업 추가 실패 (${sessionId}): ${error}`);
  //   }
  // }

  // FFmpeg 병합과 음성 병합은 video-processing.processor.ts로 이동됨

  // 영상 프레임 처리
  async processVideoFrame(frameDto: VideoFrameDto): Promise<void> {
    const { sessionId, frameId, frameData, timestamp, sequenceNumber } = frameDto;

    if (!this.activeStreams.has(sessionId)) {
      this.logger.debug(`비활성 스트림 또는 이미 처리된 세션 (영상): ${sessionId}`);
      return; // 활성화된 스트림이 없으면 처리하지 않고 리턴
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

    // 프레임 버퍼에 저장 (최대 프레임 수 환경 변수 사용)
    const frames = this.frameBuffer.get(sessionId);
    frames.push(videoFrame);
    if (frames.length > (Number(process.env.VIDEO_FRAME_BUFFER_SIZE) || 300)) {
      frames.shift(); // 오래된 프레임 제거
    }

    // this.logger.debug(`영상 프레임 처리 완료: ${frameId} (세션: ${sessionId})`); // 제거
  }

  // 음성 프레임 처리
  async processAudioFrame(audioFrameDto: AudioFrameDto): Promise<string | null> {
    this.logger.debug(`▶️ processAudioFrame 시작: ${audioFrameDto.frameId}, 세션: ${audioFrameDto.sessionId}`);
    const { sessionId, frameId, audioData, timestamp, sequenceNumber, format } = audioFrameDto;

    if (!this.activeStreams.has(sessionId)) {
      this.logger.debug(`비활성 스트림 또는 이미 처리된 세션 (음성): ${sessionId}`);
      return null; // 활성화된 스트림이 없으면 처리하지 않고 리턴
    }

    // Base64 디코딩하여 Buffer로 변환
    const audioBuffer = Buffer.from(audioData, 'base64');
    this.logger.debug(`🎤 수신된 오디오 버퍼 크기: ${audioBuffer.length} bytes, 세션: ${sessionId}`);

    // 너무 작은 버퍼는 STT 요청 스킵 (무음/불완전 청크 방지)
    if (audioBuffer.length < 8000) {
      this.logger.debug(`⏭️ STT 요청 스킵(버퍼 작음): ${frameId} (${audioBuffer.length} bytes)`);
      return null;
    }

    // ===================================
    // 🎤 Speech-to-Text (STT) 변환 로직 시작
    // ===================================
    try {
      const audioConfig = {
        encoding: protos.google.cloud.speech.v1.RecognitionConfig.AudioEncoding.WEBM_OPUS, // 명시적 타입 지정
        sampleRateHertz: 48000, // Opus 샘플레이트 명시 (오류 방지)
        languageCode: 'ko-KR', // 한국어 설정
        enableAutomaticPunctuation: true,
      };

      const audio = { content: audioBuffer.toString('base64') };

      const request = {
        audio: audio,
        config: audioConfig,
      };

      this.logger.debug(`🎤 STT 요청 시작: ${frameId} (인코딩: ${audioConfig.encoding}, 샘플레이트: ${audioConfig.sampleRateHertz})`);

      let response;
      try {
        [response] = await (this.speechClient.recognize(request) as any); // as any로 타입 문제 회피
        this.logger.debug(`🎤 STT 원시 응답 수신 (${frameId}): ${JSON.stringify(response).substring(0, 200)}...`);
      } catch (apiError: any) {
        // STT API 레벨 오류 상세 로깅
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
        this.logger.debug(`🎤 STT 파싱된 텍스트 (${frameId}): "${transcription.substring(0, 100)}" (길이: ${transcription.length})`);
      } catch (parseError: any) {
        this.logger.error(`❌ STT 응답 파싱 오류 (${frameId}): ${parseError?.message || parseError}`);
        this.logger.error(`원시 응답 샘플: ${JSON.stringify(response).substring(0, 500)}...`);
        throw parseError;
      }

      if (transcription) {
        this.logger.debug(`✅ STT 변환 완료 (${frameId}): "${transcription}"`);
        
        // LLM 서비스에 STT 변환 결과 전달 (대화에 추가)
        await this.llmService.callGeminiWithHistory(
          sessionId,
          `사용자 음성: ${transcription}`,
          { model: 'gemini-2.0-flash' },
        );
        this.logger.debug(`💬 STT 텍스트 LLM에 전달 완료: ${sessionId}`);
        return transcription;
      } else {
        this.logger.debug(`⚠️ STT 변환 결과 없음: ${frameId}`);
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
    // ===================================
    // 🎤 Speech-to-Text (STT) 변환 로직 끝
    // ===================================

    // 기존 음성 버퍼 관련 로직은 STT로 직접 처리하므로 제거하거나 주석 처리합니다.
    // const audioFrame: AudioFrameData = {
    //   frameId,
    //   sessionId,
    //   timestamp,
    //   audioBuffer,
    //   metadata: {
    //     format: format ? format : (process.env.AUDIO_FORMAT || 'webm'),
    //     sampleRate: Number(process.env.AUDIO_SAMPLE_RATE) || 44100, // 기본값
    //     channels: Number(process.env.AUDIO_CHANNELS) || 1, // 기본값
    //     sequenceNumber
    //   }
    // };

    // // 음성 버퍼에 저장 (최대 프레임 수 환경 변수 사용)
    // const frames = this.audioBuffer.get(sessionId);
    // frames.push(audioFrame);
    // if (frames.length > (Number(process.env.AUDIO_FRAME_BUFFER_SIZE) || 300)) {
    //   frames.shift(); // 오래된 프레임 제거
    // }

    // this.logger.debug(`음성 프레임 처리 완료: ${frameId} (세션: ${sessionId})`); // 제거
  }

  // AI 서버로 프레임 전송 (S3 업로드 + Lambda 호출)
  // async sendFrameToAI(sessionId: string, frameId: string): Promise<AIVideoResponse> {
  //   const frames = this.frameBuffer.get(sessionId);
  //   const frame = frames?.find(f => f.frameId === frameId);

  //   if (!frame) {
  //     throw new Error(`프레임을 찾을 수 없습니다: ${frameId}`);
  //   }

  //   try {
  //     // 1단계: 프레임을 S3에 업로드
  //     const frameUrl = await this.uploadFrameToS3(sessionId, frameId, frame);

  //     // 2단계: S3 URL을 Lambda로 전송하여 AI 분석
  //     const aiResponse = await this.callLambdaForAnalysis(sessionId, frameId, frameUrl, frame.timestamp);

  //     // 3단계: 감정 데이터 저장 (세션별 누적)
  //     this.saveEmotionData(sessionId, aiResponse);

  //     return aiResponse;
  //   } catch (error) {
  //     this.logger.error(`AI 분석 실패: ${error}`);
  //     throw error;
  //   }
  // }

  // 프레임을 S3에 업로드
  // private async uploadFrameToS3(
  //   sessionId: string,
  //   frameId: string,
  //   frame: VideoFrameData
  // ): Promise<string> {
  //   this.logger.debug(`🔼 S3 업로드 시작: ${frameId}`);
    
  //   const frameUrl = await this.videoS3Service.uploadFrameForAnalysis(
  //     sessionId,
  //     frameId,
  //     frame.frameBuffer,
  //     frame.timestamp
  //   );

  //   this.logger.debug(`✅ S3 업로드 완료: ${frameId} -> ${frameUrl}`);
  //   return frameUrl;
  // }

  // Lambda로 AI 분석 요청
  private async callLambdaForAnalysis(
    sessionId: string,
    frameId: string,
    frameUrl: string,
    timestamp: number
  ): Promise<AIVideoResponse> {
    // 🚀 실제 API Gateway 호출
    const API_GATEWAY_URL = process.env.AI_API_GATEWAY_URL || 'https://i8o8udksg2.execute-api.ap-northeast-2.amazonaws.com/soulmate/soulmate-processor'; // API Gateway 엔드포인트

    const requestBody = {
      videoUrl: frameUrl, // S3 URL을 videoUrl 필드로 전송 (필드명 수정)
    };

    this.logger.debug(`🤖 API Gateway 호출 시작: ${frameId} (URL: ${API_GATEWAY_URL}, videoUrl: ${frameUrl})`); // 로그 출력도 수정

    try {
      const headers = {
        'Content-Type': 'application/json',
        'X-API-Key': process.env.AI_API_GATEWAY_KEY || 'YOUR_API_KEY', // API Gateway Key 헤더 추가
      };

      const response = await axios.post<any>(API_GATEWAY_URL, requestBody, { headers });

      this.logger.debug(`📥 API Gateway 원시 응답 (response.data): ${JSON.stringify(response.data)}`);

      let responsePayload: LambdaFullResponse;

      // Lambda Proxy 통합 또는 Lambda 통합 모두 지원하도록 처리
      if (response.data && typeof response.data.body === 'string') {
        // Lambda 통합 (body가 JSON 문자열로 래핑된 경우)
        responsePayload = JSON.parse(response.data.body);
      } else if (response.data) {
        // Lambda 프록시 통합 (response.data 자체가 파싱된 JSON 객체인 경우)
        responsePayload = response.data as LambdaFullResponse;
      } else {
        throw new Error('API Gateway 응답 데이터가 유효하지 않습니다.');
      }

      // AI 응답 파싱 (emotions와 timestamp만 반환)
      const emotions = responsePayload.frames?.[0]?.emotions && Array.isArray(responsePayload.frames[0].emotions)
        ? responsePayload.frames[0].emotions
        : []; // 감정 데이터가 없는 경우 빈 배열 반환

      const responseTimestamp = responsePayload.frames?.[0]?.timestamp || new Date().toISOString();

      const emotionLog = emotions.length > 0 
        ? `${emotions[0].type}(${(emotions[0].score * 100).toFixed(0)}%)`
        : '감정 분석 결과 없음';
      this.logger.debug(`✅ API Gateway 분석 완료: ${frameId} - 감정: ${emotionLog}`);

      return { frameId, sessionId, frameUrl, emotions, timestamp: responseTimestamp };
    } catch (error) {
      this.logger.error(`API Gateway 호출 실패: ${error}`);
      throw error; // 에러 발생 시 상위로 던짐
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
    this.logger.verbose(`💾 감정 데이터 저장: ${sessionId} (누적: ${count}개)`);
  }

  // 영상+음성 스트림 중지
  async stopVideoStream(stopStreamDto: StopVideoStreamDto): Promise<void> {
    const { sessionId, reason } = stopStreamDto;

    if (!this.activeStreams.has(sessionId)) {
      this.logger.debug(`비활성 스트림 또는 이미 처리된 세션: ${sessionId}`);
      return;
    }

    // 메타데이터를 먼저 가져와서 finalDiary 생성에 사용
    const metadata = this.activeStreams.get(sessionId);

    // 영상 세그먼트 업로드 인터벌 중지
    const segmentInterval = this.videoSegmentIntervals.get(sessionId);
    if (segmentInterval) {
      clearInterval(segmentInterval);
      this.videoSegmentIntervals.delete(sessionId);
      this.logger.debug(`영상 세그먼트 업로드 스케줄 중지: ${sessionId}`);
    }

    // 음성 세그먼트 업로드 인터벌 중지
    // const audioSegmentInterval = this.audioSegmentIntervals.get(sessionId);
    // if (audioSegmentInterval) {
    //   clearInterval(audioSegmentInterval);
    //   this.audioSegmentIntervals.delete(sessionId);
    //   this.logger.debug(`음성 세그먼트 업로드 스케줄 중지: ${sessionId}`);
    // }

    // 마지막 세그먼트들 생성 및 업로드
    await this.createAndUploadVideoSegment(sessionId);
    // await this.createAndUploadAudioSegment(sessionId); // 음성 세그먼트 업로드 제거

    // 🎯 최종 일기 생성 (세션 종료 시) - activeStreams가 삭제되기 전에 호출
    try {
      // metadata가 undefined가 아닐 경우에만 userId를 전달
      const userId = metadata?.userId;
      if (userId) {
        const finalDiary: DiaryGenerationResponse | null = await this.generateAndSaveFinalDiary(sessionId, userId);
        if (finalDiary?.todayDiary) { // finalDiary가 null이 아니고 todayDiary 속성이 있는 경우에만 로깅
          this.logger.debug(`📖 최종 일기가 생성되었습니다: ${sessionId}`);
          // TODO: Gateway를 통해 프론트에 최종 일기 전송
          // this.server.to(sessionId).emit('final-diary', finalDiary);
        }
      } else {
        this.logger.warn(`사용자 ID를 찾을 수 없어 최종 일기를 생성할 수 없습니다: ${sessionId}`);
      }
    } catch (error) {
      this.logger.error(`최종 일기 생성 중 오류 발생: ${error}`);
    }
    
    // 최종 일기 생성 후 세션 삭제
    this.activeStreams.delete(sessionId); // 여기서 세션 삭제

    // 나머지 세션 정리
    this.frameBuffer.delete(sessionId);
    // this.audioBuffer.delete(sessionId); // 음성 버퍼 제거
    this.segmentCounters.delete(sessionId);
    // this.audioSegmentCounters.delete(sessionId); // 음성 세그먼트 카운터 제거
    
    // S3 세션 폴더 정리 (선택사항)
    await this.videoS3Service.cleanupSessionFrames(sessionId);
    
    const stopReason = reason ? reason : '사용자 요청';
    this.logger.debug(`영상+음성 스트림 중지: ${sessionId} (이유: ${stopReason})`);
  }

  // 수동으로 현재 세그먼트 S3에 업로드
  async uploadCurrentSegmentToS3(sessionId: string): Promise<string | null> {
    try {
      await this.createAndUploadVideoSegment(sessionId);
      // await this.createAndUploadAudioSegment(sessionId); // 음성 세그먼트 생성 및 업로드 제거
      const videoSegmentNumber = this.segmentCounters.get(sessionId);
      // const audioSegmentNumber = this.audioSegmentCounters.get(sessionId); // 음성 세그먼트 카운터 제거
      this.logger.debug(`수동 세그먼트 업로드 완료: ${sessionId} 영상 ${videoSegmentNumber}`);
      return `영상 세그먼트 ${videoSegmentNumber} 업로드 완료`;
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

  // 스트림 품질 업데이트
  async updateStreamQuality(sessionId: string, quality: any): Promise<void> {
    const stream = this.activeStreams.get(sessionId);
    if (!stream) {
      throw new Error(`스트림을 찾을 수 없습니다: ${sessionId}`);
    }

    stream.quality = quality;
    this.activeStreams.set(sessionId, stream);
    
    this.logger.debug(`스트림 품질 업데이트: ${sessionId} - ${quality.width}x${quality.height}@${quality.frameRate}fps`);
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

    this.logger.debug(`영상+음성 세그먼트 업로드 간격 변경: ${sessionId} -> ${intervalMs}ms`);
  }

  // 모든 세션의 세그먼트 업로드 상태 조회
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

  // 특정 세션의 세그먼트 목록 조회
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

  // ========== 감정 데이터 관련 메서드 ==========

  // 세션의 감정 데이터 가져오기
  getSessionEmotions(sessionId: string): AIVideoResponse[] {
    const emotions = this.sessionEmotions.get(sessionId);
    return emotions ? emotions : [];
  }

  // 세션의 음성 데이터 가져오기 (텍스트 변환용)
  // getSessionAudioFrames(sessionId: string): AudioFrameData[] {
  //   const audioFrames = this.audioBuffer.get(sessionId);
  //   return audioFrames ? audioFrames : [];
  // }

  // 세션의 전체 음성 데이터를 하나의 Buffer로 병합
  // getSessionAudioBuffer(sessionId: string): Buffer {
  //   const audioFrames = this.getSessionAudioFrames(sessionId);
  //   if (audioFrames.length === 0) {
  //     return Buffer.alloc(0);
  //   }
  //   
  //   const buffers = audioFrames.map(frame => frame.audioBuffer);
  //   const mergedBuffer = Buffer.concat(buffers);
  //   
  //   this.logger.debug(
  //     `🎤 음성 데이터 병합: ${sessionId} - ${audioFrames.length}개 프레임, 총 ${mergedBuffer.length} bytes`
  //   );
  //   
  //   return mergedBuffer;
  // }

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
        averageEmotions: [],
        dominantEmotions: [],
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

    this.logger.debug(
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
      this.logger.verbose(`📝 실시간 일기 생성 요청: ${sessionId}`);
      this.logger.verbose(`LLM에 전달되는 실시간 감정 데이터: ${JSON.stringify(emotions)}`); // 추가
      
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
  async generateAndSaveFinalDiary(sessionId: string, userId: string): Promise<DiaryGenerationResponse | null> {
    try {
      // 세션 메타데이터에서 userId 가져오기
      const metadata = this.activeStreams.get(sessionId);
      if (!metadata) {
        this.logger.warn(`세션 메타데이터를 찾을 수 없습니다: ${sessionId}`);
        return null;
      }

      // 누적된 모든 감정 데이터 가져오기
      const allEmotions = this.sessionEmotions.get(sessionId) || [];
      this.logger.verbose(`LLM에 전달되는 최종 원시 감정 데이터 (allEmotions): ${JSON.stringify(allEmotions).substring(0, 500)}...`);
      
      if (allEmotions.length === 0) {
        this.logger.warn(`감정 데이터가 없어서 최종 일기를 생성할 수 없습니다: ${sessionId}`);
        return null;
      }

      // 감정 데이터를 평탄화
      const flattenedEmotions: EmotionScore[] = [];
      allEmotions.forEach(aiResponse => {
        flattenedEmotions.push(...aiResponse.emotions);
      });
      this.logger.verbose(`LLM에 전달되는 평탄화된 감정 데이터 (flattenedEmotions): ${JSON.stringify(flattenedEmotions).substring(0, 500)}...`);

      this.logger.verbose(`📝 최종 일기 생성 시작: ${sessionId} (감정 데이터: ${flattenedEmotions.length}개)`);
      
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
      
      this.logger.verbose(`LLM에 전달되는 최종 감정 데이터: ${JSON.stringify(top3Emotions)}`); // 이동
      this.logger.verbose(`📊 최종 감정 분석 (상위 3개): ${top3Emotions.map(e => `${e.type}(${e.score.toFixed(2)})`).join(', ')}`);
      
      // 최종 일기 생성 (대화 내역 기반)
      const finalDiary: DiaryGenerationResponse = await this.llmService.generateFinalDiary(sessionId, top3Emotions);
      
      this.logger.verbose(`✅ 최종 일기 생성 완료: ${sessionId}`);
      
      // 📁 DB에 저장 (AI 반환값을 DB 형식으로 변환)
try {
        const emotionTypeMap = {
          [LambdaEmotionType.HAPPINESS]: EmotionType.HAPPY,
          [LambdaEmotionType.ANGER]: EmotionType.ANGRY,
          [LambdaEmotionType.SADNESS]: EmotionType.SAD,
          [LambdaEmotionType.ANXIETY]: EmotionType.FEAR,
          [LambdaEmotionType.PANIC]: EmotionType.FEAR,
          [LambdaEmotionType.WOUND]: EmotionType.SAD,
        };

        // 이제 finalDiary가 유효하다는 것을 알기 때문에 아래 코드는 안전합니다.
        const savedDiary = await this.diariesService.createDiary(userId, {
          todayDiary: finalDiary.todayDiary, // ✅ 이제 에러 안 남
          date: finalDiary.date,             // ✅ 이제 에러 안 남
          advice: finalDiary.advice,           // ✅ 이제 에러 안 남
          emotionData: top3Emotions.map(emotion => ({
            emotion: emotionTypeMap[emotion.type] || EmotionType.HAPPY,
            summary: `${emotion.type} 감정이 ${emotion.score.toFixed(2)}점 감지되었습니다`,
            cause: '영상 통화 중 누적된 감정 분석 결과'
          })),
          isScrap: false,
          isPublic: true,
          image: undefined,
          singURL: undefined,
          beforeId: undefined,
        });
        
        this.logger.verbose(`💾 일기 DB 저장 완료: ${sessionId} (일기 ID: ${savedDiary.id})`);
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
    this.logger.debug(`🗑️ 세션 감정 데이터 삭제: ${sessionId}`);
  }

  // 새로운 메서드: 영상 세그먼트 URL을 받아 AI 분석 요청
  async processVideoSegmentWithAI(
    sessionId: string,
    videoUrl: string,
    segmentNumber: number,
    startTimestamp: number,
    endTimestamp: number,
  ): Promise<AIVideoResponse> {
    this.logger.debug(`🤖 AI 분석 요청 (세그먼트): ${sessionId} 세그먼트 ${segmentNumber} (URL: ${videoUrl})`);
    
    try {
      // 람다로 AI 분석 요청
      const aiResponse = await this.callLambdaForAnalysisSegment(sessionId, videoUrl, startTimestamp, endTimestamp);

      // 감정 데이터 저장
      this.saveEmotionData(sessionId, aiResponse);

      return aiResponse;
    } catch (error) {
      this.logger.error(`AI 세그먼트 분석 실패 (${sessionId}, 세그먼트 ${segmentNumber}): ${error}`);
      throw error;
    }
  }

  // Lambda로 AI 분석 요청 (세그먼트용) - 기존 callLambdaForAnalysis와 유사
  private async callLambdaForAnalysisSegment(
    sessionId: string,
    videoUrl: string,
    startTimestamp: number,
    endTimestamp: number,
  ): Promise<AIVideoResponse> {
    const API_GATEWAY_URL = process.env.AI_API_GATEWAY_URL || 'https://i8o8udksg2.execute-api.ap-northeast-2.amazonaws.com/soulmate/soulmate-processor'; 

    const requestBody = {
      videoUrl: videoUrl, // 세그먼트 URL 전송
      // sessionId: sessionId,       // 람다 배포판이 받지 않으므로 제거
      // startTimestamp: startTimestamp, // 람다 배포판이 받지 않으므로 제거
      // endTimestamp: endTimestamp    // 람다 배포판이 받지 않으므로 제거
    };

    this.logger.debug(`🤖 API Gateway 호출 시작 (세그먼트): (URL: ${API_GATEWAY_URL}, videoUrl: ${videoUrl})`);

    try {
      const headers = {
        'Content-Type': 'application/json',
        'X-API-Key': process.env.AI_API_GATEWAY_KEY || 'YOUR_API_KEY',
      };

      const response = await axios.post<any>(API_GATEWAY_URL, requestBody, { headers });

      this.logger.debug(`📥 API Gateway 원시 응답 (세그먼트, response.data): ${JSON.stringify(response.data)}`);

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

      const emotionLog = emotions.length > 0 
        ? `${emotions[0].type}(${(emotions[0].score * 100).toFixed(0)}%)`
        : '감정 분석 결과 없음';
      this.logger.debug(`✅ API Gateway 분석 완료 (세그먼트): 감정: ${emotionLog}, emotions 길이: ${emotions.length}, 내용: ${JSON.stringify(emotions)}`); // log로 변경 및 상세 정보 추가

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
import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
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
  WaitingQueueItem,
  SessionStatistics,
  SegmentUploadStatus,
  SessionSegments,
  SessionEmotionSummary,
  LambdaRequestBody,
  LambdaResponseData,
  VideoQuality,
  SerializedVideoFrameData,
} from './type/video.types';
import {
  StartVideoStreamDto,
  VideoFrameDto,
  StopVideoStreamDto,
  AudioFrameDto,
} from './dto/video.dto';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import axios from 'axios';
import { Agent as HttpsAgent } from 'https';
import { LLMService } from '../llm/llm.service';
import { DiariesService } from '../../diaries/diaries.service';
import {
  EmotionType,
  EmotionData,
} from '../../common/databases/postgre/entity/diary.entity';
import { DiaryGenerationResponse } from '../llm/type/llm.types';
import { CryptoService } from '../../common/security/crypto.service';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getIntEnv } from '../../common/config/env.util';
import { retryWithBackoff } from '../../common/utils/retry.util';
import { SegmentIntervalPolicy } from './segment-interval.policy';

// 대기열에 등록된 상황은 "실패"가 아니라 "대기 중" 상태다. 예전엔 이 경우도 그냥
// Error를 던져서 게이트웨이가 에러 메시지 문자열(예: "대기열")을 검사해 구분해야
//했는데, 메시지 문구가 바뀌면 조용히 깨지는 취약한 방식이었다. 타입으로 명확히
// 구분해서 게이트웨이가 video-stream-error 대신 video-stream-queued를 보낼 수 있게 한다.
export class VideoStreamQueuedException extends Error {
  constructor(public readonly queuePosition: number) {
    super(`현재 서버 사용량이 많습니다. 대기열에 등록되었습니다. 잠시 후 자동으로 시작됩니다. (대기 순위: ${queuePosition})`);
    this.name = 'VideoStreamQueuedException';
  }
}

// axios 기본 인스턴스는 Node의 http/https 글로벌 에이전트를 쓰는데, 이 에이전트는
// keepAlive가 꺼져있는 게 기본값이다 — 즉 Lambda를 호출할 때마다 매번 새 TCP+TLS
// 연결을 맺고, 응답을 받은 뒤 바로 닫아서 TIME_WAIT 상태로 흘려보낸다. 세그먼트마다
// (세션당 몇 초에 한 번씩) 이 호출이 반복되므로, 동시 세션이 많아지면 서버 자신의
// outbound 임시 포트가 TIME_WAIT 소켓들로 빠르게 소진될 수 있다(실제로 로컬
// 부하테스트에서 클라이언트 쪽에 동일한 현상이 재현되어 발견함 — 34.12 참고).
// keepAlive 에이전트로 연결을 재사용하면 이 문제가 사라진다.
const lambdaHttpClient = axios.create({
  httpsAgent: new HttpsAgent({ keepAlive: true, maxSockets: 50 }),
});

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
export class VideoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VideoService.name);

  private activeStreams = new Map<string, VideoMetadata>();

  private frameBuffer = new Map<string, VideoFrameData[]>();

  private videoSegmentIntervals = new Map<string, NodeJS.Timeout>();

  private segmentCounters = new Map<string, number>();

  // private lambdaClient: unknown; // 사용되지 않음
  private sessionEmotions = new Map<string, AIVideoResponse[]>();

  private sessionDiaries = new Map<string, DiaryGenerationResponse>();

  private speechClient!: SpeechClient;

  private AI_API_GATEWAY_URL: string;

  private sessionTimeouts = new Map<string, NodeJS.Timeout>();

  private sessionRequestCounts = new Map<string, number>();

  private readonly SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

  private readonly MAX_RETRY_ATTEMPTS = 5; // 3 -> 5 증가

  private readonly RETRY_DELAY_MS = 1000;

  private readonly MAX_CONCURRENT_SESSIONS = getIntEnv('MAX_CONCURRENT_SESSIONS', 50);

  private readonly MAX_REQUESTS_PER_SECOND = getIntEnv('MAX_REQUESTS_PER_SECOND', 500);

  private readonly sessionRequestResetInterval = new Map<string, NodeJS.Timeout>();

  private sessionMemoryUsage = new Map<string, number>();

  private readonly MAX_SESSION_MEMORY_MB = getIntEnv('MAX_SESSION_MEMORY_MB', 100);

  private waitingQueue: WaitingQueueItem[] = [];

  private readonly MAX_QUEUE_SIZE = getIntEnv('MAX_QUEUE_SIZE', 20);

  private queueProcessing = false;

  private readonly USE_DISK_BUFFER = process.env.USE_DISK_BUFFER === 'true';

  private readonly DISK_BUFFER_DIR = process.env.DISK_BUFFER_DIR || '/tmp/video-buffers';

  private sessionSegmentIntervals = new Map<string, NodeJS.Timeout>();

  // 같은 세션에 대해 세그먼트 업로드가 여러 트리거(interval, disconnect, force cleanup 등)에서
  // 동시에 실행되는 것을 막기 위한 in-flight 플래그
  private segmentUploadInFlight = new Set<string>();

  constructor(
    private readonly videoS3Service: VideoS3Service,
    private readonly llmService: LLMService,
    private readonly diariesService: DiariesService,
    @InjectQueue('video-processing') private readonly videoQueue: Queue,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
    private readonly cryptoService: CryptoService,
    private readonly segmentIntervalPolicy: SegmentIntervalPolicy,
  ) {
    // 디스크 버퍼 디렉토리 초기화
    if (this.USE_DISK_BUFFER) {
      this.initializeDiskBuffer();
    }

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

    // 메모리 모니터링 시작 (5분마다)
    setInterval(() => {
      this.logMemoryUsage();
    }, 5 * 60 * 1000);

    // 주기적 임시 파일 정리 (10분마다)
    setInterval(() => {
      this.cleanupOldTempFiles();
    }, 10 * 60 * 1000);
  }

  async onModuleInit(): Promise<void> {
    this.logger.log('VideoService initialized');
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.log('VideoService shutting down');
    await this.cleanupAllSessions();
  }

  private initializeDiskBuffer(): void {
    try {
      if (!fs.existsSync(this.DISK_BUFFER_DIR)) {
        fs.mkdirSync(this.DISK_BUFFER_DIR, { recursive: true });
        this.logger.log(`Disk buffer directory created: ${this.DISK_BUFFER_DIR}`);
      }
    } catch (error) {
      this.logger.error(`Failed to initialize disk buffer: ${error}`);
    }
  }

  async startVideoStream(
    startStreamDto: StartVideoStreamDto,
    clientId: string,
  ): Promise<VideoMetadata> {
    const { sessionId, userId, quality, aiProcessingEnabled, maxDuration } = startStreamDto;

    // Validate input parameters
    if (!sessionId || !userId || !quality) {
      throw new Error('필수 파라미터가 누락되었습니다: sessionId, userId, quality');
    }

    // Validate sessionId format to prevent injection
    if (!/^[a-zA-Z0-9-_]+$/.test(sessionId)) {
      throw new Error('유효하지 않은 세션 ID 형식입니다.');
    }

    // 세션 ID 중복 체크
    if (this.activeStreams.has(sessionId) || this.waitingQueue.some(item => item.sessionId === sessionId)) {
      throw new Error('이미 사용 중인 세션 ID입니다. 새로운 세션을 시작해주세요.');
    }

    // 동시 세션 제한 체크 및 대기열 처리
    if (this.activeStreams.size >= this.MAX_CONCURRENT_SESSIONS) {
      if (this.waitingQueue.length >= this.MAX_QUEUE_SIZE) {
        throw new Error(`현재 서버 사용량이 많습니다. 대기열이 가득 찼습니다. 잠시 후 다시 시도해주세요. (최대 대기: ${this.MAX_QUEUE_SIZE})`);
      }

      this.waitingQueue.push({
        sessionId,
        userId,
        quality,
        timestamp: Date.now(),
        aiProcessingEnabled,
        maxDuration,
        clientId,
      });

      this.logger.log(`Session ${sessionId} added to waiting queue (Queue size: ${this.waitingQueue.length}/${this.MAX_QUEUE_SIZE})`);

      // 대기열 처리 시작
      this.processWaitingQueue();

      throw new VideoStreamQueuedException(this.waitingQueue.length);
    }

    const metadata: VideoMetadata = {
      sessionId,
      userId,
      timestamp: Date.now(),
      quality,
      format: 'mp4',
      // 기본값은 켜짐 — 클라이언트가 명시적으로 false를 보낸 경우에만 끈다.
      aiProcessingEnabled: aiProcessingEnabled !== false,
      maxDuration,
    };

    this.activeStreams.set(sessionId, metadata);
    this.frameBuffer.set(sessionId, []);
    this.segmentCounters.set(sessionId, 0);
    this.sessionRequestCounts.set(sessionId, 0);
    this.sessionMemoryUsage.set(sessionId, 0);
    this.segmentIntervalPolicy.initSession(sessionId);

    this.startAdaptiveVideoSegmentUpload(sessionId);

    // maxDuration은 서버 정책(SESSION_TIMEOUT_MS)보다 짧게 줄이는 용도로만 허용한다.
    // 클라이언트가 큰 값을 보내 세션을 무한정 붙잡아두는 걸 막기 위해 상한은 그대로 둔다.
    const effectiveTimeoutMs =
      maxDuration && maxDuration > 0 ? Math.min(maxDuration, this.SESSION_TIMEOUT_MS) : this.SESSION_TIMEOUT_MS;
    this.startSessionTimeout(sessionId, effectiveTimeoutMs);
    this.startSessionRateLimit(sessionId);

    this.logger.log(`Session started: ${sessionId} (Active sessions: ${this.activeStreams.size}/${this.MAX_CONCURRENT_SESSIONS})`);

    return metadata;
  }

  private async processWaitingQueue(): Promise<void> {
    if (this.waitingQueue.length === 0 || this.queueProcessing) return;

    this.queueProcessing = true;

    try {
      const availableSlots = this.MAX_CONCURRENT_SESSIONS - this.activeStreams.size;
      if (availableSlots <= 0) return;

      const sessionsToStart = this.waitingQueue.splice(0, Math.min(availableSlots, this.waitingQueue.length));

      for (const queuedSession of sessionsToStart) {
        try {
          this.logger.log(`Processing queued session: ${queuedSession.sessionId}`);
          // Remove from queue before starting to prevent duplicate processing
          const metadata = await this.startVideoStream(
            {
              sessionId: queuedSession.sessionId,
              userId: queuedSession.userId,
              quality: queuedSession.quality,
              aiProcessingEnabled: queuedSession.aiProcessingEnabled,
              maxDuration: queuedSession.maxDuration,
            },
            queuedSession.clientId,
          );
          // 대기열에서 자리가 나서 세션이 실제로 시작됐다는 걸 원래 요청했던 소켓에게
          // 알려준다 — 게이트웨이가 clientId로 소켓을 찾아 video-stream-started를 emit하고
          // clientSessions도 등록해야 이후 frame/stop 요청이 소유권 체크를 통과한다.
          this.eventEmitter.emit('video.session.startedFromQueue', {
            clientId: queuedSession.clientId,
            sessionId: queuedSession.sessionId,
            metadata,
          });
        } catch (error) {
          this.logger.error(`Failed to start queued session ${queuedSession.sessionId}: ${error}`);
          // Remove failed session from queue to prevent infinite retry
          const failedIndex = this.waitingQueue.findIndex(item => item.sessionId === queuedSession.sessionId);
          if (failedIndex !== -1) {
            this.waitingQueue.splice(failedIndex, 1);
          }
          this.eventEmitter.emit('video.session.failedFromQueue', {
            clientId: queuedSession.clientId,
            sessionId: queuedSession.sessionId,
            error: error instanceof Error ? error.message : '대기열 세션 시작에 실패했습니다.',
          });
        }
      }
    } finally {
      this.queueProcessing = false;
    }
  }

  async cleanupAllSessions(): Promise<void> {
    this.logger.log('Starting cleanup of all active sessions');

    const sessionIds = Array.from(this.activeStreams.keys());

    for (const sessionId of sessionIds) {
      try {
        await this.forceCleanupSession(sessionId);
        this.logger.log(`Session ${sessionId} cleaned up`);
      } catch (error) {
        this.logger.error(`Failed to cleanup session ${sessionId}: ${error}`);
      }
    }

    this.logger.log(`All sessions cleanup completed. Cleaned ${sessionIds.length} sessions`);
  }

  /**
   * sequenceNumber 기준 정렬 후 연속성이 끊긴 구간이 있으면 경고 로그를 남긴다.
   * 프레임 드롭(레이트 리밋/사이즈 초과 거부, 네트워크 유실 등)을 사후에 감지하기
   * 위함 — 실제로 유실된 프레임을 복구하진 않지만 최소한 조용히 넘어가지 않는다.
   */
  private detectFrameSequenceGaps(sessionId: string, frames: VideoFrameData[]): void {
    for (let i = 1; i < frames.length; i++) {
      const prev = frames[i - 1].metadata.sequenceNumber;
      const curr = frames[i].metadata.sequenceNumber;
      if (curr - prev > 1) {
        this.logger.warn(
          `세션 ${sessionId}: 프레임 시퀀스 갭 감지 (${prev} -> ${curr}, ${curr - prev - 1}개 프레임 유실 추정)`,
        );
      }
    }
  }

  private startSessionRateLimit(sessionId: string): void {
    this.sessionRequestCounts.set(sessionId, 0);
    
    const resetInterval = setInterval(() => {
      this.sessionRequestCounts.set(sessionId, 0);
    }, 1000); // 1초마다 리셋

    this.sessionRequestResetInterval.set(sessionId, resetInterval);
  }

  private checkSessionRateLimit(sessionId: string): boolean {
    const currentCount = this.sessionRequestCounts.get(sessionId) || 0;
    if (currentCount >= this.MAX_REQUESTS_PER_SECOND) {
      this.logger.warn(`Rate limit exceeded for session ${sessionId}`);
      return false;
    }
    this.sessionRequestCounts.set(sessionId, currentCount + 1);
    return true;
  }

  // sessionId 타임아웃과 `${sessionId}-warning` 타임아웃을 항상 같이 정리하는
  // 단일 지점. 예전엔 resetSessionTimeout/forceCleanupSession/stopVideoStream이
  // 각자 sessionId 키만 clearTimeout하고 -warning 키는 손대지 않아서, 프레임을
  // 받을 때마다(=resetSessionTimeout 호출마다) 이전 경고 타이머는 못 지워진 채
  // 새 경고 타이머가 계속 쌓였다(누수). 세션이 끝난 뒤에도 -warning 항목은 Map에
  // 영원히 남아 결국 발동해 이미 끝난 세션에 대한 경고 로그를 남기기도 했다.
  private clearSessionTimeouts(sessionId: string): void {
    const timeout = this.sessionTimeouts.get(sessionId);
    if (timeout) {
      clearTimeout(timeout);
      this.sessionTimeouts.delete(sessionId);
    }
    const warningTimeout = this.sessionTimeouts.get(`${sessionId}-warning`);
    if (warningTimeout) {
      clearTimeout(warningTimeout);
      this.sessionTimeouts.delete(`${sessionId}-warning`);
    }
  }

  private startSessionTimeout(sessionId: string, timeoutMs: number = this.SESSION_TIMEOUT_MS): void {
    this.clearSessionTimeouts(sessionId);

    const timeout = setTimeout(() => {
      this.logger.warn(`Session timeout reached for ${sessionId}, forcing cleanup`);
      this.forceCleanupSession(sessionId);
    }, timeoutMs);

    this.sessionTimeouts.set(sessionId, timeout);

    // 종료 5분 전 타임아웃 경고 전송 (5분보다 짧은 세션은 경고를 생략한다)
    const warningLeadMs = 5 * 60 * 1000;
    if (timeoutMs > warningLeadMs) {
      const warningTimeout = setTimeout(() => {
        this.logger.warn(`Session timeout warning for ${sessionId} - 5 minutes remaining`);
      }, timeoutMs - warningLeadMs);

      this.sessionTimeouts.set(`${sessionId}-warning`, warningTimeout);
    }
  }

  private resetSessionTimeout(sessionId: string): void {
    const metadata = this.activeStreams.get(sessionId);
    const maxDuration = metadata?.maxDuration;
    const timeoutMs =
      maxDuration && maxDuration > 0 ? Math.min(maxDuration, this.SESSION_TIMEOUT_MS) : this.SESSION_TIMEOUT_MS;
    // startSessionTimeout이 내부적으로 clearSessionTimeouts를 먼저 호출하므로
    // 여기서 별도로 지울 필요가 없다.
    this.startSessionTimeout(sessionId, timeoutMs);
  }

  private async forceCleanupSession(sessionId: string): Promise<void> {
    this.logger.warn(`Force cleanup initiated for session ${sessionId}`);
    
    try {
      const oldSegmentInterval = this.videoSegmentIntervals.get(sessionId);
      if (oldSegmentInterval) {
        clearInterval(oldSegmentInterval);
        this.videoSegmentIntervals.delete(sessionId);
      }

      this.clearSessionTimeouts(sessionId);

      const rateLimitReset = this.sessionRequestResetInterval.get(sessionId);
      if (rateLimitReset) {
        clearInterval(rateLimitReset);
        this.sessionRequestResetInterval.delete(sessionId);
      }

      const adaptiveSegmentInterval = this.sessionSegmentIntervals.get(sessionId);
      if (adaptiveSegmentInterval) {
        clearInterval(adaptiveSegmentInterval);
        this.sessionSegmentIntervals.delete(sessionId);
      }

      this.activeStreams.delete(sessionId);
      this.frameBuffer.delete(sessionId);
      this.segmentCounters.delete(sessionId);
      this.sessionRequestCounts.delete(sessionId);
      this.sessionMemoryUsage.delete(sessionId);
      this.segmentIntervalPolicy.clearSession(sessionId);
      this.clearSessionEmotions(sessionId);
      this.sessionDiaries.delete(sessionId);
      this.llmService.clearConversation(sessionId);

      // stopVideoStream과 동일한 이유로 S3 정리 실패가 아래 processWaitingQueue()까지
      // 막으면 안 된다 — activeStreams에서는 이미 지워졌으므로 자리는 실제로 비었다.
      try {
        await this.videoS3Service.cleanupSessionFrames(sessionId);
      } catch (s3Error) {
        this.logger.error(`세션(${sessionId}) S3 정리 실패, 계속 진행: ${s3Error}`);
      }

      this.logger.log(`Force cleanup completed for session ${sessionId}`);

      // 강제 정리 후 대기열 처리
      this.processWaitingQueue();
    } catch (error) {
      this.logger.error(`Error during force cleanup for session ${sessionId}: ${error}`);
    }
  }

  private startVideoSegmentUpload(sessionId: string, intervalMs: number): NodeJS.Timeout {
    const segmentInterval = setInterval(async () => {
      await this.createAndUploadVideoSegment(sessionId);
    }, intervalMs);

    this.videoSegmentIntervals.set(sessionId, segmentInterval);
    return segmentInterval;
  }

  private startAdaptiveVideoSegmentUpload(sessionId: string): void {
    const initialInterval = this.segmentIntervalPolicy.defaultIntervalMs;
    const segmentInterval = this.startVideoSegmentUpload(sessionId, initialInterval);
    this.sessionSegmentIntervals.set(sessionId, segmentInterval);
  }

  private adjustSegmentInterval(sessionId: string, latency: number): void {
    const newInterval = this.segmentIntervalPolicy.recordLatencyAndComputeInterval(sessionId, latency);
    const defaultIntervalMs = this.segmentIntervalPolicy.defaultIntervalMs;

    // Get current interval
    const currentInterval = this.sessionSegmentIntervals.get(sessionId);

    // Only adjust if there's a significant change (>20%)
    if (currentInterval && Math.abs(newInterval - defaultIntervalMs) / defaultIntervalMs > 0.2) {
      this.logger.debug(`Adjusting segment interval for ${sessionId}: ${defaultIntervalMs}ms -> ${newInterval}ms`);

      // Clear existing interval
      clearInterval(currentInterval);

      // Start new interval
      const newSegmentInterval = this.startVideoSegmentUpload(sessionId, newInterval);
      this.sessionSegmentIntervals.set(sessionId, newSegmentInterval);
    }
  }

  private async createAndUploadVideoSegment(sessionId: string): Promise<void> {
    if (this.segmentUploadInFlight.has(sessionId)) {
      this.logger.debug(`세션 ${sessionId}의 세그먼트 업로드가 이미 진행 중이라 건너뜁니다.`);
      return;
    }
    this.segmentUploadInFlight.add(sessionId);

    const startTime = Date.now();

    try {
      const frames = this.frameBuffer.get(sessionId);
      if (!frames || frames.length === 0) {
        this.logger.warn(`세션 ${sessionId}에 처리할 프레임이 없습니다. 세그먼트 업로드를 건너뜜니다.`);
        return;
      }

      // 프레임은 소켓 이벤트가 서버에 도착한 순서(비동기 검증 파이프라인을 거치므로
      // 반드시 캡처 순서와 같다고 보장되지 않음)대로 버퍼에 push되므로, FFmpeg에
      // 넘기기 전 클라이언트가 매긴 sequenceNumber 기준으로 재정렬해 순서를 보정한다.
      frames.sort((a, b) => a.metadata.sequenceNumber - b.metadata.sequenceNumber);
      this.detectFrameSequenceGaps(sessionId, frames);

      const segmentNumber = (this.segmentCounters.get(sessionId) || 0) + 1;
      this.segmentCounters.set(sessionId, segmentNumber);

      const startTimestamp = frames[0].timestamp;
      const endTimestamp = frames[frames.length - 1].timestamp;
      
      // Bull job data는 Redis에 저장되며 그 과정에서 JSON.stringify를 거치므로
      // Buffer를 그대로 넣으면 워커에서 Buffer로 복원되지 않는다(과거 "효율화"
      // 목적으로 base64 직렬화를 없앴다가 병합 파이프라인이 항상 실패하던 버그가
      // 있었음). base64 문자열로 직렬화해서 넣는다.
      const serializedFrames: SerializedVideoFrameData[] = frames.map(frame => ({
        ...frame,
        frameBuffer: frame.frameBuffer.toString('base64'),
      }));

      await this.videoQueue.add('merge-video', {
        sessionId,
        frames: serializedFrames,
        segmentNumber,
        startTimestamp,
        endTimestamp,
      }, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: 50,
      });

      // videoQueue.add()를 await하는 동안 세션 타임아웃 등 독립적인 타이머가
      // 발동해 forceCleanupSession이 이 세션의 frameBuffer/sessionMemoryUsage/
      // sessionNetworkLatency 항목을 전부 지워버릴 수 있다. 그 상태에서 아래
      // .set() 호출들을 무조건 실행하면 이미 정리된 세션의 Map 항목이 되살아나고,
      // 그 뒤로는 그 세션을 청소할 타이머가 더 이상 없어 영구적으로 남는다.
      if (!this.activeStreams.has(sessionId)) {
        this.logger.warn(`세그먼트 업로드 완료 시점에 세션 ${sessionId}이 이미 정리되어 있어 버퍼/메모리 상태 갱신을 건너뜁니다.`);
        return;
      }

      const remainingFrames = frames.filter(frame => frame.timestamp > endTimestamp);
      this.frameBuffer.set(sessionId, remainingFrames);

      // 큐로 넘긴 프레임만큼 세션 메모리 사용량에서 차감 (안 그러면 제한을 넘은 뒤 영원히 프레임이 거부됨)
      const flushedFrames = frames.filter(frame => frame.timestamp <= endTimestamp);
      const flushedBytes = flushedFrames.reduce((sum, frame) => sum + frame.frameBuffer.length, 0);
      this.releaseSessionMemoryUsage(sessionId, flushedBytes);

      // Calculate latency and adjust interval
      const latency = Date.now() - startTime;
      this.adjustSegmentInterval(sessionId, latency);
    } catch (error) {
      this.logger.error(`영상 세그먼트 작업 추가 실패 (${sessionId}): ${error}`);
    } finally {
      this.segmentUploadInFlight.delete(sessionId);
    }
  }

  async processVideoFrame(frameDto: VideoFrameDto): Promise<void> {
    const { sessionId, frameId, frameData, timestamp, sequenceNumber, fileHash, signature, nonce } = frameDto;
    
    // Validate input parameters
    if (!sessionId || !frameId || !frameData) {
      this.logger.warn('Missing required parameters in video frame');
      return;
    }

    if (!this.activeStreams.has(sessionId)) {
      return;
    }

    // 세션별 레이트 리미팅 체크
    if (!this.checkSessionRateLimit(sessionId)) {
      this.logger.warn(`Rate limit exceeded for video frame in session ${sessionId}`);
      return;
    }

    // Support both binary and base64 input
    let frameBuffer: Buffer;
    if (typeof frameData === 'string') {
      frameBuffer = Buffer.from(frameData, 'base64');
    } else if (Buffer.isBuffer(frameData)) {
      frameBuffer = frameData;
    } else {
      this.logger.warn(`Invalid frame data type for frame ${frameId}`);
      return;
    }

    // Validate frame size to prevent memory exhaustion
    const MAX_FRAME_SIZE = 10 * 1024 * 1024; // 10MB limit per frame
    if (frameBuffer.length > MAX_FRAME_SIZE) {
      this.logger.warn(`Frame ${frameId} too large (${frameBuffer.length} bytes), rejecting`);
      return;
    }

    // 세션 메모리 제한 체크
    if (!this.checkSessionMemoryLimit(sessionId)) {
      this.logger.warn(`세션 ${sessionId} 메모리 제한으로 인해 프레임 ${frameId} 거부`);
      return;
    }

    // File integrity verification (if hash provided)
    if (fileHash) {
      const calculatedHash = this.cryptoService.calculateHash(frameBuffer);
      if (calculatedHash !== fileHash) {
        this.logger.error(`File integrity check failed for frame ${frameId} in session ${sessionId}`);
        return;
      }
    }

    // Signature verification (if provided)
    if (signature && nonce) {
      // 서명 검증만으로는 "누가 보냈는지"만 증명될 뿐, 캡처해둔 프레임을 그대로
      // 다시 보내는 재전송 공격은 못 막는다 — signature는 매번 그대로 유효하기
      // 때문이다. timestamp 신선도 + nonce 1회성 체크를 같이 해야 재전송을 막는다.
      if (!this.cryptoService.validateTimestamp(timestamp)) {
        this.logger.error(`오래된 timestamp - 재전송 공격 의심 (frame ${frameId}, session ${sessionId})`);
        return;
      }

      const isValid = this.cryptoService.verifySignature(
        { sessionId, frameId, sequenceNumber },
        timestamp,
        nonce,
        signature,
      );
      if (!isValid) {
        this.logger.error(`Signature verification failed for frame ${frameId} in session ${sessionId}`);
        return;
      }

      const isNonceValid = await this.cryptoService.validateNonce(nonce);
      if (!isNonceValid) {
        this.logger.error(`이미 사용된 nonce - 재전송 공격 의심 (frame ${frameId}, session ${sessionId})`);
        return;
      }
    }

    if (frameBuffer.length === 0) {
      this.logger.warn(`세션 ${sessionId}의 비어있는 프레임 ${frameId} 수신, 무시합니다.`);
      return;
    }

    // 세션 메모리 사용량 업데이트
    this.updateSessionMemoryUsage(sessionId, frameBuffer.length);

    const metadata = this.activeStreams.get(sessionId);
    if (!metadata) {
      this.logger.warn(`활성화되지 않은 세션 ${sessionId}의 프레임 ${frameId} 수신, 무시합니다.`);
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
        sequenceNumber,
      },
    };
    const frames = this.frameBuffer.get(sessionId) || [];
    frames.push(videoFrame);
    
    // 동적 버퍼 크기 조절 - 메모리 사용량 기반
    const maxBufferSize = this.calculateDynamicBufferSize(frames.length);
    if (frames.length > maxBufferSize) {
      // shift로 버려지는 프레임의 바이트 수를 sessionMemoryUsage에서 차감하지
      // 않으면, 실제로는 버퍼에 없는 프레임의 메모리가 계속 카운트에 남아 있다가
      // (세그먼트로 flush될 때만 차감됨) 언젠가 MAX_SESSION_MEMORY_MB를 넘겨
      // 이후 모든 프레임을 조용히 거부하는 오탐 DoS가 됐다. 특히 메모리 압박으로
      // 버퍼가 줄어들 때(=이 분기가 더 자주 실행될 때) 더 잘 터지는 구조였다.
      const dropped = frames.shift();
      if (dropped) {
        this.releaseSessionMemoryUsage(sessionId, dropped.frameBuffer.length);
      }
    }
    this.frameBuffer.set(sessionId, frames);

    this.resetSessionTimeout(sessionId);
  }

  private calculateDynamicBufferSize(currentSize: number): number {
    const baseSize = getIntEnv('VIDEO_FRAME_BUFFER_SIZE', 300);
    const memoryUsage = process.memoryUsage();
    const heapUsedMB = memoryUsage.heapUsed / 1024 / 1024;

    // 동시 세션 수에 따라 버퍼 크기 조절
    const sessionCount = this.activeStreams.size;
    const sessionFactor = Math.max(0.2, 1 - (sessionCount / this.MAX_CONCURRENT_SESSIONS) * 0.8);

    // 메모리 사용량이 400MB를 넘으면 버퍼 크기 줄임 (400MB로 낮춤)
    if (heapUsedMB > 400) {
      this.logger.warn(`High memory usage detected: ${heapUsedMB.toFixed(2)}MB, reducing buffer size`);
      return Math.max(30, Math.floor(baseSize * 0.2 * sessionFactor));
    }
    // 메모리 사용량이 200MB 미만이면 버퍼 크기 늘림 (200MB로 낮춤)
    if (heapUsedMB < 200) {
      return Math.min(200, Math.floor(baseSize * sessionFactor));
    }
    return Math.floor(baseSize * sessionFactor);
  }

  private checkSessionMemoryLimit(sessionId: string): boolean {
    const currentMemory = this.sessionMemoryUsage.get(sessionId) || 0;
    if (currentMemory > this.MAX_SESSION_MEMORY_MB) {
      this.logger.warn(`세션 ${sessionId} 메모리 제한 초과: ${currentMemory}MB/${this.MAX_SESSION_MEMORY_MB}MB`);
      return false;
    }
    return true;
  }

  private updateSessionMemoryUsage(sessionId: string, frameSize: number): void {
    const currentMemory = this.sessionMemoryUsage.get(sessionId) || 0;
    const frameSizeMB = frameSize / 1024 / 1024;
    this.sessionMemoryUsage.set(sessionId, currentMemory + frameSizeMB);
  }

  private releaseSessionMemoryUsage(sessionId: string, releasedBytes: number): void {
    const currentMemory = this.sessionMemoryUsage.get(sessionId) || 0;
    const releasedMB = releasedBytes / 1024 / 1024;
    this.sessionMemoryUsage.set(sessionId, Math.max(0, currentMemory - releasedMB));
  }

  private logMemoryUsage(): void {
    const memoryUsage = process.memoryUsage();
    const heapUsedMB = memoryUsage.heapUsed / 1024 / 1024;
    const heapTotalMB = memoryUsage.heapTotal / 1024 / 1024;
    const rssMB = memoryUsage.rss / 1024 / 1024;

    this.logger.debug(
      `Memory Usage - Heap: ${heapUsedMB.toFixed(2)}MB/${heapTotalMB.toFixed(2)}MB, RSS: ${rssMB.toFixed(2)}MB, Active Sessions: ${this.activeStreams.size}`,
    );
  }

  private cleanupOldTempFiles(): void {
    const tempDir = '/tmp';

    try {
      if (!fs.existsSync(tempDir)) {
        return;
      }

      const files = fs.readdirSync(tempDir);
      const now = Date.now();
      const maxAge = 60 * 60 * 1000; // 1시간

      let cleanedCount = 0;
      for (const file of files) {
        if (file.startsWith('video-frames-') || file.startsWith('output-')) {
          const filePath = path.join(tempDir, file);
          try {
            const stats = fs.statSync(filePath);
            const age = now - stats.mtimeMs;

            if (age > maxAge) {
              if (stats.isDirectory()) {
                fs.rmSync(filePath, { recursive: true, force: true });
              } else {
                fs.unlinkSync(filePath);
              }
              cleanedCount++;
              this.logger.debug(`Cleaned up old temp file: ${file}`);
            }
          } catch (error) {
            this.logger.error(`Failed to clean up temp file ${file}: ${error}`);
          }
        }
      }

      if (cleanedCount > 0) {
        this.logger.log(`Cleaned up ${cleanedCount} old temp files`);
      }
    } catch (error) {
      this.logger.error(`Temp file cleanup failed: ${error}`);
    }
  }

  async processAudioFrame(
    audioFrameDto: AudioFrameDto,
  ): Promise<string | null> {
    const { sessionId, frameId, audioData, timestamp, sequenceNumber, fileHash, signature, nonce } = audioFrameDto;

    if (!this.activeStreams.has(sessionId)) {
      return null;
    }

    // 세션별 레이트 리미팅 체크
    if (!this.checkSessionRateLimit(sessionId)) {
      this.logger.warn(`Rate limit exceeded for audio frame in session ${sessionId}`);
      return null;
    }

    // frameData와 동일하게 base64 문자열/바이너리(Buffer) 둘 다 지원한다.
    let audioBuffer: Buffer;
    if (typeof audioData === 'string') {
      audioBuffer = Buffer.from(audioData, 'base64');
    } else if (Buffer.isBuffer(audioData)) {
      audioBuffer = audioData;
    } else {
      this.logger.warn(`Invalid audio data type for frame ${frameId}`);
      return null;
    }

    // File integrity verification (if hash provided) — video-frame과 동일한 정책
    if (fileHash) {
      const calculatedHash = this.cryptoService.calculateHash(audioBuffer);
      if (calculatedHash !== fileHash) {
        this.logger.error(`오디오 프레임 무결성 검증 실패 (frame ${frameId}, session ${sessionId})`);
        return null;
      }
    }

    // Signature + 재전송 방지 검증 (제공된 경우) — video-frame과 동일한 정책
    if (signature && nonce) {
      if (!this.cryptoService.validateTimestamp(timestamp)) {
        this.logger.error(`오래된 timestamp - 재전송 공격 의심 (audio frame ${frameId}, session ${sessionId})`);
        return null;
      }

      const isValid = this.cryptoService.verifySignature(
        { sessionId, frameId, sequenceNumber },
        timestamp,
        nonce,
        signature,
      );
      if (!isValid) {
        this.logger.error(`오디오 프레임 서명 검증 실패 (frame ${frameId}, session ${sessionId})`);
        return null;
      }

      const isNonceValid = await this.cryptoService.validateNonce(nonce);
      if (!isNonceValid) {
        this.logger.error(`이미 사용된 nonce - 재전송 공격 의심 (audio frame ${frameId}, session ${sessionId})`);
        return null;
      }
    }

    if (!this.speechClient) {
      this.logger.warn('[VideoService] STT Client가 초기화되지 않아 오디오 처리를 건너뜁니다.');
      return null;
    }

    if (audioBuffer.length < 100) {
      return null;
    }

    this.logger.debug(`[VideoService] STT API 호출 시도... (오디오 크기: ${audioBuffer.length} bytes)`);

    try {
      const transcription = await this.callSTTWithRetry(audioBuffer, frameId);
      
      if (transcription) {
        this.logger.debug(`[VideoService] STT Transcription Result: ${transcription}`);
        await this.llmService.callGeminiWithHistory(
          sessionId,
          transcription,
          { provider: 'gemini', model: 'gemini-2.5-flash-lite' },
          'VideoService.processAudioFrame',
        );
        this.resetSessionTimeout(sessionId);
        return transcription;
      } else {
        this.logger.warn('[VideoService] STT API는 성공했으나, 변환된 텍스트가 없습니다. (Empty Result)');
        return null;
      }
    } catch (sttError: unknown) {
      const errorMessage = sttError instanceof Error ? sttError.message : String(sttError);
      this.logger.error(
        `❌ STT 변환 실패 (${frameId}): ${errorMessage}`,
      );
      return null;
    }
  }

  private async callSTTWithRetry(audioBuffer: Buffer, frameId: string): Promise<string> {
    const audioConfig = {
      encoding:
        protos.google.cloud.speech.v1.RecognitionConfig.AudioEncoding
          .WEBM_OPUS,
      sampleRateHertz: 48000,
      languageCode: 'ko-KR',
      enableAutomaticPunctuation: true,
    };

    const audio = { content: audioBuffer.toString('base64') };
    const request = { audio: audio, config: audioConfig };

    return retryWithBackoff(
      async (attempt) => {
        try {
          const sttStartTime = Date.now();
          this.logger.debug(`[LATENCY] (2) STT API 호출 시작... (ID: ${frameId}, Attempt: ${attempt})`);

          const [response] = await this.speechClient.recognize(request);

          const sttEndTime = Date.now();
          this.logger.debug(`[LATENCY] (2) STT API 처리 시간: ${sttEndTime - sttStartTime}ms (ID: ${frameId})`);

          try {
            return (response.results ?? [])
              .map((result) => result.alternatives?.[0]?.transcript || '')
              .filter((t: string) => t.length > 0)
              .join('\n');
          } catch (parseError: unknown) {
            const parseErrorMessage = parseError instanceof Error ? parseError.message : String(parseError);
            this.logger.error(
              `❌ STT 응답 파싱 오류 (${frameId}): ${parseErrorMessage}`,
            );
            throw parseError;
          }
        } catch (apiError: unknown) {
          const apiErrorMessage = apiError instanceof Error ? apiError.message : String(apiError);
          this.logger.error(
            `❌ STT API 호출 오류 (${frameId}, Attempt: ${attempt}): ${apiErrorMessage}`,
          );
          throw apiError;
        }
      },
      {
        maxAttempts: this.MAX_RETRY_ATTEMPTS,
        // 지수 백오프 적용: 1초, 2초, 4초, 8초, 16초
        delayMs: (attempt) => this.RETRY_DELAY_MS * Math.pow(2, attempt - 1),
        onRetry: (attempt) => {
          const backoffDelay = this.RETRY_DELAY_MS * Math.pow(2, attempt - 1);
          this.logger.warn(`Retrying STT call in ${backoffDelay}ms... (Attempt ${attempt + 1}/${this.MAX_RETRY_ATTEMPTS})`);
        },
      },
    );
  }

  // private async callLambdaForAnalysis(...) // 💡 사용되지 않으므로 생략

  private saveEmotionData(sessionId: string, aiResponse: AIVideoResponse): void {
    // ... (이하 동일, 내용 생략) ...
    const existingEmotions = this.sessionEmotions.get(sessionId) || [];
    existingEmotions.push(aiResponse);
    this.sessionEmotions.set(sessionId, existingEmotions);
  }

  async stopVideoStream(stopStreamDto: StopVideoStreamDto): Promise<void> {
    const { sessionId } = stopStreamDto;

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

    this.clearSessionTimeouts(sessionId);

    const rateLimitReset = this.sessionRequestResetInterval.get(sessionId);
    if (rateLimitReset) {
      clearInterval(rateLimitReset);
      this.sessionRequestResetInterval.delete(sessionId);
    }

    const adaptiveSegmentInterval = this.sessionSegmentIntervals.get(sessionId);
    if (adaptiveSegmentInterval) {
      clearInterval(adaptiveSegmentInterval);
      this.sessionSegmentIntervals.delete(sessionId);
    }

    await this.createAndUploadVideoSegment(sessionId);

    try {
      const userId = metadata?.userId;
      if (userId) {
        this.llmService.setCurrentSessionId(sessionId);
        await this.generateAndSaveFinalDiary(sessionId, userId);
      } else {
        this.logger.warn(
          `사용자 ID를 찾을 수 없어 최종 일기를 생성할 수 없습니다: ${sessionId}`,
        );
      }
    } catch (error) {
      this.logger.error(`최종 일기 생성 중 오류 발생: ${error}`);
    }

    this.activeStreams.delete(sessionId);
    this.frameBuffer.delete(sessionId);
    this.segmentCounters.delete(sessionId);
    this.sessionRequestCounts.delete(sessionId);
    this.sessionMemoryUsage.delete(sessionId);
    this.segmentIntervalPolicy.clearSession(sessionId);
    this.clearSessionEmotions(sessionId);
    this.sessionDiaries.delete(sessionId);
    this.llmService.clearConversation(sessionId);

    // S3 정리 실패(자격증명/버킷 리전 문제, 일시적 네트워크 장애 등)가 아래 로그와
    // processWaitingQueue()까지 막으면 안 된다 — activeStreams에서는 이미 이 세션을
    // 지웠으므로 자리는 실제로 비었는데, 여기서 예외가 던져지면 대기열 처리가 통째로
    // 스킵돼 대기 중인 다른 사용자가 자리가 났는데도 영원히 승격되지 못한다. 게다가
    // 이 예외가 게이트웨이까지 전파되면 정상적으로 스트림을 끈 사용자에게도
    // video-stream-stopped 대신 video-stream-error가 나가는 이중 문제가 있었다.
    try {
      await this.videoS3Service.cleanupSessionFrames(sessionId);
    } catch (error) {
      this.logger.error(`세션(${sessionId}) S3 정리 실패, 계속 진행: ${error}`);
    }
    this.logger.log(`[VideoService] 스트림 종료 및 리소스 정리 완료: ${sessionId} (Active sessions: ${this.activeStreams.size})`);

    // 세션 종료 후 대기열 처리
    this.processWaitingQueue();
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

  getStreamStatistics(sessionId: string): SessionStatistics | null {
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

  async updateStreamQuality(sessionId: string, quality: VideoQuality): Promise<void> {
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

  getSegmentUploadStatus(): SegmentUploadStatus[] {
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

  getSessionSegments(sessionId: string): SessionSegments {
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

  getSessionEmotionSummary(sessionId: string): SessionEmotionSummary {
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
  ): Promise<void> {
    this.logger.debug(`[VideoService] generateRealtimeDiaryFromEmotion called for sessionId: ${sessionId}, emotions: ${JSON.stringify(emotions)}`);
    try {
      this.llmService.setCurrentSessionId(sessionId); // 💡 [추가] 실시간 일기 생성 전 세션 ID 설정
      // 💡 [수정] generateRealtimeDiaryStream에 호출자 정보 전달
      await this.llmService.generateRealtimeDiaryStream(
        sessionId,
        emotions,
      );
      this.logger.debug('[VideoService] Realtime Diary Stream 요청 완료');
      
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`실시간 일기 생성 실패: ${errorMessage}`);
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
        processedEmotionData = finalDiary.emotionData
          .map((llmEmotion) => {
            this.logger.debug(`[VideoService] 매핑 중인 llmEmotion: ${JSON.stringify(llmEmotion)}`);

            // 1. EmotionType 결정 (LLM 응답의 emotion 사용)
            const emotionString = String(llmEmotion.emotion).toLowerCase();
            const emotionEnum = emotionStringToEnumMap[emotionString] || EmotionType.NEUTRAL;
            this.logger.debug(`[VideoService] 변환된 emotionString: ${emotionString}, 매핑된 emotionEnum: ${emotionEnum}`);

            let rawScore: number | undefined;
            if (typeof llmEmotion.score === 'number') {
              rawScore = llmEmotion.score;
            } else if (typeof llmEmotion.percentage === 'number') {
              rawScore = llmEmotion.percentage;
            } else if (typeof llmEmotion.intensity === 'number') {
              rawScore = llmEmotion.intensity;
            } else if (typeof llmEmotion.value === 'number') {
              rawScore = llmEmotion.value;
            }
            const scoreText = rawScore !== undefined ? `${rawScore.toFixed(0)}% 감지` : '감지';
            this.logger.debug(`[VideoService] 최종 scoreText: ${scoreText}`);

            let summary = llmEmotion.summary;
            let cause = llmEmotion.cause;

            if (summary === undefined || summary === null || (typeof summary === 'string' && summary.trim() === '')) {
              const errorMessage = `[VideoService] LLM이 summary를 생성하지 못했거나 비어있습니다. 기본값 사용. (llmEmotion: ${JSON.stringify(llmEmotion)})`;
              this.logger.warn(errorMessage);
              summary = '감정이 감지되었습니다';
            }
            if (cause === undefined || cause === null || (typeof cause === 'string' && cause.trim() === '')) {
              const errorMessage = `[VideoService] LLM이 cause를 생성하지 못했거나 비어있습니다. 기본값 사용. (llmEmotion: ${JSON.stringify(llmEmotion)})`;
              this.logger.warn(errorMessage);
              cause = '대화 내용을 바탕으로 감정이 분석되었습니다';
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
      // generateFinalDiary는 LLM 호출/파싱 실패 시에도 예외를 던지지 않고
      // todayDiary가 빈 문자열인 결과를 조용히 반환한다(클라이언트에는 별도로
      // final-diary-error가 emit됨) — 그걸 구분 없이 그대로 저장하면 내용이 아예
      // 없는 빈 일기가 DB에 남는다. 실패로 판단되면 저장을 건너뛴다.
      if (!finalDiary.todayDiary) {
        this.logger.warn(
          `[VideoService] 일기 생성이 실패해 빈 결과가 반환되어 DB 저장을 건너뜁니다. (Session: ${sessionId})`,
        );
        return finalDiary;
      }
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
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`최종 일기 생성 실패: ${errorMessage}`);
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
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `AI 세그먼트 분석 실패 (${sessionId}, 세그먼트 ${segmentNumber}): ${errorMessage}`,
      );
      throw error;
    }
  }

  private async callLambdaForAnalysisSegment(
    sessionId: string,
    videoUrl: string,
    startTimestamp: number,
    endTimestamp: number,
  ): Promise<AIVideoResponse> {
    this.logger.debug(`[VideoService] callLambdaForAnalysisSegment called with videoUrl: ${videoUrl}`);
    const API_GATEWAY_URL = this.AI_API_GATEWAY_URL;

    const s3Uri = videoUrl.replace(
      /^https:\/\/([^.]+)\.s3\.[^.]+\.amazonaws\.com\/(.*)$/,
      's3://$1/$2',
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
      return await this.callLambdaWithRetry(API_GATEWAY_URL, requestBody, sessionId, videoUrl, startTimestamp);
    } catch (error: unknown) {
      this.logger.error(`API Gateway 호출 실패 (세그먼트): ${error}`);
      if (axios.isAxiosError(error) && error.response) {
        this.logger.error(`Axios Error Details: ${JSON.stringify(error.response.data)}`);
      }
      throw error;
    }
  }

  private async callLambdaWithRetry(
    apiUrl: string,
    requestBody: LambdaRequestBody,
    sessionId: string,
    videoUrl: string,
    startTimestamp: number,
  ): Promise<AIVideoResponse> {
    return retryWithBackoff(
      async (attempt) => {
        try {
          const headers = {
            'Content-Type': 'application/json',
          };

          const lambdaStartTime = Date.now();
          this.logger.debug(`[LATENCY] (1) Lambda API 호출 시작... (Attempt: ${attempt})`);

          const response = await lambdaHttpClient.post<LambdaResponseData>(apiUrl, requestBody, {
            headers,
            timeout: 30000, // 30초 타임아웃
          });

          const lambdaEndTime = Date.now();
          this.logger.debug(`[LATENCY] (1) Lambda API 처리 시간: ${lambdaEndTime - lambdaStartTime}ms`);

          let responsePayload: LambdaFullResponse;
          this.logger.debug(`[VideoService] Lambda Raw Response Data: ${JSON.stringify(response.data)}`);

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
            this.logger.error('API Gateway 응답 데이터가 유효하지 않습니다.');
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
            frameId: `${sessionId}-${startTimestamp}`,
            sessionId,
            frameUrl: videoUrl,
            emotions: emotionsForNest,
            timestamp,
          };
        } catch (error: unknown) {
          this.logger.error(`Lambda API 호출 실패 (Attempt: ${attempt}): ${error}`);
          throw error;
        }
      },
      {
        maxAttempts: this.MAX_RETRY_ATTEMPTS,
        delayMs: (attempt) => this.RETRY_DELAY_MS * attempt,
        onRetry: (attempt) => {
          this.logger.warn(`Retrying Lambda call in ${this.RETRY_DELAY_MS * attempt}ms...`);
        },
      },
    );
  }
}
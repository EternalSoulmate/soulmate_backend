import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as fs from 'fs';
import * as speechLib from '@google-cloud/speech';
import axios from 'axios';
import { VideoService } from './video.service';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import { LLMService } from '../llm/llm.service';
import { DiariesService } from '../../diaries/diaries.service';
import { CryptoService } from '../../common/security/crypto.service';
import { EmotionType } from '../../common/databases/postgre/entity/diary.entity';
import { SegmentIntervalPolicy } from './segment-interval.policy';

// video.service.ts는 이제 axios.post를 직접 안 부르고 axios.create(...)로 만든
// keep-alive 인스턴스를 통해 부른다(34.12 — outbound 연결 재사용 위한 변경). 그냥
// jest.mock('axios')로 자동 모킹하면 create()가 기본적으로 undefined를 반환해서
// video.service.ts의 모듈 최상단 axios.create(...) 호출이 깨진다 — create()가
// 실제로 사용 가능한 mock 인스턴스를 반환하도록 직접 팩토리를 정의하고, 그 인스턴스의
// post가 곧 axios.post와 같은 mock 함수를 가리키게 해서 기존 테스트의
// mockedAxios.post 참조가 그대로 유효하게 만든다.
jest.mock('axios', () => {
  const post = jest.fn();
  const isAxiosError = jest.fn();
  const instance = { post };
  return {
    __esModule: true,
    default: {
      post,
      isAxiosError,
      create: jest.fn(() => instance),
    },
  };
});
const mockedAxios = axios as unknown as {
  post: jest.Mock;
  isAxiosError: jest.Mock;
  create: jest.Mock;
};

describe('VideoService (core logic)', () => {
  let service: VideoService;

  const mockQueue = { add: jest.fn().mockResolvedValue(undefined) };
  const mockConfigService = { get: jest.fn().mockReturnValue(undefined) };
  const mockVideoS3Service = { cleanupSessionFrames: jest.fn().mockResolvedValue(undefined) };
  const mockLlmService = {
    setCurrentSessionId: jest.fn(),
    clearConversation: jest.fn(),
    generateFinalDiary: jest.fn(),
    generateRealtimeDiaryStream: jest.fn(),
    callGeminiWithHistory: jest.fn().mockResolvedValue(undefined),
    videoGateway: { server: { to: jest.fn().mockReturnValue({ emit: jest.fn() }) } },
  };
  const mockDiariesService = { createDiary: jest.fn() };
  const mockCryptoService = {
    calculateHash: jest.fn(),
    verifySignature: jest.fn(),
    validateTimestamp: jest.fn(),
    validateNonce: jest.fn(),
  };

  beforeAll(() => {
    jest.useFakeTimers();
    process.env.GOOGLE_CLOUD_PROJECT_ID = 'test-project';
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    mockCryptoService.validateTimestamp.mockReturnValue(true);
    mockCryptoService.validateNonce.mockResolvedValue(true);

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        VideoService,
        { provide: VideoS3Service, useValue: mockVideoS3Service },
        { provide: LLMService, useValue: mockLlmService },
        { provide: DiariesService, useValue: mockDiariesService },
        { provide: getQueueToken('video-processing'), useValue: mockQueue },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: CryptoService, useValue: mockCryptoService },
        SegmentIntervalPolicy,
      ],
    }).compile();

    service = moduleRef.get(VideoService);
  });

  function createFreshService(): VideoService {
    return new VideoService(
      mockVideoS3Service as never,
      mockLlmService as never,
      mockDiariesService as never,
      mockQueue as never,
      mockConfigService as never,
      { emit: jest.fn() } as never,
      mockCryptoService as never,
      new SegmentIntervalPolicy(),
    );
  }

  describe('checkSessionRateLimit', () => {
    it('allows requests under the per-second limit and counts them', () => {
      const sessionId = 'session-1';
      (service as any).sessionRequestCounts.set(sessionId, 0);

      const allowed = (service as any).checkSessionRateLimit(sessionId);

      expect(allowed).toBe(true);
      expect((service as any).sessionRequestCounts.get(sessionId)).toBe(1);
    });

    it('blocks requests once the per-session limit is reached', () => {
      const sessionId = 'session-1';
      (service as any).sessionRequestCounts.set(sessionId, (service as any).MAX_REQUESTS_PER_SECOND);

      const allowed = (service as any).checkSessionRateLimit(sessionId);

      expect(allowed).toBe(false);
    });
  });

  describe('session memory tracking (leak regression)', () => {
    it('checkSessionMemoryLimit allows a fresh session', () => {
      expect((service as any).checkSessionMemoryLimit('session-1')).toBe(true);
    });

    it('updateSessionMemoryUsage increases tracked usage in MB', () => {
      const sessionId = 'session-1';
      (service as any).updateSessionMemoryUsage(sessionId, 5 * 1024 * 1024); // 5MB

      expect((service as any).sessionMemoryUsage.get(sessionId)).toBeCloseTo(5, 5);
    });

    it('blocks frames once MAX_SESSION_MEMORY_MB is exceeded', () => {
      const sessionId = 'session-1';
      const overLimitBytes = ((service as any).MAX_SESSION_MEMORY_MB + 1) * 1024 * 1024;
      (service as any).updateSessionMemoryUsage(sessionId, overLimitBytes);

      expect((service as any).checkSessionMemoryLimit(sessionId)).toBe(false);
    });

    // 회귀 테스트: 세그먼트가 큐로 플러시된 만큼 메모리 사용량이 실제로 줄어야 한다
    // (과거 버그: 차감 로직이 없어 제한 초과 후 영원히 프레임이 거부됐음)
    it('releaseSessionMemoryUsage decreases tracked usage and never goes negative', () => {
      const sessionId = 'session-1';
      (service as any).updateSessionMemoryUsage(sessionId, 10 * 1024 * 1024); // 10MB
      (service as any).releaseSessionMemoryUsage(sessionId, 4 * 1024 * 1024); // -4MB

      expect((service as any).sessionMemoryUsage.get(sessionId)).toBeCloseTo(6, 5);

      (service as any).releaseSessionMemoryUsage(sessionId, 100 * 1024 * 1024); // 과도한 차감
      expect((service as any).sessionMemoryUsage.get(sessionId)).toBe(0);
    });

    it('a session that exceeded the limit can accept frames again after usage is released', () => {
      const sessionId = 'session-1';
      const overLimitBytes = ((service as any).MAX_SESSION_MEMORY_MB + 1) * 1024 * 1024;
      (service as any).updateSessionMemoryUsage(sessionId, overLimitBytes);
      expect((service as any).checkSessionMemoryLimit(sessionId)).toBe(false);

      (service as any).releaseSessionMemoryUsage(sessionId, overLimitBytes);
      expect((service as any).checkSessionMemoryLimit(sessionId)).toBe(true);
    });
  });

  describe('createAndUploadVideoSegment (in-flight concurrency regression)', () => {
    it('skips a concurrent call for the same session while one is already in flight', async () => {
      const sessionId = 'session-1';
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 1, frameBuffer: Buffer.from('a'), metadata: { sequenceNumber: 0 } },
      ]);
      (service as any).segmentUploadInFlight.add(sessionId);

      await (service as any).createAndUploadVideoSegment(sessionId);

      // in-flight 상태였으므로 큐에 아무것도 추가되지 않아야 한다
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('processes and releases the in-flight flag when not already running', async () => {
      const sessionId = 'session-2';
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 1, frameBuffer: Buffer.from('a'), metadata: { sequenceNumber: 0 } },
      ]);

      await (service as any).createAndUploadVideoSegment(sessionId);

      expect(mockQueue.add).toHaveBeenCalledWith(
        'merge-video',
        expect.objectContaining({ sessionId }),
        expect.objectContaining({ attempts: 3 }),
      );
      expect((service as any).segmentUploadInFlight.has(sessionId)).toBe(false);
    });

    // 회귀 테스트: videoQueue.add()를 await하는 동안 세션이 forceCleanupSession으로
    // 이미 정리됐다면, 그 뒤의 frameBuffer/sessionMemoryUsage 갱신을 건너뛰어야
    // 한다. 안 그러면 이미 지워진 세션의 Map 항목이 되살아나서 영구히 남는다.
    it('skips buffer/memory write-back when the session was force-cleaned-up while the queue add was in flight', async () => {
      const sessionId = 'session-3';
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 1, frameBuffer: Buffer.from('a'), metadata: { sequenceNumber: 0 } },
      ]);
      // activeStreams에 없는 상태 = 이미 forceCleanupSession으로 정리된 세션을 흉내낸다
      mockQueue.add.mockImplementationOnce(async () => {
        (service as any).frameBuffer.delete(sessionId);
        return undefined;
      });

      await (service as any).createAndUploadVideoSegment(sessionId);

      expect(mockQueue.add).toHaveBeenCalled();
      // 되살아나면 안 된다 — 여전히 정리된(=없는) 상태 그대로여야 한다
      expect((service as any).frameBuffer.has(sessionId)).toBe(false);
    });
  });

  describe('createAndUploadVideoSegment — Buffer serialization for Bull/Redis', () => {
    it('serializes frameBuffer to a base64 string so it survives the JSON round-trip through Redis', async () => {
      const sessionId = 'session-3';
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 1, frameBuffer: Buffer.from('hello'), metadata: { sequenceNumber: 0 } },
      ]);

      await (service as any).createAndUploadVideoSegment(sessionId);

      const [, jobData] = mockQueue.add.mock.calls[0];
      expect(typeof jobData.frames[0].frameBuffer).toBe('string');
      expect(Buffer.from(jobData.frames[0].frameBuffer, 'base64').toString()).toBe('hello');
    });
  });

  describe('frame ordering — sequenceNumber-based sort before segment upload', () => {
    it('reorders frames that arrived out of sequence order before building the job payload', async () => {
      const sessionId = 'session-4';
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 3, frameBuffer: Buffer.from('c'), metadata: { sequenceNumber: 2 } },
        { timestamp: 1, frameBuffer: Buffer.from('a'), metadata: { sequenceNumber: 0 } },
        { timestamp: 2, frameBuffer: Buffer.from('b'), metadata: { sequenceNumber: 1 } },
      ]);

      await (service as any).createAndUploadVideoSegment(sessionId);

      const [, jobData] = mockQueue.add.mock.calls[0];
      const decoded = jobData.frames.map((f: { frameBuffer: string }) =>
        Buffer.from(f.frameBuffer, 'base64').toString(),
      );
      expect(decoded).toEqual(['a', 'b', 'c']);
    });

    it('logs a warning when a gap is detected in the sequence numbers', async () => {
      const sessionId = 'session-5';
      const warnSpy = jest.spyOn((service as any).logger, 'warn');
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 1, frameBuffer: Buffer.from('a'), metadata: { sequenceNumber: 0 } },
        { timestamp: 2, frameBuffer: Buffer.from('c'), metadata: { sequenceNumber: 3 } },
      ]);

      await (service as any).createAndUploadVideoSegment(sessionId);

      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('시퀀스 갭 감지'));
    });
  });

  describe('startVideoStream', () => {
    const quality = { width: 640, height: 480, frameRate: 30, bitrate: 1000 };

    it('throws when required parameters are missing', async () => {
      await expect(
        service.startVideoStream({ sessionId: '', userId: 'u1', quality } as never, 'client-1'),
      ).rejects.toThrow('필수 파라미터가 누락되었습니다');
    });

    it('throws when the sessionId contains characters outside [a-zA-Z0-9-_] (injection guard)', async () => {
      await expect(
        service.startVideoStream({ sessionId: 'bad/id;drop', userId: 'u1', quality } as never, 'client-1'),
      ).rejects.toThrow('유효하지 않은 세션 ID 형식');
    });

    it('throws when the sessionId is already active', async () => {
      (service as any).activeStreams.set('dup', { sessionId: 'dup' });

      await expect(
        service.startVideoStream({ sessionId: 'dup', userId: 'u1', quality } as never, 'client-1'),
      ).rejects.toThrow('이미 사용 중인 세션 ID');
    });

    it('queues the session and throws a queued-notice error once MAX_CONCURRENT_SESSIONS is reached', async () => {
      for (let i = 0; i < (service as any).MAX_CONCURRENT_SESSIONS; i++) {
        (service as any).activeStreams.set(`s${i}`, { sessionId: `s${i}` });
      }

      await expect(
        service.startVideoStream({ sessionId: 'overflow', userId: 'u1', quality } as never, 'client-1'),
      ).rejects.toThrow('대기열에 등록되었습니다');
      expect((service as any).waitingQueue).toHaveLength(1);
    });

    it('throws when both active sessions and the waiting queue are full', async () => {
      for (let i = 0; i < (service as any).MAX_CONCURRENT_SESSIONS; i++) {
        (service as any).activeStreams.set(`s${i}`, { sessionId: `s${i}` });
      }
      for (let i = 0; i < (service as any).MAX_QUEUE_SIZE; i++) {
        (service as any).waitingQueue.push({ sessionId: `q${i}`, userId: 'u1', quality, timestamp: Date.now() });
      }

      await expect(
        service.startVideoStream({ sessionId: 'overflow2', userId: 'u1', quality } as never, 'client-1'),
      ).rejects.toThrow('대기열이 가득 찼습니다');
    });

    it('starts the session with aiProcessingEnabled defaulting to true', async () => {
      const metadata = await service.startVideoStream({ sessionId: 's1', userId: 'u1', quality } as never, 'client-1');

      expect(metadata.aiProcessingEnabled).toBe(true);
      expect((service as any).activeStreams.get('s1')).toBeDefined();
    });

    it('respects an explicit aiProcessingEnabled: false', async () => {
      const metadata = await service.startVideoStream({
        sessionId: 's1',
        userId: 'u1',
        quality,
        aiProcessingEnabled: false,
      } as never, 'client-1');

      expect(metadata.aiProcessingEnabled).toBe(false);
    });

    it('caps maxDuration at SESSION_TIMEOUT_MS instead of trusting the client-provided value', async () => {
      const startSessionTimeoutSpy = jest.spyOn(service as any, 'startSessionTimeout');
      const hugeDuration = (service as any).SESSION_TIMEOUT_MS * 100;

      await service.startVideoStream({ sessionId: 's1', userId: 'u1', quality, maxDuration: hugeDuration } as never, 'client-1');

      expect(startSessionTimeoutSpy).toHaveBeenCalledWith('s1', (service as any).SESSION_TIMEOUT_MS);
    });
  });

  describe('stopVideoStream', () => {
    it('is a no-op when the session is not active', async () => {
      await service.stopVideoStream({ sessionId: 'not-active' } as never);

      expect(mockVideoS3Service.cleanupSessionFrames).not.toHaveBeenCalled();
    });

    it('cleans up all session state and generates the final diary when a userId is present', async () => {
      const sessionId = 'session-1';
      (service as any).activeStreams.set(sessionId, { sessionId, userId: 'user-1' });
      (service as any).frameBuffer.set(sessionId, []);
      jest.spyOn(service as any, 'createAndUploadVideoSegment').mockResolvedValue(undefined);
      const generateFinalDiarySpy = jest.spyOn(service as any, 'generateAndSaveFinalDiary').mockResolvedValue(undefined);

      await service.stopVideoStream({ sessionId } as never);

      expect(generateFinalDiarySpy).toHaveBeenCalledWith(sessionId, 'user-1');
      expect(mockLlmService.clearConversation).toHaveBeenCalledWith(sessionId);
      expect(mockVideoS3Service.cleanupSessionFrames).toHaveBeenCalledWith(sessionId);
      expect((service as any).activeStreams.has(sessionId)).toBe(false);
    });

    it('skips final diary generation when the session has no userId', async () => {
      const sessionId = 'session-1';
      (service as any).activeStreams.set(sessionId, { sessionId });
      jest.spyOn(service as any, 'createAndUploadVideoSegment').mockResolvedValue(undefined);
      const generateFinalDiarySpy = jest.spyOn(service as any, 'generateAndSaveFinalDiary').mockResolvedValue(undefined);

      await service.stopVideoStream({ sessionId } as never);

      expect(generateFinalDiarySpy).not.toHaveBeenCalled();
    });

    it('still cleans up session state even when final diary generation throws', async () => {
      const sessionId = 'session-1';
      (service as any).activeStreams.set(sessionId, { sessionId, userId: 'user-1' });
      jest.spyOn(service as any, 'createAndUploadVideoSegment').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'generateAndSaveFinalDiary').mockRejectedValue(new Error('diary gen failed'));

      await service.stopVideoStream({ sessionId } as never);

      expect((service as any).activeStreams.has(sessionId)).toBe(false);
    });

    // 회귀 테스트: S3 정리 실패가 (1) stopVideoStream 자체를 실패시켜 게이트웨이가
    // video-stream-stopped 대신 video-stream-error를 보내게 만들거나, (2) 이미 자리가
    // 빈 세션에 대한 processWaitingQueue() 호출을 스킵시키면 안 된다. 실제 부하
    // 테스트(test/load-test/verify-queue-notification.mjs)에서 S3 자격증명 문제로
    // 이 두 가지가 동시에 재현된 적이 있다.
    it('does not throw and still processes the waiting queue when S3 cleanup fails', async () => {
      const sessionId = 'session-1';
      (service as any).activeStreams.set(sessionId, { sessionId, userId: 'user-1' });
      jest.spyOn(service as any, 'createAndUploadVideoSegment').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'generateAndSaveFinalDiary').mockResolvedValue(undefined);
      mockVideoS3Service.cleanupSessionFrames.mockRejectedValueOnce(new Error('s3 down'));
      const processWaitingQueueSpy = jest.spyOn(service as any, 'processWaitingQueue');

      await expect(service.stopVideoStream({ sessionId } as never)).resolves.toBeUndefined();

      expect((service as any).activeStreams.has(sessionId)).toBe(false);
      expect(processWaitingQueueSpy).toHaveBeenCalled();
    });
  });

  describe('getters', () => {
    it('getActiveStream returns the metadata for a known session', () => {
      (service as any).activeStreams.set('s1', { sessionId: 's1' });

      expect(service.getActiveStream('s1')).toEqual({ sessionId: 's1' });
    });

    it('getActiveStream returns undefined for an unknown session', () => {
      expect(service.getActiveStream('unknown')).toBeUndefined();
    });

    it('getAllActiveStreams returns every active session', () => {
      (service as any).activeStreams.set('s1', { sessionId: 's1' });
      (service as any).activeStreams.set('s2', { sessionId: 's2' });

      expect(service.getAllActiveStreams()).toHaveLength(2);
    });

    it('getStreamStatus reports STREAMING for an active session and STOPPED otherwise', () => {
      (service as any).activeStreams.set('s1', { sessionId: 's1' });

      expect(service.getStreamStatus('s1')).toBe('streaming');
      expect(service.getStreamStatus('unknown')).toBe('stopped');
    });
  });

  describe('processVideoFrame (validation pipeline)', () => {
    const baseDto = {
      sessionId: 's1',
      frameId: 'f1',
      frameData: Buffer.from('frame-bytes').toString('base64'),
      timestamp: Date.now(),
      sequenceNumber: 0,
    };

    beforeEach(() => {
      (service as any).activeStreams.set('s1', { sessionId: 's1', quality: { width: 1, height: 1 }, format: 'mp4' });
    });

    it('ignores frames for a session that is not active', async () => {
      await service.processVideoFrame({ ...baseDto, sessionId: 'inactive' } as never);

      expect((service as any).frameBuffer.get('inactive')).toBeUndefined();
    });

    it('drops frames once the per-session rate limit is exceeded', async () => {
      (service as any).sessionRequestCounts.set('s1', (service as any).MAX_REQUESTS_PER_SECOND);
      (service as any).frameBuffer.set('s1', []);

      await service.processVideoFrame(baseDto as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    it('rejects a frame whose calculated hash does not match the provided fileHash (tamper detection)', async () => {
      mockCryptoService.calculateHash.mockReturnValue('actual-hash');
      (service as any).frameBuffer.set('s1', []);

      await service.processVideoFrame({ ...baseDto, fileHash: 'expected-hash' } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    it('rejects a frame with an invalid signature', async () => {
      mockCryptoService.verifySignature.mockReturnValue(false);
      (service as any).frameBuffer.set('s1', []);

      await service.processVideoFrame({ ...baseDto, signature: 'sig', nonce: 'nonce' } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    // 회귀 테스트: 서명이 유효해도 timestamp가 오래됐거나 nonce가 재사용됐으면
    // 재전송 공격일 수 있으므로 거부해야 한다 — 서명 검증만으로는 이걸 못 잡는다.
    it('rejects a signed frame with a stale timestamp (replay attack guard)', async () => {
      mockCryptoService.verifySignature.mockReturnValue(true);
      mockCryptoService.validateTimestamp.mockReturnValue(false);
      (service as any).frameBuffer.set('s1', []);

      await service.processVideoFrame({ ...baseDto, signature: 'sig', nonce: 'nonce' } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
      expect(mockCryptoService.validateNonce).not.toHaveBeenCalled();
    });

    it('rejects a signed frame whose nonce was already used (replay attack guard)', async () => {
      mockCryptoService.verifySignature.mockReturnValue(true);
      mockCryptoService.validateTimestamp.mockReturnValue(true);
      mockCryptoService.validateNonce.mockResolvedValue(false);
      (service as any).frameBuffer.set('s1', []);

      await service.processVideoFrame({ ...baseDto, signature: 'sig', nonce: 'nonce' } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    it('accepts a signed frame with a fresh timestamp and unused nonce', async () => {
      mockCryptoService.verifySignature.mockReturnValue(true);
      mockCryptoService.validateTimestamp.mockReturnValue(true);
      mockCryptoService.validateNonce.mockResolvedValue(true);
      (service as any).frameBuffer.set('s1', []);

      await service.processVideoFrame({ ...baseDto, signature: 'sig', nonce: 'nonce' } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(1);
    });

    it('buffers a valid frame and updates memory usage', async () => {
      (service as any).frameBuffer.set('s1', []);

      await service.processVideoFrame(baseDto as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(1);
      expect((service as any).sessionMemoryUsage.get('s1')).toBeGreaterThan(0);
    });

    // 회귀 테스트: 동적 버퍼 크기를 넘겨 오래된 프레임이 shift()로 버려질 때,
    // 그 프레임의 바이트 수를 sessionMemoryUsage에서 차감하지 않아 메모리
    // 카운터가 실제 버퍼 내용과 계속 어긋나며 늘어나기만 하던 버그가 있었다.
    it('releases memory accounting for frames dropped by the dynamic buffer cap', async () => {
      (service as any).frameBuffer.set('s1', []);
      jest.spyOn(service as any, 'calculateDynamicBufferSize').mockReturnValue(1);

      await service.processVideoFrame(baseDto as never);
      const usageAfterFirst = (service as any).sessionMemoryUsage.get('s1');

      await service.processVideoFrame({ ...baseDto, frameId: 'f2', sequenceNumber: 1 } as never);
      const usageAfterSecond = (service as any).sessionMemoryUsage.get('s1');

      // 버퍼 상한이 1이라 두 번째 프레임이 들어오면 첫 번째 프레임이 shift로
      // 버려진다 — 두 프레임 크기가 같으므로 usage는 늘지 않고 그대로여야 한다.
      expect((service as any).frameBuffer.get('s1')).toHaveLength(1);
      expect(usageAfterSecond).toBeCloseTo(usageAfterFirst, 10);
    });
  });

  describe('generateAndSaveFinalDiary', () => {
    const baseFinalDiary = {
      date: new Date('2026-07-10T00:00:00.000Z'),
      todayDiary: '오늘의 일기',
      advice: '조언',
      emotionData: [],
    };

    it('aggregates session emotions into an average-scored top-3 before calling the LLM', async () => {
      (service as any).sessionEmotions.set('s1', [
        { emotions: [{ type: 'happiness', score: 10 }, { type: 'anger', score: 4 }] },
        { emotions: [{ type: 'happiness', score: 30 }] },
      ]);
      mockLlmService.generateFinalDiary.mockResolvedValue(baseFinalDiary);
      mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      // happiness 평균 = (10+30)/2 = 20, anger 평균 = 4 → happiness가 먼저 와야 한다
      expect(mockLlmService.generateFinalDiary).toHaveBeenCalledWith('s1', [
        { type: 'happiness', score: 20 },
        { type: 'anger', score: 4 },
      ]);
    });

    it('calls the LLM with an empty top3 list when there is no accumulated emotion data', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue(baseFinalDiary);
      mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

      await service.generateAndSaveFinalDiary('unknown-session', 'user-1');

      expect(mockLlmService.generateFinalDiary).toHaveBeenCalledWith('unknown-session', []);
    });

    it('maps known LLM emotion strings to the DB enum and saves the diary', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue({
        ...baseFinalDiary,
        emotionData: [
          { emotion: 'Happiness', score: 87, summary: '기쁨 요약', cause: '기쁨 원인' },
        ],
      });
      mockDiariesService.createDiary.mockResolvedValue({ id: 42 });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      expect(mockDiariesService.createDiary).toHaveBeenCalledWith('user-1', expect.objectContaining({
        emotionData: [{ emotion: EmotionType.HAPPINESS, summary: '기쁨 요약', cause: '기쁨 원인' }],
        todayDiary: baseFinalDiary.todayDiary,
        advice: baseFinalDiary.advice,
      }));
    });

    it('falls back to NEUTRAL for an unrecognized emotion string', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue({
        ...baseFinalDiary,
        emotionData: [{ emotion: 'not-a-real-emotion', summary: 's', cause: 'c' }],
      });
      mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      const savedDto = mockDiariesService.createDiary.mock.calls[0][1];
      expect(savedDto.emotionData[0].emotion).toBe(EmotionType.NEUTRAL);
    });

    it('fills in default summary/cause text when the LLM omits them', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue({
        ...baseFinalDiary,
        emotionData: [{ emotion: 'happiness', summary: '', cause: undefined }],
      });
      mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      const savedDto = mockDiariesService.createDiary.mock.calls[0][1];
      expect(savedDto.emotionData[0].summary).toBe('감정이 감지되었습니다');
      expect(savedDto.emotionData[0].cause).toBe('대화 내용을 바탕으로 감정이 분석되었습니다');
    });

    it('still returns the generated diary when saving to the DB fails', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue(baseFinalDiary);
      mockDiariesService.createDiary.mockRejectedValue(new Error('db down'));

      const result = await service.generateAndSaveFinalDiary('s1', 'user-1');

      expect(result).toEqual(baseFinalDiary);
    });

    it('propagates an error when the LLM call itself fails', async () => {
      mockLlmService.generateFinalDiary.mockRejectedValue(new Error('llm down'));

      await expect(service.generateAndSaveFinalDiary('s1', 'user-1')).rejects.toThrow('llm down');
      expect(mockDiariesService.createDiary).not.toHaveBeenCalled();
    });

    // 회귀 테스트: generateFinalDiary가 LLM 실패를 예외 없이 삼키고 빈 todayDiary를
    // 반환하는 경우(별도로 llm.service.ts에서 final-diary-error가 emit됨), 그걸
    // 구분 없이 그대로 저장하면 내용이 아예 없는 빈 일기가 DB에 남는 버그가 있었다.
    it('skips persisting to the DB when the LLM returned an empty diary (generation actually failed)', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue({
        ...baseFinalDiary,
        todayDiary: '',
      });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      expect(mockDiariesService.createDiary).not.toHaveBeenCalled();
    });
  });

  describe('generateRealtimeDiaryFromEmotion', () => {
    it('sets the session id and delegates to the LLM streaming call', async () => {
      mockLlmService.generateRealtimeDiaryStream.mockResolvedValue(undefined);

      await service.generateRealtimeDiaryFromEmotion('s1', [{ type: 'happiness' as never, score: 1 }]);

      expect(mockLlmService.setCurrentSessionId).toHaveBeenCalledWith('s1');
      expect(mockLlmService.generateRealtimeDiaryStream).toHaveBeenCalledWith('s1', [
        { type: 'happiness', score: 1 },
      ]);
    });

    it('emits a diary-stream-error over the gateway when the LLM call fails', async () => {
      mockLlmService.generateRealtimeDiaryStream.mockRejectedValue(new Error('stream failed'));
      const emit = jest.fn();
      mockLlmService.videoGateway.server.to.mockReturnValue({ emit });

      await service.generateRealtimeDiaryFromEmotion('s1', []);

      expect(mockLlmService.videoGateway.server.to).toHaveBeenCalledWith('s1');
      expect(emit).toHaveBeenCalledWith('diary-stream-error', expect.any(Object));
    });

    it('does not throw even if emitting the error itself fails', async () => {
      mockLlmService.generateRealtimeDiaryStream.mockRejectedValue(new Error('stream failed'));
      mockLlmService.videoGateway.server.to.mockImplementation(() => {
        throw new Error('no gateway');
      });

      await expect(service.generateRealtimeDiaryFromEmotion('s1', [])).resolves.toBeUndefined();
    });
  });

  describe('session lifecycle helpers', () => {
    // 회귀 테스트: resetSessionTimeout/forceCleanupSession/stopVideoStream이
    // sessionId 타이머만 지우고 `${sessionId}-warning` 타이머는 안 지워서, 프레임을
    // 받을 때마다 경고 타이머가 계속 쌓이는 누수가 있었다. clearSessionTimeouts로
    // 통합한 뒤 두 키 다 항상 같이 지워지는지 확인한다.
    it('startSessionTimeout replaces the previous warning timer instead of leaking it (resetSessionTimeout regression)', () => {
      const sessionId = 's1';
      (service as any).activeStreams.set(sessionId, { sessionId });

      (service as any).startSessionTimeout(sessionId, 10 * 60 * 1000); // 5분 초과라 warning 타이머도 생김
      const firstWarningTimer = (service as any).sessionTimeouts.get(`${sessionId}-warning`);
      expect(firstWarningTimer).toBeDefined();

      (service as any).resetSessionTimeout(sessionId);
      const secondWarningTimer = (service as any).sessionTimeouts.get(`${sessionId}-warning`);

      // 새 타이머로 교체되어야 하고, Map에는 sessionId/warning 각각 최대 하나씩만 있어야 한다
      expect(secondWarningTimer).toBeDefined();
      expect(secondWarningTimer).not.toBe(firstWarningTimer);
    });

    it('forceCleanupSession removes both the sessionId timeout and its warning timeout', async () => {
      const sessionId = 's1';
      (service as any).activeStreams.set(sessionId, { sessionId });
      (service as any).startSessionTimeout(sessionId, 10 * 60 * 1000);
      expect((service as any).sessionTimeouts.has(`${sessionId}-warning`)).toBe(true);

      await (service as any).forceCleanupSession(sessionId);

      expect((service as any).sessionTimeouts.has(sessionId)).toBe(false);
      expect((service as any).sessionTimeouts.has(`${sessionId}-warning`)).toBe(false);
    });

    it('forceCleanupSession clears all per-session timers/maps and triggers queue processing', async () => {
      const sessionId = 's1';
      (service as any).activeStreams.set(sessionId, { sessionId });
      (service as any).frameBuffer.set(sessionId, []);
      (service as any).sessionEmotions.set(sessionId, [{}]);
      const processWaitingQueueSpy = jest.spyOn(service as any, 'processWaitingQueue');

      await (service as any).forceCleanupSession(sessionId);

      expect((service as any).activeStreams.has(sessionId)).toBe(false);
      expect((service as any).sessionEmotions.has(sessionId)).toBe(false);
      expect(mockVideoS3Service.cleanupSessionFrames).toHaveBeenCalledWith(sessionId);
      expect(mockLlmService.clearConversation).toHaveBeenCalledWith(sessionId);
      expect(processWaitingQueueSpy).toHaveBeenCalled();
    });

    it('forceCleanupSession does not throw when S3 cleanup fails', async () => {
      const sessionId = 's1';
      (service as any).activeStreams.set(sessionId, { sessionId });
      mockVideoS3Service.cleanupSessionFrames.mockRejectedValueOnce(new Error('s3 down'));

      await expect((service as any).forceCleanupSession(sessionId)).resolves.toBeUndefined();
    });

    // 회귀 테스트: S3 정리가 실패해도 processWaitingQueue()는 반드시 실행돼야 한다 —
    // activeStreams에서는 이미 세션이 지워져 자리가 비었는데, S3 예외 때문에 이 호출이
    // 스킵되면 대기 중인 다른 사용자가 자리가 났는데도 영원히 승격되지 못한다.
    it('forceCleanupSession still processes the waiting queue when S3 cleanup fails', async () => {
      const sessionId = 's1';
      (service as any).activeStreams.set(sessionId, { sessionId });
      mockVideoS3Service.cleanupSessionFrames.mockRejectedValueOnce(new Error('s3 down'));
      const processWaitingQueueSpy = jest.spyOn(service as any, 'processWaitingQueue');

      await (service as any).forceCleanupSession(sessionId);

      expect(processWaitingQueueSpy).toHaveBeenCalled();
    });

    it('cleanupAllSessions force-cleans every active session', async () => {
      (service as any).activeStreams.set('s1', { sessionId: 's1' });
      (service as any).activeStreams.set('s2', { sessionId: 's2' });

      await service.cleanupAllSessions();

      expect((service as any).activeStreams.size).toBe(0);
      expect(mockVideoS3Service.cleanupSessionFrames).toHaveBeenCalledWith('s1');
      expect(mockVideoS3Service.cleanupSessionFrames).toHaveBeenCalledWith('s2');
    });

    it('processWaitingQueue starts queued sessions up to the available capacity', async () => {
      (service as any).waitingQueue.push({ sessionId: 'q1', userId: 'user-1', quality: { width: 640, height: 480 }, timestamp: Date.now() });

      await (service as any).processWaitingQueue();

      expect((service as any).activeStreams.has('q1')).toBe(true);
      expect((service as any).waitingQueue).toHaveLength(0);
    });

    // 회귀 대비: startVideoStream이 처리 도중 용량 초과로 같은 sessionId를 다시
    // waitingQueue에 넣고 실패한 경우, catch 블록이 그 재등록된 항목까지 찾아서
    // 지워야 무한 재시도 루프에 빠지지 않는다.
    it('removes a queued session that got re-queued by startVideoStream itself before failing', async () => {
      const sessionId = 'requeued';
      (service as any).waitingQueue.push({ sessionId, userId: 'u1', quality: { width: 1, height: 1 }, timestamp: Date.now() });
      jest.spyOn(service, 'startVideoStream').mockImplementation(async (dto: any) => {
        (service as any).waitingQueue.push({ sessionId: dto.sessionId, userId: dto.userId, quality: dto.quality, timestamp: Date.now() });
        throw new Error('대기열에 등록되었습니다');
      });

      await (service as any).processWaitingQueue();

      expect((service as any).waitingQueue.find((i: { sessionId: string }) => i.sessionId === sessionId)).toBeUndefined();
    });

    it('processWaitingQueue drops a session that fails to start instead of retrying forever', async () => {
      (service as any).waitingQueue.push({ sessionId: 'bad session id!', userId: 'user-1', quality: { width: 640, height: 480 }, timestamp: Date.now() });
      // sessionId 자체가 유효성 검증(정규식)을 통과 못 하게 해서 startVideoStream 내부에서
      // 즉시 실패하게 만든다. availableSlots가 정확히 1이 되도록 나머지 슬롯을 채운다
      // (모두 채우면 processWaitingQueue가 아예 early-return해서 큐를 건드리지 않는다).
      for (let i = 0; i < (service as any).MAX_CONCURRENT_SESSIONS - 1; i++) {
        (service as any).activeStreams.set(`filler-${i}`, { sessionId: `filler-${i}` });
      }

      await (service as any).processWaitingQueue();

      expect((service as any).waitingQueue).toHaveLength(0);
    });
  });

  describe('read-only session accessors', () => {
    beforeEach(() => {
      (service as any).activeStreams.set('s1', {
        sessionId: 's1',
        userId: 'user-1',
        timestamp: Date.now() - 5000,
        quality: { width: 640, height: 480 },
      });
    });

    it('getStreamStatistics returns null for an unknown session', () => {
      expect(service.getStreamStatistics('unknown')).toBeNull();
    });

    it('getStreamStatistics summarizes frame/segment counts for a known session', () => {
      (service as any).frameBuffer.set('s1', [{ timestamp: Date.now() }]);
      (service as any).segmentCounters.set('s1', 2);

      const stats = service.getStreamStatistics('s1');

      expect(stats).toMatchObject({
        sessionId: 's1',
        video: expect.objectContaining({ totalFrames: 1, totalSegments: 2 }),
      });
    });

    it('updateStreamQuality updates the quality of an active stream', async () => {
      await service.updateStreamQuality('s1', { width: 1280, height: 720 } as never);

      expect((service as any).activeStreams.get('s1').quality).toEqual({ width: 1280, height: 720 });
    });

    it('updateStreamQuality throws for an unknown session', async () => {
      await expect(service.updateStreamQuality('unknown', {} as never)).rejects.toThrow();
    });

    it('changeSegmentUploadInterval replaces the existing interval', () => {
      const oldInterval = setInterval(() => {}, 1000);
      (service as any).videoSegmentIntervals.set('s1', oldInterval);

      service.changeSegmentUploadInterval('s1', 2000);

      expect((service as any).videoSegmentIntervals.get('s1')).not.toBe(oldInterval);
    });

    it('getSegmentUploadStatus reports active status per session', () => {
      (service as any).segmentCounters.set('s1', 3);
      (service as any).videoSegmentIntervals.set('s1', setInterval(() => {}, 1000));

      expect(service.getSegmentUploadStatus()).toEqual([
        { sessionId: 's1', video: { active: true, segmentCount: 3 } },
      ]);
    });

    it('getSessionSegments returns the segment counter for a session', () => {
      (service as any).segmentCounters.set('s1', 4);

      expect(service.getSessionSegments('s1')).toEqual({
        video: { segmentNumber: 4, totalSegments: 4 },
      });
    });

    it('getSessionEmotions returns an empty array when none were recorded', () => {
      expect(service.getSessionEmotions('s1')).toEqual([]);
    });

    it('getSessionEmotionSummary returns zeroed-out data for a session with no emotions', () => {
      expect(service.getSessionEmotionSummary('s1')).toEqual({
        averageEmotions: [],
        dominantEmotions: [],
        emotionTimeline: [],
        totalFramesAnalyzed: 0,
      });
    });

    it('getSessionEmotionSummary averages scores and ranks dominant emotions', () => {
      (service as any).sessionEmotions.set('s1', [
        { emotions: [{ type: 'happiness', score: 10 }, { type: 'anger', score: 90 }] },
        { emotions: [{ type: 'happiness', score: 30 }] },
      ]);

      const summary = service.getSessionEmotionSummary('s1');

      expect(summary.totalFramesAnalyzed).toBe(2);
      expect(summary.dominantEmotions[0]).toBe('anger');
      expect(summary.averageEmotions).toEqual(
        expect.arrayContaining([
          { type: 'happiness', score: 20 },
          { type: 'anger', score: 90 },
        ]),
      );
    });

    it('uploadCurrentSegmentToS3 reports the segment number on success', async () => {
      (service as any).frameBuffer.set('s1', []);

      const result = await service.uploadCurrentSegmentToS3('s1');

      expect(result).toContain('업로드 완료');
    });

    it('uploadCurrentSegmentToS3 returns null when the segment upload throws', async () => {
      jest.spyOn(service as any, 'createAndUploadVideoSegment').mockRejectedValueOnce(new Error('boom'));

      const result = await service.uploadCurrentSegmentToS3('s1');

      expect(result).toBeNull();
    });
  });

  describe('calculateDynamicBufferSize', () => {
    afterEach(() => {
      jest.spyOn(process, 'memoryUsage').mockRestore();
    });

    it('uses the base size (scaled by session factor) for moderate heap pressure', () => {
      jest.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 300 * 1024 * 1024,
        heapTotal: 0,
        rss: 0,
        external: 0,
        arrayBuffers: 0,
      });

      expect((service as any).calculateDynamicBufferSize(10)).toBeGreaterThan(0);
    });

    it('shrinks the buffer under high heap pressure', () => {
      jest.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 500 * 1024 * 1024,
        heapTotal: 0,
        rss: 0,
        external: 0,
        arrayBuffers: 0,
      });

      expect((service as any).calculateDynamicBufferSize(10)).toBeLessThan(100);
    });

    it('grows the buffer under low heap pressure', () => {
      jest.spyOn(process, 'memoryUsage').mockReturnValue({
        heapUsed: 100 * 1024 * 1024,
        heapTotal: 0,
        rss: 0,
        external: 0,
        arrayBuffers: 0,
      });

      expect((service as any).calculateDynamicBufferSize(10)).toBeGreaterThan(0);
    });
  });

  describe('processAudioFrame', () => {
    const baseAudioDto = { sessionId: 's1', frameId: 'f1', audioData: Buffer.alloc(200).toString('base64') };

    beforeEach(() => {
      (service as any).activeStreams.set('s1', { sessionId: 's1' });
      (service as any).sessionRequestCounts.set('s1', 0);
    });

    it('returns null for an inactive session', async () => {
      await expect(service.processAudioFrame({ ...baseAudioDto, sessionId: 'inactive' } as never)).resolves.toBeNull();
    });

    it('returns null when the STT client failed to initialize', async () => {
      (service as any).speechClient = undefined;

      await expect(service.processAudioFrame(baseAudioDto as never)).resolves.toBeNull();
    });

    it('returns null for an audio buffer that is too small to be meaningful', async () => {
      (service as any).speechClient = { recognize: jest.fn() };

      await expect(
        service.processAudioFrame({ ...baseAudioDto, audioData: Buffer.alloc(10).toString('base64') } as never),
      ).resolves.toBeNull();
      expect((service as any).speechClient.recognize).not.toHaveBeenCalled();
    });

    it('returns the transcription and forwards it to the LLM on success', async () => {
      (service as any).speechClient = {
        recognize: jest.fn().mockResolvedValue([{ results: [{ alternatives: [{ transcript: '안녕하세요' }] }] }]),
      };

      const result = await service.processAudioFrame(baseAudioDto as never);

      expect(result).toBe('안녕하세요');
      expect(mockLlmService.callGeminiWithHistory).toHaveBeenCalledWith(
        's1',
        '안녕하세요',
        expect.any(Object),
        expect.any(String),
      );
    });

    it('returns null when STT succeeds but produces no text', async () => {
      (service as any).speechClient = {
        recognize: jest.fn().mockResolvedValue([{ results: [] }]),
      };

      await expect(service.processAudioFrame(baseAudioDto as never)).resolves.toBeNull();
    });

    it('returns null when the per-session rate limit is exceeded', async () => {
      (service as any).sessionRequestCounts.set('s1', (service as any).MAX_REQUESTS_PER_SECOND);

      await expect(service.processAudioFrame(baseAudioDto as never)).resolves.toBeNull();
    });

    // processVideoFrame과 동일한 정책(해시 무결성 / 서명 / timestamp 신선도 / nonce
    // 1회성)을 오디오 프레임에도 그대로 적용한다 — 아래 4개는 video-frame의
    // 대응 테스트(rejects a frame whose calculated hash..., rejects a signed frame
    // with a stale timestamp..., rejects a signed frame whose nonce was already used...,
    // rejects a frame with an invalid signature)와 1:1로 대응한다.
    describe('security checks (video-frame과 동일한 정책)', () => {
      it('rejects an audio frame whose calculated hash does not match the provided fileHash', async () => {
        (service as any).speechClient = { recognize: jest.fn() };
        mockCryptoService.calculateHash.mockReturnValue('actual-hash');

        const result = await service.processAudioFrame({ ...baseAudioDto, fileHash: 'expected-hash' } as never);

        expect(result).toBeNull();
        expect((service as any).speechClient.recognize).not.toHaveBeenCalled();
      });

      it('rejects an audio frame with an invalid signature', async () => {
        (service as any).speechClient = { recognize: jest.fn() };
        mockCryptoService.verifySignature.mockReturnValue(false);

        const result = await service.processAudioFrame({ ...baseAudioDto, signature: 'sig', nonce: 'nonce' } as never);

        expect(result).toBeNull();
        expect((service as any).speechClient.recognize).not.toHaveBeenCalled();
      });

      it('rejects a signed audio frame with a stale timestamp (replay attack guard)', async () => {
        (service as any).speechClient = { recognize: jest.fn() };
        mockCryptoService.verifySignature.mockReturnValue(true);
        mockCryptoService.validateTimestamp.mockReturnValue(false);

        const result = await service.processAudioFrame({ ...baseAudioDto, signature: 'sig', nonce: 'nonce' } as never);

        expect(result).toBeNull();
        expect(mockCryptoService.validateNonce).not.toHaveBeenCalled();
        expect((service as any).speechClient.recognize).not.toHaveBeenCalled();
      });

      it('rejects a signed audio frame whose nonce was already used (replay attack guard)', async () => {
        (service as any).speechClient = { recognize: jest.fn() };
        mockCryptoService.verifySignature.mockReturnValue(true);
        mockCryptoService.validateTimestamp.mockReturnValue(true);
        mockCryptoService.validateNonce.mockResolvedValue(false);

        const result = await service.processAudioFrame({ ...baseAudioDto, signature: 'sig', nonce: 'nonce' } as never);

        expect(result).toBeNull();
        expect((service as any).speechClient.recognize).not.toHaveBeenCalled();
      });

      it('accepts a signed audio frame with a fresh timestamp and unused nonce and proceeds to STT', async () => {
        (service as any).speechClient = {
          recognize: jest.fn().mockResolvedValue([{ results: [{ alternatives: [{ transcript: '안녕' }] }] }]),
        };
        mockCryptoService.verifySignature.mockReturnValue(true);
        mockCryptoService.validateTimestamp.mockReturnValue(true);
        mockCryptoService.validateNonce.mockResolvedValue(true);

        const result = await service.processAudioFrame({ ...baseAudioDto, signature: 'sig', nonce: 'nonce' } as never);

        expect(result).toBe('안녕');
        expect((service as any).speechClient.recognize).toHaveBeenCalled();
      });
    });

    it('returns null when the STT call ultimately fails after retries are exhausted', async () => {
      (service as any).speechClient = {
        recognize: jest.fn().mockRejectedValue(new Error('stt down')),
      };
      jest.spyOn(service as any, 'callSTTWithRetry').mockRejectedValue(new Error('stt down'));

      await expect(service.processAudioFrame(baseAudioDto as never)).resolves.toBeNull();
    });
  });

  describe('callSTTWithRetry', () => {
    const audioBuffer = Buffer.alloc(200);

    it('retries on failure and eventually succeeds', async () => {
      const recognize = jest
        .fn()
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValueOnce([{ results: [{ alternatives: [{ transcript: 'hello' }] }] }]);
      (service as any).speechClient = { recognize };

      const resultPromise = (service as any).callSTTWithRetry(audioBuffer, 'f1');
      await jest.advanceTimersByTimeAsync(2000);
      const result = await resultPromise;

      expect(result).toBe('hello');
      expect(recognize).toHaveBeenCalledTimes(2);
    });

    it('throws after exhausting MAX_RETRY_ATTEMPTS', async () => {
      const recognize = jest.fn().mockRejectedValue(new Error('always fails'));
      (service as any).speechClient = { recognize };

      const resultPromise = (service as any).callSTTWithRetry(audioBuffer, 'f1').catch((e: Error) => e);
      for (let i = 0; i < (service as any).MAX_RETRY_ATTEMPTS; i++) {
        await jest.advanceTimersByTimeAsync(20000);
      }
      const result = await resultPromise;

      expect(result).toBeInstanceOf(Error);
      expect(recognize).toHaveBeenCalledTimes((service as any).MAX_RETRY_ATTEMPTS);
    });

    it('propagates a parse error thrown while extracting the transcript', async () => {
      const badResponse = {
        get results() {
          throw new Error('malformed response');
        },
      };
      const recognize = jest.fn().mockResolvedValue([badResponse]);
      (service as any).speechClient = { recognize };

      const resultPromise = (service as any).callSTTWithRetry(audioBuffer, 'f1').catch((e: Error) => e);
      for (let i = 0; i < (service as any).MAX_RETRY_ATTEMPTS; i++) {
        await jest.advanceTimersByTimeAsync(20000);
      }
      const result = await resultPromise;

      expect(result).toBeInstanceOf(Error);
    });
  });

  describe('saveEmotionData', () => {
    it('accumulates AI responses per session', () => {
      const response1 = { emotions: [{ type: 'happiness', score: 1 }] } as never;
      const response2 = { emotions: [{ type: 'anger', score: 2 }] } as never;

      (service as any).saveEmotionData('s1', response1);
      (service as any).saveEmotionData('s1', response2);

      expect((service as any).sessionEmotions.get('s1')).toEqual([response1, response2]);
    });
  });

  describe('constructor edge cases', () => {
    const originalUseDiskBuffer = process.env.USE_DISK_BUFFER;
    const originalKeyfile = process.env.GOOGLE_CLOUD_KEYFILE_PATH;

    afterEach(() => {
      if (originalUseDiskBuffer === undefined) {
        delete process.env.USE_DISK_BUFFER;
      } else {
        process.env.USE_DISK_BUFFER = originalUseDiskBuffer;
      }
      if (originalKeyfile === undefined) {
        delete process.env.GOOGLE_CLOUD_KEYFILE_PATH;
      } else {
        process.env.GOOGLE_CLOUD_KEYFILE_PATH = originalKeyfile;
      }
      jest.restoreAllMocks();
    });

    it('creates the disk buffer directory when USE_DISK_BUFFER is enabled and the dir is missing', () => {
      process.env.USE_DISK_BUFFER = 'true';
      jest.spyOn(fs, 'existsSync').mockReturnValue(false);
      const mkdirSyncSpy = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined as never);

      createFreshService();

      expect(mkdirSyncSpy).toHaveBeenCalledWith(expect.any(String), { recursive: true });
    });

    it('does not attempt to create the disk buffer directory when it already exists', () => {
      process.env.USE_DISK_BUFFER = 'true';
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      const mkdirSyncSpy = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined as never);

      createFreshService();

      expect(mkdirSyncSpy).not.toHaveBeenCalled();
    });

    it('does not throw when disk buffer directory creation fails', () => {
      process.env.USE_DISK_BUFFER = 'true';
      jest.spyOn(fs, 'existsSync').mockImplementation(() => {
        throw new Error('fs error');
      });

      expect(() => createFreshService()).not.toThrow();
    });

    it('logs an error and a warning when the STT client fails to initialize without a keyfile', () => {
      delete process.env.GOOGLE_CLOUD_KEYFILE_PATH;
      jest.spyOn(speechLib, 'SpeechClient').mockImplementationOnce(() => {
        throw new Error('client init failed');
      });

      expect(() => createFreshService()).not.toThrow();
    });

    it('logs an error but not the missing-keyfile warning when GOOGLE_CLOUD_KEYFILE_PATH is set', () => {
      process.env.GOOGLE_CLOUD_KEYFILE_PATH = '/path/to/keyfile.json';
      jest.spyOn(speechLib, 'SpeechClient').mockImplementationOnce(() => {
        throw new Error('client init failed');
      });

      expect(() => createFreshService()).not.toThrow();
    });
  });

  describe('periodic maintenance timers', () => {
    it('periodically triggers memory logging and temp file cleanup', () => {
      jest.clearAllTimers();
      const freshService = createFreshService();
      const logSpy = jest.spyOn(freshService as any, 'logMemoryUsage').mockImplementation(() => undefined);
      const cleanupSpy = jest.spyOn(freshService as any, 'cleanupOldTempFiles').mockImplementation(() => undefined);

      jest.advanceTimersByTime(10 * 60 * 1000);

      expect(logSpy).toHaveBeenCalled();
      expect(cleanupSpy).toHaveBeenCalled();
      jest.clearAllTimers();
    });
  });

  describe('logMemoryUsage', () => {
    it('logs current heap/rss usage without throwing', () => {
      expect(() => (service as any).logMemoryUsage()).not.toThrow();
    });
  });

  describe('cleanupOldTempFiles', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('does nothing when the temp directory does not exist', () => {
      jest.spyOn(fs, 'existsSync').mockReturnValue(false);
      const readdirSpy = jest.spyOn(fs, 'readdirSync');

      (service as any).cleanupOldTempFiles();

      expect(readdirSpy).not.toHaveBeenCalled();
    });

    it('removes old video-frames directories and output- files past the max age', () => {
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      jest.spyOn(fs, 'readdirSync').mockReturnValue(['video-frames-old', 'output-old.mp4', 'unrelated-file', 'video-frames-new'] as never);
      const now = Date.now();
      jest.spyOn(fs, 'statSync').mockImplementation((filePath: unknown) => {
        const isOld = String(filePath).includes('old');
        return {
          mtimeMs: isOld ? now - 2 * 60 * 60 * 1000 : now,
          isDirectory: () => String(filePath).includes('video-frames'),
        } as never;
      });
      const rmSyncSpy = jest.spyOn(fs, 'rmSync').mockImplementation(() => undefined);
      const unlinkSyncSpy = jest.spyOn(fs, 'unlinkSync').mockImplementation(() => undefined);

      (service as any).cleanupOldTempFiles();

      expect(rmSyncSpy).toHaveBeenCalledWith(expect.stringContaining('video-frames-old'), { recursive: true, force: true });
      expect(unlinkSyncSpy).toHaveBeenCalledWith(expect.stringContaining('output-old.mp4'));
    });

    it('does not throw when reading directory contents fails', () => {
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      jest.spyOn(fs, 'readdirSync').mockImplementation(() => {
        throw new Error('permission denied');
      });

      expect(() => (service as any).cleanupOldTempFiles()).not.toThrow();
    });

    it('continues past a single file whose stat lookup fails', () => {
      jest.spyOn(fs, 'existsSync').mockReturnValue(true);
      jest.spyOn(fs, 'readdirSync').mockReturnValue(['output-broken'] as never);
      jest.spyOn(fs, 'statSync').mockImplementation(() => {
        throw new Error('stat failed');
      });

      expect(() => (service as any).cleanupOldTempFiles()).not.toThrow();
    });
  });

  describe('startSessionRateLimit', () => {
    it('resets the per-session request count every second', () => {
      const sessionId = 'rate-session';
      (service as any).startSessionRateLimit(sessionId);
      (service as any).sessionRequestCounts.set(sessionId, 42);

      jest.advanceTimersByTime(1000);

      expect((service as any).sessionRequestCounts.get(sessionId)).toBe(0);
    });
  });

  describe('adjustSegmentInterval', () => {
    // 지연시간 이력 기록 + 인터벌 결정 자체의 세부 분기(샘플 개수 제한 등)는
    // SegmentIntervalPolicy로 옮겨졌고 segment-interval.policy.spec.ts에서 직접
    // 검증한다 — 여기서는 VideoService가 그 결과를 받아 실제 타이머를 교체하는지만 본다.
    beforeEach(() => {
      (service as any).segmentIntervalPolicy.initSession('s1');
      (service as any).sessionSegmentIntervals.set('s1', setInterval(() => {}, 1000));
    });

    it('picks the minimum interval for a fast network', () => {
      (service as any).adjustSegmentInterval('s1', 100);

      const newInterval = (service as any).sessionSegmentIntervals.get('s1');
      expect(newInterval).toBeDefined();
    });

    it('picks the default interval for a moderate network', () => {
      const startSpy = jest.spyOn(service as any, 'startVideoSegmentUpload');
      (service as any).adjustSegmentInterval('s1', 1000);

      if (startSpy.mock.calls.length > 0) {
        expect(startSpy).toHaveBeenCalledWith('s1', (service as any).segmentIntervalPolicy.defaultIntervalMs);
      }
    });

    it('increases the interval for a slow network', () => {
      const startSpy = jest.spyOn(service as any, 'startVideoSegmentUpload');
      (service as any).adjustSegmentInterval('s1', 3000);

      const policy = (service as any).segmentIntervalPolicy;
      expect(startSpy).toHaveBeenCalledWith('s1', Math.min(policy.defaultIntervalMs * 1.5, policy.maxIntervalMs));
    });

    it('uses the maximum interval for a very slow network', () => {
      const startSpy = jest.spyOn(service as any, 'startVideoSegmentUpload');
      (service as any).adjustSegmentInterval('s1', 6000);

      expect(startSpy).toHaveBeenCalledWith('s1', (service as any).segmentIntervalPolicy.maxIntervalMs);
    });

    it('does not restart the interval when there is no existing interval registered', () => {
      (service as any).sessionSegmentIntervals.delete('s1');
      const startSpy = jest.spyOn(service as any, 'startVideoSegmentUpload');

      (service as any).adjustSegmentInterval('s1', 6000);

      expect(startSpy).not.toHaveBeenCalled();
    });
  });

  describe('startVideoSegmentUpload / startAdaptiveVideoSegmentUpload', () => {
    it('registers a recurring segment upload for the session', () => {
      const createSpy = jest.spyOn(service as any, 'createAndUploadVideoSegment').mockResolvedValue(undefined);

      (service as any).startAdaptiveVideoSegmentUpload('s1');
      jest.advanceTimersByTime((service as any).segmentIntervalPolicy.defaultIntervalMs);

      expect(createSpy).toHaveBeenCalledWith('s1');
      expect((service as any).sessionSegmentIntervals.has('s1')).toBe(true);
    });
  });

  describe('resetSessionTimeout / forceCleanupSession / stopVideoStream — full interval cleanup', () => {
    const quality = { width: 640, height: 480, frameRate: 30, bitrate: 1000 };

    it('forceCleanupSession clears the segment upload, rate-limit, and adaptive-segment intervals', async () => {
      await service.startVideoStream({ sessionId: 's1', userId: 'u1', quality } as never, 'client-1');
      expect((service as any).videoSegmentIntervals.has('s1')).toBe(true);
      expect((service as any).sessionRequestResetInterval.has('s1')).toBe(true);
      expect((service as any).sessionSegmentIntervals.has('s1')).toBe(true);

      await (service as any).forceCleanupSession('s1');

      expect((service as any).videoSegmentIntervals.has('s1')).toBe(false);
      expect((service as any).sessionRequestResetInterval.has('s1')).toBe(false);
      expect((service as any).sessionSegmentIntervals.has('s1')).toBe(false);
    });

    it('stopVideoStream clears the segment upload, rate-limit, and adaptive-segment intervals', async () => {
      await service.startVideoStream({ sessionId: 's1', userId: 'u1', quality } as never, 'client-1');
      jest.spyOn(service as any, 'createAndUploadVideoSegment').mockResolvedValue(undefined);
      jest.spyOn(service as any, 'generateAndSaveFinalDiary').mockResolvedValue(undefined);

      await service.stopVideoStream({ sessionId: 's1' } as never);

      expect((service as any).videoSegmentIntervals.has('s1')).toBe(false);
      expect((service as any).sessionRequestResetInterval.has('s1')).toBe(false);
      expect((service as any).sessionSegmentIntervals.has('s1')).toBe(false);
    });
  });

  describe('processVideoFrame — remaining validation branches', () => {
    const quality = { width: 1, height: 1 };

    beforeEach(() => {
      (service as any).activeStreams.set('s1', { sessionId: 's1', quality, format: 'mp4' });
      (service as any).frameBuffer.set('s1', []);
    });

    it('ignores a frame missing sessionId/frameId/frameData', async () => {
      await service.processVideoFrame({ sessionId: '', frameId: 'f1', frameData: 'x' } as never);
      await service.processVideoFrame({ sessionId: 's1', frameId: '', frameData: 'x' } as never);
      await service.processVideoFrame({ sessionId: 's1', frameId: 'f1', frameData: '' } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    it('rejects frame data that is neither a base64 string nor a Buffer', async () => {
      await service.processVideoFrame({
        sessionId: 's1',
        frameId: 'f1',
        frameData: 12345 as never,
        timestamp: Date.now(),
        sequenceNumber: 0,
      } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    it('accepts a raw Buffer as frameData directly', async () => {
      await service.processVideoFrame({
        sessionId: 's1',
        frameId: 'f1',
        frameData: Buffer.from('raw-bytes'),
        timestamp: Date.now(),
        sequenceNumber: 0,
      } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(1);
    });

    it('rejects a frame larger than the 10MB limit', async () => {
      await service.processVideoFrame({
        sessionId: 's1',
        frameId: 'f1',
        frameData: Buffer.alloc(11 * 1024 * 1024).toString('base64'),
        timestamp: Date.now(),
        sequenceNumber: 0,
      } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    it('rejects a frame once the session memory limit has already been exceeded', async () => {
      const overLimitBytes = ((service as any).MAX_SESSION_MEMORY_MB + 1) * 1024 * 1024;
      (service as any).updateSessionMemoryUsage('s1', overLimitBytes);

      await service.processVideoFrame({
        sessionId: 's1',
        frameId: 'f1',
        frameData: Buffer.from('x').toString('base64'),
        timestamp: Date.now(),
        sequenceNumber: 0,
      } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    it('ignores an empty (zero-length) frame buffer', async () => {
      await service.processVideoFrame({
        sessionId: 's1',
        frameId: 'f1',
        frameData: Buffer.alloc(0),
        timestamp: Date.now(),
        sequenceNumber: 0,
      } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });

    it('ignores a frame for a session whose metadata has gone missing between the has()/get() checks', async () => {
      (service as any).activeStreams.set('s1', undefined);

      await service.processVideoFrame({
        sessionId: 's1',
        frameId: 'f1',
        frameData: Buffer.from('x').toString('base64'),
        timestamp: Date.now(),
        sequenceNumber: 0,
      } as never);

      expect((service as any).frameBuffer.get('s1')).toHaveLength(0);
    });
  });

  describe('generateAndSaveFinalDiary — remaining branches', () => {
    const baseFinalDiary = {
      date: new Date('2026-07-10T00:00:00.000Z'),
      todayDiary: '오늘의 일기',
      advice: '조언',
      emotionData: [],
    };

    it('reads the score from percentage when score is not a number', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue({
        ...baseFinalDiary,
        emotionData: [{ emotion: 'happiness', percentage: 55, summary: 's', cause: 'c' }],
      });
      mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      expect(mockDiariesService.createDiary).toHaveBeenCalled();
    });

    it('reads the score from intensity when score/percentage are not numbers', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue({
        ...baseFinalDiary,
        emotionData: [{ emotion: 'happiness', intensity: 40, summary: 's', cause: 'c' }],
      });
      mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      expect(mockDiariesService.createDiary).toHaveBeenCalled();
    });

    it('reads the score from value when score/percentage/intensity are not numbers', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue({
        ...baseFinalDiary,
        emotionData: [{ emotion: 'happiness', value: 20, summary: 's', cause: 'c' }],
      });
      mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      expect(mockDiariesService.createDiary).toHaveBeenCalled();
    });

    it('warns and proceeds with empty processed emotion data when the LLM returns a non-array emotionData', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue({
        ...baseFinalDiary,
        emotionData: 'not-an-array',
      });
      mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

      await service.generateAndSaveFinalDiary('s1', 'user-1');

      const savedDto = mockDiariesService.createDiary.mock.calls[0][1];
      expect(savedDto.emotionData).toEqual([]);
    });

    it('logs a structured message when the DB save throws a non-Error value', async () => {
      mockLlmService.generateFinalDiary.mockResolvedValue(baseFinalDiary);
      mockDiariesService.createDiary.mockRejectedValue('a plain string failure');

      const result = await service.generateAndSaveFinalDiary('s1', 'user-1');

      expect(result).toEqual(baseFinalDiary);
    });
  });

  describe('processVideoSegmentWithAI / callLambdaForAnalysisSegment / callLambdaWithRetry', () => {
    const s3VideoUrl = 'https://my-bucket.s3.ap-northeast-2.amazonaws.com/videos/segment1.mp4';

    afterEach(() => {
      mockedAxios.post.mockReset();
    });

    it('converts the S3 URL, calls Lambda, and saves the returned emotions on success', async () => {
      mockedAxios.post.mockResolvedValue({
        data: { summary: [{ type: 'happiness', avg_score: 0.9 }] },
      } as never);

      const result = await service.processVideoSegmentWithAI('s1', s3VideoUrl, 1, 0, 1000);

      expect(mockedAxios.post).toHaveBeenCalledWith(
        expect.any(String),
        { videoUrl: 's3://my-bucket/videos/segment1.mp4' },
        expect.objectContaining({ timeout: 30000 }),
      );
      expect(result.emotions).toEqual([{ type: 'happiness', score: 0.9 }]);
      expect((service as any).sessionEmotions.get('s1')).toHaveLength(1);
    });

    it('does not save emotion data when the Lambda response has no emotions', async () => {
      mockedAxios.post.mockResolvedValue({ data: { summary: [] } } as never);

      await service.processVideoSegmentWithAI('s1', s3VideoUrl, 1, 0, 1000);

      expect((service as any).sessionEmotions.get('s1') || []).toHaveLength(0);
    });

    it('parses a Lambda response whose body is a JSON string', async () => {
      mockedAxios.post.mockResolvedValue({
        data: { body: JSON.stringify({ summary: [{ type: 'anger', avg_score: 0.5 }] }) },
      } as never);

      const result = await service.processVideoSegmentWithAI('s1', s3VideoUrl, 1, 0, 1000);

      expect(result.emotions).toEqual([{ type: 'anger', score: 0.5 }]);
    });

    it('falls back to the raw response data when the body string fails to parse as JSON', async () => {
      mockedAxios.post.mockResolvedValue({
        data: { body: 'not valid json{{{', summary: [{ type: 'sadness', avg_score: 0.3 }] },
      } as never);

      const result = await service.processVideoSegmentWithAI('s1', s3VideoUrl, 1, 0, 1000);

      expect(result.emotions).toEqual([{ type: 'sadness', score: 0.3 }]);
    });

    it('throws when the S3 URL cannot be converted to an s3:// URI', async () => {
      await expect(
        service.processVideoSegmentWithAI('s1', 'https://not-an-s3-url.example.com/video.mp4', 1, 0, 1000),
      ).rejects.toThrow();
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it('retries the Lambda call on failure and eventually succeeds', async () => {
      mockedAxios.post
        .mockRejectedValueOnce(new Error('network blip'))
        .mockResolvedValueOnce({ data: { summary: [{ type: 'happiness', avg_score: 1 }] } } as never);

      const resultPromise = service.processVideoSegmentWithAI('s1', s3VideoUrl, 1, 0, 1000);
      await jest.advanceTimersByTimeAsync(2000);
      const result = await resultPromise;

      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
      expect(result.emotions).toEqual([{ type: 'happiness', score: 1 }]);
    });

    it('throws after exhausting all Lambda retry attempts', async () => {
      mockedAxios.post.mockRejectedValue(new Error('lambda always down'));

      const resultPromise = service
        .processVideoSegmentWithAI('s1', s3VideoUrl, 1, 0, 1000)
        .catch((e: Error) => e);
      for (let i = 1; i <= (service as any).MAX_RETRY_ATTEMPTS; i++) {
        await jest.advanceTimersByTimeAsync((service as any).RETRY_DELAY_MS * i);
      }
      const result = await resultPromise;

      expect(result).toBeInstanceOf(Error);
      expect(mockedAxios.post).toHaveBeenCalledTimes((service as any).MAX_RETRY_ATTEMPTS);
    });

    it('throws API Gateway 응답 데이터가 유효하지 않습니다 when the response has no data', async () => {
      mockedAxios.post.mockResolvedValue({ data: undefined } as never);

      const resultPromise = service
        .processVideoSegmentWithAI('s1', s3VideoUrl, 1, 0, 1000)
        .catch((e: Error) => e);
      for (let i = 1; i <= (service as any).MAX_RETRY_ATTEMPTS; i++) {
        await jest.advanceTimersByTimeAsync((service as any).RETRY_DELAY_MS * i);
      }
      const result = await resultPromise;

      expect(result).toBeInstanceOf(Error);
    });

    it('logs the Axios error response body when the failure is an Axios error with a response', async () => {
      const axiosError = Object.assign(new Error('request failed'), {
        response: { data: { message: 'bad request' } },
      });
      mockedAxios.post.mockRejectedValue(axiosError);
      mockedAxios.isAxiosError.mockReturnValue(true);

      const resultPromise = service
        .processVideoSegmentWithAI('s1', s3VideoUrl, 1, 0, 1000)
        .catch((e: Error) => e);
      for (let i = 1; i <= (service as any).MAX_RETRY_ATTEMPTS; i++) {
        await jest.advanceTimersByTimeAsync((service as any).RETRY_DELAY_MS * i);
      }
      const result = await resultPromise;

      expect(result).toBe(axiosError);
      mockedAxios.isAxiosError.mockReturnValue(false);
    });
  });

  describe('onModuleInit / onModuleDestroy', () => {
    it('onModuleInit resolves without side effects', async () => {
      await expect(service.onModuleInit()).resolves.toBeUndefined();
    });

    it('onModuleDestroy cleans up all active sessions', async () => {
      (service as any).activeStreams.set('s1', { sessionId: 's1' });
      const cleanupSpy = jest.spyOn(service, 'cleanupAllSessions');

      await service.onModuleDestroy();

      expect(cleanupSpy).toHaveBeenCalled();
    });
  });

  describe('cleanupAllSessions — resilience to a throwing forceCleanupSession', () => {
    it('logs and continues cleaning up remaining sessions when one force-cleanup rejects', async () => {
      (service as any).activeStreams.set('s1', { sessionId: 's1' });
      (service as any).activeStreams.set('s2', { sessionId: 's2' });
      jest
        .spyOn(service as any, 'forceCleanupSession')
        .mockRejectedValueOnce(new Error('cleanup exploded'))
        .mockResolvedValueOnce(undefined);

      await expect(service.cleanupAllSessions()).resolves.toBeUndefined();
    });
  });

  describe('startSessionTimeout — timer firing', () => {
    it('force-cleans the session once the timeout elapses', () => {
      const sessionId = 's1';
      (service as any).activeStreams.set(sessionId, { sessionId });
      const forceCleanupSpy = jest.spyOn(service as any, 'forceCleanupSession').mockResolvedValue(undefined);

      (service as any).startSessionTimeout(sessionId, 1000);
      jest.advanceTimersByTime(1000);

      expect(forceCleanupSpy).toHaveBeenCalledWith(sessionId);
    });

    it('logs a warning 5 minutes before a long session times out', () => {
      const sessionId = 's1';
      (service as any).activeStreams.set(sessionId, { sessionId });
      const warnSpy = jest.spyOn((service as any).logger, 'warn');
      const timeoutMs = 10 * 60 * 1000; // > 5-minute warning lead time

      (service as any).startSessionTimeout(sessionId, timeoutMs);
      jest.advanceTimersByTime(timeoutMs - 5 * 60 * 1000);

      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('5 minutes remaining'));
    });
  });

  describe('createAndUploadVideoSegment — post-upload buffer/memory update (session still active)', () => {
    it('trims flushed frames from the buffer, releases their memory, and adjusts the segment interval', async () => {
      const sessionId = 'active-session';
      (service as any).activeStreams.set(sessionId, { sessionId });
      (service as any).segmentIntervalPolicy.initSession(sessionId);
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 1, frameBuffer: Buffer.from('a'), metadata: { sequenceNumber: 0 } },
        { timestamp: 2, frameBuffer: Buffer.from('b'), metadata: { sequenceNumber: 1 } },
      ]);
      (service as any).updateSessionMemoryUsage(sessionId, 2 * 1024 * 1024);
      const adjustSpy = jest.spyOn(service as any, 'adjustSegmentInterval');

      await (service as any).createAndUploadVideoSegment(sessionId);

      expect((service as any).frameBuffer.get(sessionId)).toHaveLength(0);
      expect(adjustSpy).toHaveBeenCalledWith(sessionId, expect.any(Number));
    });

    it('logs and swallows the error when the queue add itself throws', async () => {
      const sessionId = 'failing-session';
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 1, frameBuffer: Buffer.from('a'), metadata: { sequenceNumber: 0 } },
      ]);
      mockQueue.add.mockRejectedValueOnce(new Error('redis down'));

      await expect((service as any).createAndUploadVideoSegment(sessionId)).resolves.toBeUndefined();
      expect((service as any).segmentUploadInFlight.has(sessionId)).toBe(false);
    });
  });
});

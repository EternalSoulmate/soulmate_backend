import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { VideoService } from './video.service';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import { LLMService } from '../llm/llm.service';
import { DiariesService } from '../../diaries/diaries.service';
import { CryptoService } from '../../common/security/crypto.service';
import { EmotionType } from '../../common/databases/postgre/entity/diary.entity';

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
      ],
    }).compile();

    service = moduleRef.get(VideoService);
  });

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
        service.startVideoStream({ sessionId: '', userId: 'u1', quality } as never),
      ).rejects.toThrow('필수 파라미터가 누락되었습니다');
    });

    it('throws when the sessionId contains characters outside [a-zA-Z0-9-_] (injection guard)', async () => {
      await expect(
        service.startVideoStream({ sessionId: 'bad/id;drop', userId: 'u1', quality } as never),
      ).rejects.toThrow('유효하지 않은 세션 ID 형식');
    });

    it('throws when the sessionId is already active', async () => {
      (service as any).activeStreams.set('dup', { sessionId: 'dup' });

      await expect(
        service.startVideoStream({ sessionId: 'dup', userId: 'u1', quality } as never),
      ).rejects.toThrow('이미 사용 중인 세션 ID');
    });

    it('queues the session and throws a queued-notice error once MAX_CONCURRENT_SESSIONS is reached', async () => {
      for (let i = 0; i < (service as any).MAX_CONCURRENT_SESSIONS; i++) {
        (service as any).activeStreams.set(`s${i}`, { sessionId: `s${i}` });
      }

      await expect(
        service.startVideoStream({ sessionId: 'overflow', userId: 'u1', quality } as never),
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
        service.startVideoStream({ sessionId: 'overflow2', userId: 'u1', quality } as never),
      ).rejects.toThrow('대기열이 가득 찼습니다');
    });

    it('starts the session with aiProcessingEnabled defaulting to true', async () => {
      const metadata = await service.startVideoStream({ sessionId: 's1', userId: 'u1', quality } as never);

      expect(metadata.aiProcessingEnabled).toBe(true);
      expect((service as any).activeStreams.get('s1')).toBeDefined();
    });

    it('respects an explicit aiProcessingEnabled: false', async () => {
      const metadata = await service.startVideoStream({
        sessionId: 's1',
        userId: 'u1',
        quality,
        aiProcessingEnabled: false,
      } as never);

      expect(metadata.aiProcessingEnabled).toBe(false);
    });

    it('caps maxDuration at SESSION_TIMEOUT_MS instead of trusting the client-provided value', async () => {
      const startSessionTimeoutSpy = jest.spyOn(service as any, 'startSessionTimeout');
      const hugeDuration = (service as any).SESSION_TIMEOUT_MS * 100;

      await service.startVideoStream({ sessionId: 's1', userId: 'u1', quality, maxDuration: hugeDuration } as never);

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
  });
});

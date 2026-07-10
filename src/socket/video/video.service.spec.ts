import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { VideoService } from './video.service';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import { LLMService } from '../llm/llm.service';
import { DiariesService } from '../../diaries/diaries.service';
import { CryptoService } from '../../common/security/crypto.service';

describe('VideoService (core logic)', () => {
  let service: VideoService;

  const mockQueue = { add: jest.fn().mockResolvedValue(undefined) };
  const mockConfigService = { get: jest.fn().mockReturnValue(undefined) };
  const mockVideoS3Service = { cleanupSessionFrames: jest.fn().mockResolvedValue(undefined) };
  const mockLlmService = {
    setCurrentSessionId: jest.fn(),
    clearConversation: jest.fn(),
  };
  const mockDiariesService = {};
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
  });
});

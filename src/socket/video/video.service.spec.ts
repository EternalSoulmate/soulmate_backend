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
        { provide: VideoS3Service, useValue: {} },
        { provide: LLMService, useValue: {} },
        { provide: DiariesService, useValue: {} },
        { provide: getQueueToken('video-processing'), useValue: mockQueue },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: CryptoService, useValue: {} },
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
        { timestamp: 1, frameBuffer: Buffer.from('a') },
      ]);
      (service as any).segmentUploadInFlight.add(sessionId);

      await (service as any).createAndUploadVideoSegment(sessionId);

      // in-flight 상태였으므로 큐에 아무것도 추가되지 않아야 한다
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('processes and releases the in-flight flag when not already running', async () => {
      const sessionId = 'session-2';
      (service as any).frameBuffer.set(sessionId, [
        { timestamp: 1, frameBuffer: Buffer.from('a') },
      ]);

      await (service as any).createAndUploadVideoSegment(sessionId);

      expect(mockQueue.add).toHaveBeenCalledWith('merge-video', expect.objectContaining({ sessionId }));
      expect((service as any).segmentUploadInFlight.has(sessionId)).toBe(false);
    });
  });
});

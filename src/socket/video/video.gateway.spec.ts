import { VideoGateway, formatValidationErrors } from './video.gateway';
import { VideoService, VideoStreamQueuedException } from './video.service';
import { IJwtService } from '../../auth/service/auth.service.interface';
import { VideoStreamStatus } from './type/video.types';
import { ValidationError } from '@nestjs/common';

describe('VideoGateway', () => {
  let gateway: VideoGateway;

  const mockVideoService = {
    startVideoStream: jest.fn(),
    stopVideoStream: jest.fn(),
    processVideoFrame: jest.fn(),
    processAudioFrame: jest.fn(),
    getActiveStream: jest.fn(),
    getStreamStatus: jest.fn(),
    getAllActiveStreams: jest.fn(),
  };

  const mockJwtService: jest.Mocked<Pick<IJwtService, 'verifyToken'>> = {
    verifyToken: jest.fn(),
  };

  function buildClient(overrides: Partial<{ auth: string; user: { id: string; type: string } }> = {}) {
    return {
      id: 'socket-1',
      connected: true,
      data: overrides.user ? { user: overrides.user } : {},
      handshake: {
        auth: { token: overrides.auth },
        headers: {},
      },
      emit: jest.fn(),
      join: jest.fn(),
      leave: jest.fn(),
      disconnect: jest.fn(),
      to: jest.fn().mockReturnThis(),
    } as never;
  }

  beforeEach(() => {
    // handleConnection()이 startHeartbeat()로 진짜 setInterval(30초)을 거는데,
    // 가짜 타이머 없이 두면 각 테스트가 실제 인터벌 핸들을 남겨 Jest 프로세스가
    // 테스트 종료 후에도 한참 안 끝나는 문제가 있었다.
    jest.useFakeTimers();
    jest.clearAllMocks();
    gateway = new VideoGateway(mockVideoService as unknown as VideoService, mockJwtService as unknown as IJwtService);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  describe('handleConnection', () => {
    it('authenticates with a valid access token and stores the payload on client.data.user', async () => {
      const client = buildClient({ auth: 'Bearer valid-token' });
      mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });

      await gateway.handleConnection(client);

      expect((client as any).data.user).toEqual({ id: 'user-1', email: 'a@a.com', type: 'access' });
      expect((client as any).emit).toHaveBeenCalledWith('connection-established', { clientId: 'socket-1', userId: 'user-1' });
      expect((client as any).disconnect).not.toHaveBeenCalled();
    });

    it('rejects when no token is provided', async () => {
      const client = buildClient({});

      await gateway.handleConnection(client);

      expect((client as any).emit).toHaveBeenCalledWith('connection-error', expect.any(Object));
      expect((client as any).disconnect).toHaveBeenCalled();
      expect(mockJwtService.verifyToken).not.toHaveBeenCalled();
    });

    it('rejects a refresh token used for socket auth (type !== access)', async () => {
      const client = buildClient({ auth: 'Bearer refresh-token' });
      mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'refresh' });

      await gateway.handleConnection(client);

      expect((client as any).emit).toHaveBeenCalledWith('connection-error', expect.any(Object));
      expect((client as any).disconnect).toHaveBeenCalled();
    });

    it('rejects and disconnects when token verification throws', async () => {
      const client = buildClient({ auth: 'Bearer bad-token' });
      mockJwtService.verifyToken.mockRejectedValue(new Error('invalid signature'));

      await gateway.handleConnection(client);

      expect((client as any).emit).toHaveBeenCalledWith('connection-error', expect.any(Object));
      expect((client as any).disconnect).toHaveBeenCalled();
    });
  });

  describe('handleDisconnect', () => {
    it('stops the active video stream for the session the client owned', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 'session-1' });
      await gateway.handleStartVideoStream({ sessionId: 'session-1', userId: 'user-1' } as never, client);

      await gateway.handleDisconnect(client);

      expect(mockVideoService.stopVideoStream).toHaveBeenCalledWith({ sessionId: 'session-1', userId: 'user-1' });
    });

    it('does nothing beyond stopping the heartbeat when the client had no active session', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });

      await gateway.handleDisconnect(client);

      expect(mockVideoService.stopVideoStream).not.toHaveBeenCalled();
    });
  });

  describe('handleStartVideoStream (userId spoofing regression)', () => {
    it('rejects when the DTO userId does not match the authenticated socket user', async () => {
      const client = buildClient({ user: { id: 'real-user', type: 'access' } });

      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'someone-else' } as never, client);

      expect(mockVideoService.startVideoStream).not.toHaveBeenCalled();
      expect((client as any).emit).toHaveBeenCalledWith('video-stream-error', expect.any(Object));
    });

    it('starts the stream, joins the room, and registers the client session on success', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 's1', userId: 'user-1' });

      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);

      expect((client as any).join).toHaveBeenCalledWith('s1');
      expect((client as any).emit).toHaveBeenCalledWith('video-stream-started', expect.objectContaining({ sessionId: 's1' }));
    });

    it('emits video-stream-error when the service throws', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockRejectedValue(new Error('세션 한도 초과'));

      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);

      expect((client as any).emit).toHaveBeenCalledWith('video-stream-error', expect.objectContaining({ error: '세션 한도 초과' }));
    });

    // 회귀 테스트: 대기열 등록은 실패가 아니라 대기 중이므로 video-stream-error가 아닌
    // 별도 이벤트(video-stream-queued)로 알려야 한다.
    it('emits video-stream-queued (not video-stream-error) when the service reports the session was queued', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockRejectedValue(new VideoStreamQueuedException(3));

      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);

      expect((client as any).emit).toHaveBeenCalledWith('video-stream-queued', { sessionId: 's1', queuePosition: 3 });
      expect((client as any).emit).not.toHaveBeenCalledWith('video-stream-error', expect.anything());
    });
  });

  describe('handleQueuedSessionStarted / handleQueuedSessionFailed (대기열 재알림)', () => {
    it('notifies the original client and registers session ownership once a queued session actually starts', () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      (gateway as any).server = { sockets: new Map([['socket-1', client]]) };
      const metadata = { sessionId: 's1', userId: 'user-1' };

      gateway.handleQueuedSessionStarted({ clientId: 'socket-1', sessionId: 's1', metadata: metadata as never });

      expect((client as any).join).toHaveBeenCalledWith('s1');
      expect((client as any).emit).toHaveBeenCalledWith(
        'video-stream-started',
        expect.objectContaining({ sessionId: 's1', metadata, status: VideoStreamStatus.CONNECTED }),
      );
    });

    it('cleans up the orphaned session when the originally-queued client already disconnected', () => {
      (gateway as any).server = { sockets: new Map() };
      mockVideoService.stopVideoStream.mockResolvedValue(undefined);
      const metadata = { sessionId: 's1', userId: 'user-1' };

      gateway.handleQueuedSessionStarted({ clientId: 'gone-socket', sessionId: 's1', metadata: metadata as never });

      expect(mockVideoService.stopVideoStream).toHaveBeenCalledWith({ sessionId: 's1', userId: 'user-1' });
    });

    it('logs but does not throw when cleaning up an orphaned queued session itself fails', async () => {
      (gateway as any).server = { sockets: new Map() };
      mockVideoService.stopVideoStream.mockRejectedValue(new Error('cleanup failed'));
      const metadata = { sessionId: 's1', userId: 'user-1' };

      expect(() =>
        gateway.handleQueuedSessionStarted({ clientId: 'gone-socket', sessionId: 's1', metadata: metadata as never }),
      ).not.toThrow();
      // stopVideoStream의 rejection이 처리될 microtask까지 흘려보낸다
      await Promise.resolve();
      await Promise.resolve();
    });

    it('notifies the original client when a queued session ultimately fails to start', () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      (gateway as any).server = { sockets: new Map([['socket-1', client]]) };

      gateway.handleQueuedSessionFailed({ clientId: 'socket-1', sessionId: 's1', error: '대기열 세션 시작에 실패했습니다.' });

      expect((client as any).emit).toHaveBeenCalledWith('video-stream-error', { sessionId: 's1', error: '대기열 세션 시작에 실패했습니다.' });
    });

    it('does not throw when the originally-queued client already disconnected before the failure notice', () => {
      (gateway as any).server = { sockets: new Map() };

      expect(() =>
        gateway.handleQueuedSessionFailed({ clientId: 'gone-socket', sessionId: 's1', error: 'boom' }),
      ).not.toThrow();
    });
  });

  describe('handleStopVideoStream (userId spoofing regression)', () => {
    it('rejects when the DTO userId does not match the authenticated socket user', async () => {
      const client = buildClient({ user: { id: 'real-user', type: 'access' } });

      await gateway.handleStopVideoStream({ sessionId: 's1', userId: 'someone-else' } as never, client);

      expect(mockVideoService.stopVideoStream).not.toHaveBeenCalled();
    });

    it('stops the stream, leaves the room, and clears the client session on success', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 's1' });
      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);
      mockVideoService.stopVideoStream.mockResolvedValue(undefined);

      await gateway.handleStopVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);

      expect((client as any).leave).toHaveBeenCalledWith('s1');
      expect((client as any).emit).toHaveBeenCalledWith('video-stream-stopped', expect.objectContaining({ status: VideoStreamStatus.STOPPED }));
    });

    // 회귀 테스트: userId 스푸핑 체크만으로는 "본인이 시작한 세션인지"를 확인하지
    // 못해서, 로그인한 아무 사용자나 자기 진짜 userId로 남의 활성 sessionId를 넣어
    // stop-video-stream을 보내면 그 세션을 강제 종료시킬 수 있었다(세션 하이재킹).
    it('rejects stopping a session the client never started, even with a matching userId', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });

      await gateway.handleStopVideoStream({ sessionId: 'victim-session', userId: 'user-1' } as never, client);

      expect(mockVideoService.stopVideoStream).not.toHaveBeenCalled();
      expect((client as any).emit).toHaveBeenCalledWith('video-stream-error', expect.objectContaining({ error: expect.stringContaining('권한') }));
    });
  });

  describe('handleAudioFrame / handleVideoFrame (session-injection regression)', () => {
    it('handleAudioFrame rejects frames for a session the client never started', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });

      await gateway.handleAudioFrame({ sessionId: 'not-mine', frameId: 'f1' } as never, client);

      expect(mockVideoService.processAudioFrame).not.toHaveBeenCalled();
      expect((client as any).emit).toHaveBeenCalledWith('audio-frame-error', expect.objectContaining({ error: expect.stringContaining('권한') }));
    });

    it('handleVideoFrame rejects frames for a session the client never started', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });

      await gateway.handleVideoFrame({ sessionId: 'not-mine', frameId: 'f1' } as never, client);

      expect(mockVideoService.processVideoFrame).not.toHaveBeenCalled();
      expect((client as any).emit).toHaveBeenCalledWith('video-frame-error', expect.objectContaining({ error: expect.stringContaining('권한') }));
    });

    it('handleAudioFrame processes frames for the client\'s own session and emits stt-transcript', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 's1' });
      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);
      mockVideoService.processAudioFrame.mockResolvedValue('hello world');

      await gateway.handleAudioFrame({ sessionId: 's1', frameId: 'f1' } as never, client);

      expect((client as any).emit).toHaveBeenCalledWith('stt-transcript', expect.objectContaining({ text: 'hello world' }));
    });

    it('handleVideoFrame processes frames for the client\'s own session and broadcasts to the room', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 's1' });
      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);
      mockVideoService.processVideoFrame.mockResolvedValue(undefined);

      await gateway.handleVideoFrame({ sessionId: 's1', frameId: 'f1', frameData: 'x', timestamp: 1 } as never, client);

      expect((client as any).to).toHaveBeenCalledWith('s1');
    });
  });

  describe('handleGetStreamStatus (ownership check regression)', () => {
    it('returns an error status without metadata when the requester does not own the session', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.getActiveStream.mockReturnValue({ sessionId: 's1', userId: 'someone-else' });

      await gateway.handleGetStreamStatus({ sessionId: 's1' }, client);

      expect((client as any).emit).toHaveBeenCalledWith(
        'stream-status-response',
        expect.objectContaining({ status: VideoStreamStatus.ERROR, metadata: null }),
      );
    });

    it('returns the real status and metadata when the requester owns the session', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.getActiveStream.mockReturnValue({ sessionId: 's1', userId: 'user-1' });
      mockVideoService.getStreamStatus.mockReturnValue(VideoStreamStatus.STREAMING);

      await gateway.handleGetStreamStatus({ sessionId: 's1' }, client);

      expect((client as any).emit).toHaveBeenCalledWith(
        'stream-status-response',
        expect.objectContaining({ status: VideoStreamStatus.STREAMING }),
      );
    });
  });

  describe('handleGetActiveStreams (session-enumeration regression)', () => {
    it('returns an empty list for an unauthenticated client', async () => {
      const client = buildClient({});

      await gateway.handleGetActiveStreams(client);

      expect((client as any).emit).toHaveBeenCalledWith('active-streams-response', expect.objectContaining({ streams: [], count: 0 }));
      expect(mockVideoService.getAllActiveStreams).not.toHaveBeenCalled();
    });

    it('filters the active stream list down to only the requester\'s own sessions', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.getAllActiveStreams.mockReturnValue([
        { sessionId: 's1', userId: 'user-1' },
        { sessionId: 's2', userId: 'other-user' },
      ]);

      await gateway.handleGetActiveStreams(client);

      expect((client as any).emit).toHaveBeenCalledWith(
        'active-streams-response',
        expect.objectContaining({ streams: [{ sessionId: 's1', userId: 'user-1' }], count: 1 }),
      );
    });
  });

  describe('formatValidationErrors', () => {
    it('joins constraint messages from multiple errors', () => {
      const errors = [
        { constraints: { isString: 'sessionId must be a string' } },
        { constraints: { isNotEmpty: 'frameId should not be empty', isString: 'frameId must be a string' } },
      ] as unknown as ValidationError[];

      expect(formatValidationErrors(errors)).toBe(
        'sessionId must be a string; frameId should not be empty, frameId must be a string',
      );
    });

    it('falls back to a generic message when there are no constraints', () => {
      const errors = [{ constraints: undefined }] as unknown as ValidationError[];

      expect(formatValidationErrors(errors)).toBe('유효하지 않은 요청입니다.');
    });
  });

  describe('afterInit', () => {
    it('stores the server instance and starts connection monitoring', () => {
      const fakeServer = {} as never;

      gateway.afterInit(fakeServer);

      expect((gateway as any).server).toBe(fakeServer);
    });
  });

  describe('heartbeat lifecycle', () => {
    it('emits a heartbeat while the client stays connected', async () => {
      const client = buildClient({ auth: 'Bearer valid-token' });
      mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });

      await gateway.handleConnection(client);
      (client as any).emit.mockClear();
      jest.advanceTimersByTime(30000);

      expect((client as any).emit).toHaveBeenCalledWith('heartbeat', expect.objectContaining({ timestamp: expect.any(Number) }));
    });

    it('stops the heartbeat interval once the client disconnects mid-interval', async () => {
      const client = buildClient({ auth: 'Bearer valid-token' });
      mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });

      await gateway.handleConnection(client);
      (client as any).connected = false;
      (client as any).emit.mockClear();
      jest.advanceTimersByTime(30000);

      expect((client as any).emit).not.toHaveBeenCalledWith('heartbeat', expect.anything());
    });

    it('clears the registered heartbeat interval on disconnect', async () => {
      const client = buildClient({ auth: 'Bearer valid-token', user: { id: 'user-1', type: 'access' } });
      mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });
      await gateway.handleConnection(client);

      await gateway.handleDisconnect(client);
      (client as any).emit.mockClear();
      jest.advanceTimersByTime(30000);

      expect((client as any).emit).not.toHaveBeenCalledWith('heartbeat', expect.anything());
    });
  });

  describe('startConnectionMonitoring', () => {
    it('runs the periodic monitoring check without throwing', () => {
      gateway.afterInit({} as never);

      expect(() => jest.advanceTimersByTime(60000)).not.toThrow();
    });
  });

  describe('extractToken fallback (non-Bearer-prefixed token)', () => {
    it('accepts a raw token without the "Bearer " prefix', async () => {
      const client = buildClient({ auth: 'raw-token-without-prefix' });
      mockJwtService.verifyToken.mockResolvedValue({ id: 'user-1', email: 'a@a.com', type: 'access' });

      await gateway.handleConnection(client);

      expect(mockJwtService.verifyToken).toHaveBeenCalledWith('raw-token-without-prefix');
      expect((client as any).disconnect).not.toHaveBeenCalled();
    });
  });

  describe('error branches', () => {
    it('handleDisconnect logs and continues when stopVideoStream throws during cleanup', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 'session-1' });
      await gateway.handleStartVideoStream({ sessionId: 'session-1', userId: 'user-1' } as never, client);
      mockVideoService.stopVideoStream.mockRejectedValue(new Error('cleanup failed'));

      await expect(gateway.handleDisconnect(client)).resolves.toBeUndefined();
    });

    it('handleAudioFrame emits audio-frame-error when the service throws', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 's1' });
      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);
      mockVideoService.processAudioFrame.mockRejectedValue(new Error('stt failed'));

      await gateway.handleAudioFrame({ sessionId: 's1', frameId: 'f1' } as never, client);

      expect((client as any).emit).toHaveBeenCalledWith('audio-frame-error', expect.objectContaining({ error: 'stt failed' }));
    });

    it('handleVideoFrame emits video-frame-error when the service throws', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 's1' });
      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);
      mockVideoService.processVideoFrame.mockRejectedValue(new Error('frame processing failed'));

      await gateway.handleVideoFrame({ sessionId: 's1', frameId: 'f1', frameData: 'x', timestamp: 1 } as never, client);

      expect((client as any).emit).toHaveBeenCalledWith('video-frame-error', expect.objectContaining({ error: 'frame processing failed' }));
    });

    it('handleStopVideoStream emits video-stream-error when the service throws', async () => {
      const client = buildClient({ user: { id: 'user-1', type: 'access' } });
      mockVideoService.startVideoStream.mockResolvedValue({ sessionId: 's1' });
      await gateway.handleStartVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);
      mockVideoService.stopVideoStream.mockRejectedValue(new Error('stop failed'));

      await gateway.handleStopVideoStream({ sessionId: 's1', userId: 'user-1' } as never, client);

      expect((client as any).emit).toHaveBeenCalledWith('video-stream-error', expect.objectContaining({ error: 'stop failed' }));
    });
  });
});

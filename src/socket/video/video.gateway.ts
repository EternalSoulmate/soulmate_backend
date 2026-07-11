import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WsException,
} from '@nestjs/websockets';
import { Namespace, Socket } from 'socket.io';
import { DefaultEventsMap } from 'socket.io/dist/typed-events';
import { Logger, UsePipes, UseFilters, ValidationPipe, ValidationError } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { VideoService, VideoStreamQueuedException } from './video.service';
import {
  StartVideoStreamDto,
  VideoFrameDto,
  StopVideoStreamDto,
} from './dto/video.dto';
import { VideoStreamStatus, VideoMetadata } from './type/video.types';
import { AudioFrameDto } from './dto/video.dto';
import { IJwtService } from '../../auth/service/auth.service.interface';
import { Inject } from '@nestjs/common';
import { WsValidationExceptionFilter } from './ws-validation-exception.filter';
import { VerifyTokenPayload } from '../../auth/dto/verifyTocken.dto';

// socket.io의 Socket.data는 기본적으로 any라서, handleConnection에서 저장한
// JWT payload(client.data.user)를 어디서 읽든 타입 체크 없이 통과되고 있었다.
// SocketData 제네릭을 명시해 client.data.user의 실제 타입을 강제한다.
interface VideoSocketData {
  user?: VerifyTokenPayload;
}
type VideoSocket = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, VideoSocketData>;

export function formatValidationErrors(errors: ValidationError[]): string {
  return errors
    .map((err) => Object.values(err.constraints ?? {}).join(', '))
    .filter(Boolean)
    .join('; ') || '유효하지 않은 요청입니다.';
}

@WebSocketGateway({
  namespace: '/video',
  cors: {
    origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:3000', 'http://localhost:3001', 'https://soulmate.kro.kr'],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
})
@UsePipes(new ValidationPipe({
  exceptionFactory: (errors) => new WsException(formatValidationErrors(errors)),
}))
@UseFilters(new WsValidationExceptionFilter())
export class VideoGateway implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit {
  // @WebSocketGateway({ namespace: '/video' })이므로 런타임에는 전체 Server가 아니라
  // 이 네임스페이스의 Namespace 인스턴스가 주입된다. Server로 타입을 잡으면
  // server.sockets가 (진짜 커넥션 Map이 아니라) 기본 "/" 네임스페이스 접근자로
  // 잘못 추론돼 .get() 같은 Map 메서드가 타입 에러로 막힌다.
  @WebSocketServer()
  public server!: Namespace;

  private readonly logger = new Logger(VideoGateway.name);

  private clientSessions = new Map<string, string>();

  private connectionHeartbeats = new Map<string, NodeJS.Timeout>();

  private readonly HEARTBEAT_INTERVAL = 30000; // 30 seconds

  private readonly CONNECTION_TIMEOUT = 60000; // 60 seconds

  constructor(
    private readonly videoService: VideoService,
    @Inject('IJwtService') private readonly jwtService: IJwtService,
  ) {}

  afterInit(server: Namespace) {
    this.server = server;
    this.logger.log('Video Gateway initialized');
    this.startConnectionMonitoring();
  }

  async handleConnection(client: VideoSocket) {
    try {
      const token = this.extractToken(client);
      if (!token) {
        this.logger.warn(`Unauthorized connection attempt: ${client.id}`);
        client.emit('connection-error', { error: '인증 토큰이 필요합니다.' });
        client.disconnect();
        return;
      }

      const payload = await this.jwtService.verifyToken(token);
      if (payload.type !== 'access') {
        this.logger.warn(`Non-access token used for socket connection: ${client.id}`);
        client.emit('connection-error', { error: '인증 실패' });
        client.disconnect();
        return;
      }
      client.data.user = payload; // Store user info in socket data

      this.logger.log(`Client connected: ${client.id}, User: ${payload.id}`);
      client.emit('connection-established', { clientId: client.id, userId: payload.id });
      this.startHeartbeat(client);
    } catch (error) {
      this.logger.warn(`Authentication failed for client ${client.id}: ${error}`);
      client.emit('connection-error', { error: '인증 실패' });
      client.disconnect();
    }
  }

  async handleDisconnect(client: VideoSocket) {
    this.logger.log(`Client disconnected: ${client.id}`);
    const sessionId = this.clientSessions.get(client.id);
    if (sessionId) {
      this.logger.log(`Cleaning up session ${sessionId} for disconnected client ${client.id}`);
      try {
        await this.videoService.stopVideoStream({
          sessionId,
          userId: client.data.user?.id ?? 'unknown',
        });
      } catch (error) {
        this.logger.error(`연결 종료 시 세션 정리 실패 (${sessionId}): ${error}`);
      }
      this.clientSessions.delete(client.id);
    }
    this.stopHeartbeat(client);
  }

  private startHeartbeat(client: VideoSocket): void {
    const heartbeat = setInterval(() => {
      if (!client.connected) {
        this.stopHeartbeat(client);
        return;
      }
      client.emit('heartbeat', { timestamp: Date.now() });
    }, this.HEARTBEAT_INTERVAL);

    this.connectionHeartbeats.set(client.id, heartbeat);
  }

  private stopHeartbeat(client: VideoSocket): void {
    const heartbeat = this.connectionHeartbeats.get(client.id);
    if (heartbeat) {
      clearInterval(heartbeat);
      this.connectionHeartbeats.delete(client.id);
    }
  }

  private startConnectionMonitoring(): void {
    setInterval(() => {
      this.logger.debug('Running connection monitoring check');
    }, this.CONNECTION_TIMEOUT);
  }

  private extractToken(client: VideoSocket): string | null {
    const authHeader = client.handshake.auth.token || client.handshake.headers.authorization;
    if (!authHeader) {
      return null;
    }

    if (authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7);
    }
    return authHeader;
  }

  @SubscribeMessage('start-video-stream')
  async handleStartVideoStream(
  @MessageBody() startStreamDto: StartVideoStreamDto,
    @ConnectedSocket() client: VideoSocket,
  ) {
    try {
      if (startStreamDto.userId !== client.data.user?.id) {
        this.logger.warn(`userId 스푸핑 시도: 소켓 인증 사용자 ${client.data.user?.id}, 요청 userId ${startStreamDto.userId}`);
        client.emit('video-stream-error', {
          sessionId: startStreamDto.sessionId,
          error: '인증된 사용자와 요청 userId가 일치하지 않습니다.',
        });
        return;
      }

      const metadata = await this.videoService.startVideoStream(startStreamDto, client.id);
      this.clientSessions.set(client.id, startStreamDto.sessionId);

      client.join(startStreamDto.sessionId);

      client.emit('video-stream-started', {
        sessionId: startStreamDto.sessionId,
        metadata,
        status: VideoStreamStatus.CONNECTED,
      });

      client.to(startStreamDto.sessionId).emit('new-video-stream', {
        sessionId: startStreamDto.sessionId,
        userId: startStreamDto.userId,
      });

    } catch (error) {
      // 대기열에 등록된 상황은 실패가 아니라 "대기 중"이므로 별도 이벤트로 구분해서
      // 보낸다 — video-stream-error로 뭉뚱그리면 클라이언트가 "가입 실패했다"로
      // 오해하고 재시도 UX를 잘못 그릴 수 있다. 실제로 대기열 처리 결과(시작/실패)는
      // handleQueuedSessionStarted/handleQueuedSessionFailed가 나중에 다시 알려준다.
      if (error instanceof VideoStreamQueuedException) {
        client.emit('video-stream-queued', {
          sessionId: startStreamDto.sessionId,
          queuePosition: error.queuePosition,
        });
        this.logger.log(`영상 스트림 대기열 등록: ${startStreamDto.sessionId} (순위: ${error.queuePosition})`);
        return;
      }

      client.emit('video-stream-error', {
        sessionId: startStreamDto.sessionId,
        error: error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.',
      });
      this.logger.error(`영상 스트림 시작 실패: ${error}`);
    }
  }

  // 대기열에서 자리가 나서 세션이 실제로 시작됐을 때, 원래 요청했던 소켓에게
  // video-stream-started를 다시 보내고 clientSessions를 등록한다 — 이게 없으면
  // 클라이언트는 자기 세션이 시작된 줄도 모르고, 이후 video-frame/stop-video-stream을
  // 보내도 소유권 체크(clientSessions)에 걸려 전부 거부당한다.
  @OnEvent('video.session.startedFromQueue')
  handleQueuedSessionStarted(payload: { clientId: string; sessionId: string; metadata: VideoMetadata }) {
    const client = this.server.sockets.get(payload.clientId);
    if (!client) {
      // 대기 중에 클라이언트가 이미 연결을 끊었다 — 서버에는 세션이 남아있으니 정리한다.
      this.logger.warn(`대기열 세션(${payload.sessionId}) 시작 시점에 클라이언트(${payload.clientId})가 이미 연결 종료됨, 세션 정리`);
      this.videoService
        .stopVideoStream({ sessionId: payload.sessionId, userId: payload.metadata.userId })
        .catch((error) => this.logger.error(`유령 세션 정리 실패 (${payload.sessionId}): ${error}`));
      return;
    }

    this.clientSessions.set(payload.clientId, payload.sessionId);
    client.join(payload.sessionId);
    client.emit('video-stream-started', {
      sessionId: payload.sessionId,
      metadata: payload.metadata,
      status: VideoStreamStatus.CONNECTED,
    });
  }

  @OnEvent('video.session.failedFromQueue')
  handleQueuedSessionFailed(payload: { clientId: string; sessionId: string; error: string }) {
    const client = this.server.sockets.get(payload.clientId);
    client?.emit('video-stream-error', {
      sessionId: payload.sessionId,
      error: payload.error,
    });
  }

  @SubscribeMessage('audio-frame')
  async handleAudioFrame(
  @MessageBody() audioFrameDto: AudioFrameDto,
    @ConnectedSocket() client: VideoSocket,
  ) {
    // start-video-stream 때 등록해둔 세션이 아니면 거부 — 다른 사용자의 sessionId를
    // 알아내 프레임을 주입하는 걸 막는다(start/stop/status 핸들러와 동일한 원칙).
    if (this.clientSessions.get(client.id) !== audioFrameDto.sessionId) {
      this.logger.warn(`세션 소유권 없는 audio-frame 시도: client=${client.id}, sessionId=${audioFrameDto.sessionId}`);
      client.emit('audio-frame-error', {
        sessionId: audioFrameDto.sessionId,
        frameId: audioFrameDto.frameId,
        error: '해당 세션에 대한 권한이 없습니다.',
      });
      return;
    }

    try {
      const transcript = await this.videoService.processAudioFrame(audioFrameDto);
      if (transcript) {
        client.emit('stt-transcript', {
          sessionId: audioFrameDto.sessionId,
          frameId: audioFrameDto.frameId,
          text: transcript,
          timestamp: Date.now(),
        });
      }
    } catch (error: unknown) {
      // DTO 검증 실패는 클래스 레벨 ValidationPipe가 핸들러 진입 전에
      // WsException으로 던지므로 여기 도달하지 않는다(WsValidationExceptionFilter가
      // 별도 처리) — 이 catch는 processAudioFrame 내부의 런타임 에러만 다룬다.
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`❌ 음성 프레임 처리 실패: ${errorMessage}`);
      if (error instanceof Error && error.stack) {
        this.logger.error(`에러 스택: ${error.stack}`);
      }

      client.emit('audio-frame-error', {
        sessionId: audioFrameDto.sessionId,
        frameId: audioFrameDto.frameId,
        error: error instanceof Error ? error.message : '음성 처리 오류',
      });
    }
  }

  @SubscribeMessage('video-frame')
  async handleVideoFrame(
  @MessageBody() frameDto: VideoFrameDto,
    @ConnectedSocket() client: VideoSocket,
  ) {
    // start-video-stream 때 등록해둔 세션이 아니면 거부 — 다른 사용자의 sessionId를
    // 알아내 프레임을 주입하는 걸 막는다(start/stop/status 핸들러와 동일한 원칙).
    if (this.clientSessions.get(client.id) !== frameDto.sessionId) {
      this.logger.warn(`세션 소유권 없는 video-frame 시도: client=${client.id}, sessionId=${frameDto.sessionId}`);
      client.emit('video-frame-error', {
        sessionId: frameDto.sessionId,
        frameId: frameDto.frameId,
        error: '해당 세션에 대한 권한이 없습니다.',
      });
      return;
    }

    try {
      await this.videoService.processVideoFrame(frameDto);

      client.to(frameDto.sessionId).emit('video-frame-display', {
        sessionId: frameDto.sessionId,
        frameId: frameDto.frameId,
        frameData: frameDto.frameData,
        timestamp: frameDto.timestamp,
      });

    } catch (error) {
      client.emit('video-frame-error', {
        sessionId: frameDto.sessionId,
        frameId: frameDto.frameId,
        error: error instanceof Error ? error.message : '프레임 처리 오류',
      });
      this.logger.error(`프레임 처리 실패: ${error}`);
    }
  }

  @SubscribeMessage('stop-video-stream')
  async handleStopVideoStream(
  @MessageBody() stopStreamDto: StopVideoStreamDto,
    @ConnectedSocket() client: VideoSocket,
  ) {
    try {
      if (stopStreamDto.userId !== client.data.user?.id) {
        this.logger.warn(`userId 스푸핑 시도: 소켓 인증 사용자 ${client.data.user?.id}, 요청 userId ${stopStreamDto.userId}`);
        client.emit('video-stream-error', {
          sessionId: stopStreamDto.sessionId,
          error: '인증된 사용자와 요청 userId가 일치하지 않습니다.',
        });
        return;
      }

      // userId 스푸핑 체크만으로는 부족하다 — "본인이 시작한 세션인지"는 확인하지
      // 않아서, 로그인한 아무 사용자나 자기 userId로 남의 활성 sessionId를 넣어
      // stop-video-stream을 보내면 그 세션을 강제 종료시킬 수 있었다(세션 하이재킹/DoS).
      // audio-frame/video-frame과 동일하게 clientSessions로 실제 소유권을 확인한다.
      if (this.clientSessions.get(client.id) !== stopStreamDto.sessionId) {
        this.logger.warn(`세션 소유권 없는 stop-video-stream 시도: client=${client.id}, sessionId=${stopStreamDto.sessionId}`);
        client.emit('video-stream-error', {
          sessionId: stopStreamDto.sessionId,
          error: '해당 세션에 대한 권한이 없습니다.',
        });
        return;
      }

      await this.videoService.stopVideoStream(stopStreamDto);
      this.clientSessions.delete(client.id);

      client.leave(stopStreamDto.sessionId);

      client.emit('video-stream-stopped', {
        sessionId: stopStreamDto.sessionId,
        status: VideoStreamStatus.STOPPED,
      });

      client.to(stopStreamDto.sessionId).emit('video-stream-ended', {
        sessionId: stopStreamDto.sessionId,
      });

    } catch (error) {
      client.emit('video-stream-error', {
        sessionId: stopStreamDto.sessionId,
        error: error instanceof Error ? error.message : '스트림 중지 오류',
      });
      this.logger.error(`영상 스트림 중지 실패: ${error}`);
    }
  }

  @SubscribeMessage('get-stream-status')
  async handleGetStreamStatus(
  @MessageBody() data: { sessionId: string },
    @ConnectedSocket() client: VideoSocket,
  ) {
    const metadata = this.videoService.getActiveStream(data.sessionId);

    // 세션 소유자가 아니면 다른 사용자의 세션 메타데이터(userId, 화질 설정 등)를
    // 조회할 수 없도록 차단한다 — 인증됐다고 해서 모든 세션을 볼 수 있는 건 아니다.
    if (!metadata || metadata.userId !== client.data.user?.id) {
      client.emit('stream-status-response', {
        sessionId: data.sessionId,
        status: VideoStreamStatus.ERROR,
        metadata: null,
        timestamp: Date.now(),
      });
      return;
    }

    const status = this.videoService.getStreamStatus(data.sessionId);

    client.emit('stream-status-response', {
      sessionId: data.sessionId,
      status,
      metadata,
      timestamp: Date.now(),
    });
  }

  @SubscribeMessage('get-active-streams')
  async handleGetActiveStreams(@ConnectedSocket() client: VideoSocket) {
    // Verify user is authenticated
    if (!client.data.user) {
      client.emit('active-streams-response', {
        streams: [],
        count: 0,
        timestamp: Date.now(),
      });
      return;
    }
    // 다른 사용자의 세션까지 전부 노출하면 "현재 통화 중인 사람 목록"을
    // 열람할 수 있게 되는 개인정보 노출/세션 열거 문제가 되므로, 본인 소유
    // 세션만 필터링해서 반환한다.
    const activeStreams = this.videoService
      .getAllActiveStreams()
      .filter((stream) => stream.userId === client.data.user?.id);
    client.emit('active-streams-response', {
      streams: activeStreams,
      count: activeStreams.length,
      timestamp: Date.now(),
    });
  }
}
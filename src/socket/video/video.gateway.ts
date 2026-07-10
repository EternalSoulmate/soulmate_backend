import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger, UsePipes, ValidationPipe, UnauthorizedException } from '@nestjs/common';
import { VideoService } from './video.service';
import { 
  StartVideoStreamDto, 
  VideoFrameDto, 
  StopVideoStreamDto,
  VideoStreamStatusDto, 
} from './dto/video.dto';
import { VideoStreamStatus } from './type/video.types';
import { AudioFrameDto } from './dto/video.dto';
import { IJwtService } from '../../auth/service/auth.service.interface';
import { Inject } from '@nestjs/common';

@WebSocketGateway({
  namespace: '/video',
  cors: {
    origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:3000', 'http://localhost:3001', 'https://soulmate.kro.kr'],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
})
@UsePipes(new ValidationPipe())
export class VideoGateway implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit {
  @WebSocketServer()
  public server!: Server; 

  private readonly logger = new Logger(VideoGateway.name);

  private clientSessions = new Map<string, string>();

  private connectionHeartbeats = new Map<string, NodeJS.Timeout>();

  private readonly HEARTBEAT_INTERVAL = 30000; // 30 seconds

  private readonly CONNECTION_TIMEOUT = 60000; // 60 seconds

  constructor(
    private readonly videoService: VideoService,
    @Inject('IJwtService') private readonly jwtService: IJwtService,
  ) {}

  afterInit(server: Server) {
    this.server = server;
    this.logger.log('Video Gateway initialized');
    this.startConnectionMonitoring();
  }

  async handleConnection(client: Socket) {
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

  async handleDisconnect(client: Socket) {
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

  private startHeartbeat(client: Socket): void {
    const heartbeat = setInterval(() => {
      if (!client.connected) {
        this.stopHeartbeat(client);
        return;
      }
      client.emit('heartbeat', { timestamp: Date.now() });
    }, this.HEARTBEAT_INTERVAL);

    this.connectionHeartbeats.set(client.id, heartbeat);
  }

  private stopHeartbeat(client: Socket): void {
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

  private extractToken(client: Socket): string | null {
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
    @ConnectedSocket() client: Socket,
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

      const metadata = await this.videoService.startVideoStream(startStreamDto);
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
      client.emit('video-stream-error', {
        sessionId: startStreamDto.sessionId,
        error: error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.',
      });
      this.logger.error(`영상 스트림 시작 실패: ${error}`);
    }
  }

  @SubscribeMessage('audio-frame')
  async handleAudioFrame(
  @MessageBody() audioFrameDto: AudioFrameDto,
    @ConnectedSocket() client: Socket,
  ) {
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
      if (error instanceof Error && error.name === 'BadRequestException') {
        const response = (error as { response?: { message?: string[] } }).response;
        if (response?.message) {
          this.logger.error(`❌ 음성 프레임 유효성 검사 실패: ${response.message.join(', ')}`);
        }
      } else {
        const errorMessage = error instanceof Error ? error.message : String(error);
        this.logger.error(`❌ 음성 프레임 처리 실패: ${errorMessage}`);
      }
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
    @ConnectedSocket() client: Socket,
  ) {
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
    @ConnectedSocket() client: Socket,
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
    @ConnectedSocket() client: Socket,
  ) {
    const status = this.videoService.getStreamStatus(data.sessionId);
    const metadata = this.videoService.getActiveStream(data.sessionId);

    client.emit('stream-status-response', {
      sessionId: data.sessionId,
      status,
      metadata,
      timestamp: Date.now(),
    });
  }

  @SubscribeMessage('get-active-streams')
  async handleGetActiveStreams(@ConnectedSocket() client: Socket) {
    // Verify user is authenticated
    if (!client.data.user) {
      client.emit('active-streams-response', {
        streams: [],
        count: 0,
        timestamp: Date.now(),
      });
      return;
    }
    const activeStreams = this.videoService.getAllActiveStreams();
    client.emit('active-streams-response', {
      streams: activeStreams,
      count: activeStreams.length,
      timestamp: Date.now(),
    });
  }
}
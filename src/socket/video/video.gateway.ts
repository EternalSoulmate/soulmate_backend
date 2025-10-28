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
import { Logger, UsePipes, ValidationPipe } from '@nestjs/common';
import { VideoService } from './video.service';
import { 
  StartVideoStreamDto, 
  VideoFrameDto, 
  StopVideoStreamDto,
  VideoStreamStatusDto 
} from './dto/video.dto';
import { VideoStreamStatus } from './type/video.types';
import { AudioFrameDto } from './dto/video.dto';

@WebSocketGateway({
  namespace: '/video',
  cors: {
    origin: '*',
  },
})
@UsePipes(new ValidationPipe())
export class VideoGateway implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit {
  @WebSocketServer()
  public server: Server; 

  private readonly logger = new Logger(VideoGateway.name);
  private clientSessions = new Map<string, string>(); 

  constructor(private readonly videoService: VideoService) {}

  afterInit(server: Server) {
    this.server = server; 
  }

  handleConnection(client: Socket) {
    client.emit('connection-established', { clientId: client.id });
  }

  handleDisconnect(client: Socket) {
    const sessionId = this.clientSessions.get(client.id);
    if (sessionId) {
      this.videoService.stopVideoStream({
        sessionId,
        userId: 'unknown',
        reason: '클라이언트 연결 해제'
      });
      this.clientSessions.delete(client.id);
    }
  }

  @SubscribeMessage('start-video-stream')
  async handleStartVideoStream(
    @MessageBody() startStreamDto: StartVideoStreamDto,
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const metadata = await this.videoService.startVideoStream(startStreamDto);
      this.clientSessions.set(client.id, startStreamDto.sessionId);

      client.join(startStreamDto.sessionId);

      client.emit('video-stream-started', {
        sessionId: startStreamDto.sessionId,
        metadata,
        status: VideoStreamStatus.CONNECTED
      });

      client.broadcast.emit('new-video-stream', {
        sessionId: startStreamDto.sessionId,
        userId: startStreamDto.userId
      });

    } catch (error) {
      client.emit('video-stream-error', {
        sessionId: startStreamDto.sessionId,
        error: error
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
    } catch (error: any) {
      if (error.name === 'BadRequestException' && error.response?.message) {
          this.logger.error(`❌ 음성 프레임 유효성 검사 실패: ${error.response.message.join(', ')}`);
      } else {
          this.logger.error(`❌ 음성 프레임 처리 실패: ${error}`);
      }
      this.logger.error(`에러 스택: ${error}`);
    }
  }

  @SubscribeMessage('video-frame')
  async handleVideoFrame(
    @MessageBody() frameDto: VideoFrameDto,
    @ConnectedSocket() client: Socket,
  ) {
    try {
      await this.videoService.processVideoFrame(frameDto);

      client.broadcast.emit('video-frame-display', {
        sessionId: frameDto.sessionId,
        frameId: frameDto.frameId,
        frameData: frameDto.frameData,
        timestamp: frameDto.timestamp
      });

    } catch (error) {
      client.emit('video-frame-error', {
        sessionId: frameDto.sessionId,
        frameId: frameDto.frameId,
        error: error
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
      await this.videoService.stopVideoStream(stopStreamDto);
      this.clientSessions.delete(client.id);

      client.leave(stopStreamDto.sessionId);

      client.emit('video-stream-stopped', {
        sessionId: stopStreamDto.sessionId,
        status: VideoStreamStatus.STOPPED
      });

      client.broadcast.emit('video-stream-ended', {
        sessionId: stopStreamDto.sessionId
      });

    } catch (error) {
      client.emit('video-stream-error', {
        sessionId: stopStreamDto.sessionId,
        error: error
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
      timestamp: Date.now()
    });
  }

  @SubscribeMessage('get-active-streams')
  async handleGetActiveStreams(@ConnectedSocket() client: Socket) {
    const activeStreams = this.videoService.getAllActiveStreams();
    client.emit('active-streams-response', {
      streams: activeStreams,
      count: activeStreams.length,
      timestamp: Date.now()
    });
  }
}
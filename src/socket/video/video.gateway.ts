import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger, UseFilters, UsePipes, ValidationPipe } from '@nestjs/common';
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
export class VideoGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(VideoGateway.name);
  private clientSessions = new Map<string, string>(); // socketId -> sessionId

  constructor(private readonly videoService: VideoService) {}

  handleConnection(client: Socket) {
    this.logger.log(`클라이언트 연결: ${client.id}`);
    client.emit('connection-established', { clientId: client.id });
  }

  handleDisconnect(client: Socket) {
    const sessionId = this.clientSessions.get(client.id);
    if (sessionId) {
      // 연결 해제 시 자동으로 스트림 중지
      this.videoService.stopVideoStream({
        sessionId,
        userId: 'unknown',
        reason: '클라이언트 연결 해제'
      });
      this.clientSessions.delete(client.id);
    }
    this.logger.log(`클라이언트 연결 해제: ${client.id}`);
  }

  @SubscribeMessage('start-video-stream')
  async handleStartVideoStream(
    @MessageBody() startStreamDto: StartVideoStreamDto,
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const metadata = await this.videoService.startVideoStream(startStreamDto);
      this.clientSessions.set(client.id, startStreamDto.sessionId);

      // 클라이언트에게 스트림 시작 확인 전송
      client.emit('video-stream-started', {
        sessionId: startStreamDto.sessionId,
        metadata,
        status: VideoStreamStatus.CONNECTED
      });

      // 다른 클라이언트들에게 새 스트림 알림
      client.broadcast.emit('new-video-stream', {
        sessionId: startStreamDto.sessionId,
        userId: startStreamDto.userId
      });

      this.logger.log(`영상 스트림 시작됨: ${startStreamDto.sessionId}`);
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
      this.logger.log(`🎤 음성 프레임 수신됨: ${audioFrameDto.frameId} (세션: ${audioFrameDto.sessionId})`);
      this.logger.log(`🎤 음성 데이터 크기: ${audioFrameDto.audioData?.length || 0} characters`);
      
      await this.videoService.processAudioFrame(audioFrameDto); 

      this.logger.log(`✅ 음성 프레임 처리 완료: ${audioFrameDto.frameId}`);

    } catch (error) {
      this.logger.error(`❌ 음성 프레임 처리 실패: ${error}`);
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

      // 다른 클라이언트들에게 프레임 브로드캐스트 (화면 공유용)
      client.broadcast.emit('video-frame-display', {
        sessionId: frameDto.sessionId,
        frameId: frameDto.frameId,
        frameData: frameDto.frameData,
        timestamp: frameDto.timestamp
      });

      // AI 처리가 필요한 경우 (무료 쿼터 고려해서 30프레임마다로 변경)
      if (frameDto.sequenceNumber % 30 === 0) { // 30프레임마다 AI 분석 (약 3초마다)
        const aiResponse = await this.videoService.sendFrameToAI(
          frameDto.sessionId, 
          frameDto.frameId
        );
        
        // 감정 분석 결과 전송
        client.emit('ai-analysis-result', aiResponse);
        
        // 실시간 일기 생성 및 전송
        const realtimeDiary = await this.videoService.generateRealtimeDiaryFromEmotion(
          frameDto.sessionId,
          aiResponse.emotions
        );
        
        client.emit('realtime-diary', realtimeDiary);
      }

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

      client.emit('video-stream-stopped', {
        sessionId: stopStreamDto.sessionId,
        status: VideoStreamStatus.STOPPED
      });

      // 다른 클라이언트들에게 스트림 종료 알림
      client.broadcast.emit('video-stream-ended', {
        sessionId: stopStreamDto.sessionId
      });

      this.logger.log(`영상 스트림 중지됨: ${stopStreamDto.sessionId}`);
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
import { WsException } from '@nestjs/websockets';

export class VideoStreamException extends WsException {
  constructor(message: string, error?: any) {
    super({
      message,
      error: error?.message || error,
      timestamp: new Date().toISOString(),
    });
  }
}

export class VideoFrameProcessingException extends VideoStreamException {
  constructor(frameId: string, sessionId: string, error?: any) {
    super(`프레임 처리 실패 (Frame: ${frameId}, Session: ${sessionId})`, error);
  }
}

export class VideoStreamNotFound extends VideoStreamException {
  constructor(sessionId: string) {
    super(`영상 스트림을 찾을 수 없습니다: ${sessionId}`);
  }
}

export class AIProcessingException extends VideoStreamException {
  constructor(frameId: string, error?: any) {
    super(`AI 처리 실패 (Frame: ${frameId})`, error);
  }
}
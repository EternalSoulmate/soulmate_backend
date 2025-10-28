import { Injectable, Logger } from '@nestjs/common';
import { VideoService } from './video.service';
import { AIVideoResponse, VideoFrameData } from './type/video.types';

@Injectable()
export class VideoHandler {
  private readonly logger = new Logger(VideoHandler.name);

  constructor(private readonly videoService: VideoService) {}

  optimizeFrameQuality(frameData: VideoFrameData): VideoFrameData {
    return frameData;
  }

  async monitorStreamHealth(sessionId: string): Promise<boolean> {
    const stream = this.videoService.getActiveStream(sessionId);
    if (!stream) {
      return false;
    }

    // 스트림 상태 체크 로직
    const currentTime = Date.now();
    const streamAge = currentTime - stream.timestamp;
    
    // 30분 이상 된 스트림은 비정상으로 판단
    if (streamAge > 30 * 60 * 1000) {
      this.logger.warn(`장시간 실행 중인 스트림 감지: ${sessionId}`);
      return false;
    }

    return true;
  }
}
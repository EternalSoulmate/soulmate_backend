import { Injectable, Logger } from '@nestjs/common';
import { VideoService } from './video.service';
import { AIVideoResponse, VideoFrameData } from './type/video.types';

@Injectable()
export class VideoHandler {
  private readonly logger = new Logger(VideoHandler.name);

  constructor(private readonly videoService: VideoService) {}

  // AI 서버로 프레임 전송 및 응답 처리
  // async handleAIProcessing(sessionId: string, frameId: string): Promise<AIVideoResponse> {
  //   try {
  //     const aiResponse = await this.videoService.sendFrameToAI(sessionId, frameId);
      
  //     // AI 응답을 기반으로 추가 처리 로직
  //     // emotions[0]이 가장 높은 score (Lambda에서 정렬되어 옴)
  //     const topEmotion = aiResponse.emotions[0];
  //     if (topEmotion && topEmotion.score > 0.8) {
  //       this.logger.log(`높은 신뢰도 AI 분석 결과 (${topEmotion.type}: ${(topEmotion.score * 100).toFixed(1)}%)`);
  //     }

  //     return aiResponse;
  //   } catch (error) {
  //     this.logger.error(`AI 처리 중 오류 발생: ${error}`);
  //     throw error;
  //   }
  // }

  // 프레임 품질 최적화
  optimizeFrameQuality(frameData: VideoFrameData): VideoFrameData {
    // 여기서 프레임 압축, 리사이징 등의 최적화 로직 구현
    return frameData;
  }

  // 영상 스트림 상태 모니터링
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
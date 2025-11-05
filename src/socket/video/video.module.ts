import { Module, forwardRef } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { VideoGateway } from './video.gateway';
import { VideoService } from './video.service';
import { VideoHandler } from './video.handler';
import { VideoS3Service } from 'src/common/databases/s3/video-s3.service';
import { VideoProcessingProcessor } from './video-processing.processor';
import { LlmModule } from '../llm/llm.module';
import { DiariesModule } from '../../diaries/diaries.module';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'video-processing',
    }),
    forwardRef(() => LlmModule), // LLM 서비스 사용을 위해 추가
    DiariesModule, // 일기 저장을 위해 추가
    ConfigModule,
  ],
  providers: [VideoGateway, VideoService, VideoHandler, VideoS3Service, VideoProcessingProcessor],
  exports: [VideoService, VideoHandler, VideoGateway], // VideoGateway를 export합니다.
})
export class VideoSocketModule {}
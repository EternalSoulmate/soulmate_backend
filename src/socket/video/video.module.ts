import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { VideoGateway } from './video.gateway';
import { VideoService } from './video.service';
import { VideoHandler } from './video.handler';
import { VideoS3Service } from 'src/common/databases/s3/video-s3.service';
import { VideoProcessingProcessor } from './video-processing.processor';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'video-processing',
    }),
  ],
  providers: [VideoGateway, VideoService, VideoHandler, VideoS3Service, VideoProcessingProcessor],
  exports: [VideoService, VideoHandler],
})
export class VideoSocketModule {}
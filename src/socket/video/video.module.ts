import { Module } from '@nestjs/common';
import { VideoGateway } from './video.gateway';
import { VideoService } from './video.service';
import { VideoHandler } from './video.handler';
import { VideoS3Service } from 'src/common/databases/s3/video-s3.service';

@Module({
  providers: [VideoGateway, VideoService, VideoHandler, VideoS3Service],
  exports: [VideoService, VideoHandler],
})
export class VideoSocketModule {}
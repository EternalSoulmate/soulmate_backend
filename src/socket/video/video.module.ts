import { Module, forwardRef } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { VideoGateway } from './video.gateway';
import { VideoService } from './video.service';
import { VideoS3Service } from 'src/common/databases/s3/video-s3.service';
import { VideoProcessingProcessor } from './video-processing.processor';
import { LlmModule } from '../llm/llm.module';
import { DiariesModule } from '../../diaries/diaries.module';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../../common/databases/database.module';
import { SecurityModule } from '../../common/security/security.module';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'video-processing',
    }),
    forwardRef(() => LlmModule),
    DiariesModule,
    ConfigModule,
    DatabaseModule,
    SecurityModule,
  ],
  providers: [VideoGateway, VideoService, VideoS3Service, VideoProcessingProcessor],
  exports: [VideoService, VideoGateway],
})
export class VideoSocketModule {}
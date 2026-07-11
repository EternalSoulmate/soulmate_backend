import { Module, forwardRef } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { VideoGateway } from './video.gateway';
import { VideoService } from './video.service';
import { VideoS3Service } from 'src/common/databases/s3/video-s3.service';
import { VideoProcessingProcessor } from './video-processing.processor';
import { SegmentIntervalPolicy } from './segment-interval.policy';
import { LlmModule } from '../llm/llm.module';
import { DiariesModule } from '../../diaries/diaries.module';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../../common/databases/database.module';
import { SecurityModule } from '../../common/security/security.module';
import { AuthModule } from '../../auth/auth.module';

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
    // VideoGateway가 소켓 인증에 쓰는 'IJwtService' 토큰은 AuthModule에서만 제공된다.
    // 이 import가 빠져 있으면 DI 컨테이너가 부팅 시점에 바로 실패한다.
    AuthModule,
  ],
  providers: [VideoGateway, VideoService, VideoS3Service, VideoProcessingProcessor, SegmentIntervalPolicy],
  exports: [VideoService, VideoGateway],
})
export class VideoSocketModule {}
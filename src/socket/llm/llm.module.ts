import { Module, forwardRef } from '@nestjs/common';
import { LLMService } from './llm.service';
import { ConfigModule } from '@nestjs/config';
import { VideoSocketModule } from '../video/video.module'; // VideoSocketModule 임포트

@Module({
  imports: [ConfigModule, forwardRef(() => VideoSocketModule)], // VideoSocketModule 추가
  providers: [LLMService],
  exports: [LLMService],
})
export class LLMModule {}
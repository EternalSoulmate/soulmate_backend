import { Module, forwardRef } from '@nestjs/common';
import { LLMService } from './llm.service';
import { ConfigModule } from '@nestjs/config';
import { DiaryPrompts } from './prompts/diary-prompts';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { VideoGateway } from '../video/video.gateway';
import { VideoSocketModule } from '../video/video.module';

@Module({
  imports: [
    ConfigModule,
    forwardRef(() => VideoSocketModule),
  ],
  providers: [LLMService, DiaryPrompts, EventEmitter2],
  exports: [LLMService],
})
export class LlmModule {}
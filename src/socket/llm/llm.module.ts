import { Module, forwardRef } from '@nestjs/common';
import { LLMService } from './llm.service';
import { ConfigModule } from '@nestjs/config';
import { DiaryPrompts } from './prompts/diary-prompts';
import { VideoSocketModule } from '../video/video.module';

@Module({
  imports: [
    ConfigModule,
    forwardRef(() => VideoSocketModule),
  ],
  // EventEmitter2를 여기 providers에 다시 등록하면 AppModule의
  // EventEmitterModule.forRoot()가 이미 전역으로 제공하는 싱글톤과는 별개인
  // 두 번째 인스턴스가 LlmModule 스코프에만 생긴다 — 지금은 아무도 주입받지
  // 않아 드러나지 않지만, 나중에 이 모듈 안에서 EventEmitter2를 주입받는 코드가
  // 추가되면 전역 이벤트 버스가 아닌 고립된 인스턴스를 받게 되는 함정이었다.
  providers: [LLMService, DiaryPrompts],
  exports: [LLMService],
})
export class LlmModule {}
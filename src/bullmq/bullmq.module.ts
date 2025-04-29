import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { VideoProcessingModule } from "./video-processing/video.module";

@Module({
  imports: [
    BullModule.forRoot({
      // redis로 messageQueue를 사용하기 위해서는 전역 설정
      connection: {
        host: process.env.REDIS_HOST,
        port: parseInt(process.env.REDIS_PORT, 10),
      },
    }),
    VideoProcessingModule,
  ],
  exports: [BullModule],
})
export class BullMQModule {}

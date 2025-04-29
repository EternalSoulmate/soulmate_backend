import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { VideoProcessor } from "./video.processor";
import { VideoListener } from "./video.listner";
import { VideoService } from "./video.service";

@Module({
  imports: [BullModule.registerQueue({ name: "video-processing" })], // 비디오 처리 큐 등록
  providers: [VideoProcessor, VideoListener, VideoService],
  exports: [VideoService],
})
export class VideoProcessingModule {}

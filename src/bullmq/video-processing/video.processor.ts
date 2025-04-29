// consumer

import { Processor, WorkerHost } from "@nestjs/bullmq";
import { VideoFrameJob, VideoFrameJobResult } from "./video.types";

@Processor("video-processing") // 큐 이름 (queue name)
export class VideoProcessor extends WorkerHost {
  async process(job: VideoFrameJob): Promise<VideoFrameJobResult> {
    // 실제 비디오 처리 비즈니스 로직은 여기에 작성
    // 예: Lambda 호출, ffmpeg 처리 등

    return {
      videoId: job.data.videoId,
      frameId: job.data.frameId,
      frameData: job.data.frameData,
    };
  }
}

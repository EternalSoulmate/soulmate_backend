// producer

import { InjectQueue } from "@nestjs/bullmq";
import { Injectable } from "@nestjs/common";
import { Job, Queue } from "bullmq";
import { VideoFrameJobData } from "./video.types";

@Injectable()
export class VideoService {
  constructor(
    @InjectQueue("video-processing") private readonly videoQueue: Queue
  ) {}

  // producer
  async queueFrameProcessing(payload: VideoFrameJobData): Promise<Job> {
    // event로 반환도 가능하다
    // 반환 값은 오직 job 객체
    // frame-processing의 큐에 payload를 추가
    // payload를 어떤 형식으로 전달할지 정의해야함
    const job = await this.videoQueue.add("frame-processing", payload, {
      priority: 1,
      attempts: 3,
      backoff: { type: "fixed", delay: 5000 },
    });
    return job;
  }
}

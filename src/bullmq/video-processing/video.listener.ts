// src/bullmq/queues/video-processing/video.listener.ts

import { OnApplicationBootstrap } from "@nestjs/common";
import { QueueEvents } from "bullmq";

export class VideoListener implements OnApplicationBootstrap {
  async onApplicationBootstrap() {
    const queueEvents = new QueueEvents("video-processing", {
      connection: {
        host: process.env.REDIS_HOST,
        port: parseInt(process.env.REDIS_PORT, 10),
      },
    });

    queueEvents.on("completed", ({ jobId }) => {
      console.log(`✅ [video-processing] Job completed: ${jobId}`);
      // 예: DB 상태 업데이트, WebSocket 응답
    });

    queueEvents.on("failed", ({ jobId, failedReason }) => {
      console.error(
        `❌ [video-processing] Job failed: ${jobId}, reason: ${failedReason}`
      );
      // 예: 에러 로그 저장, 슬랙 알림 등
    });
  }
}

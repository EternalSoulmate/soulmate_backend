import { Job } from "bullmq";

export interface VideoFrameJobData {
  videoId: string;
  frameId: number;
  frameData: Buffer;
}

export interface VideoFrameJobResult {
  videoId: string;
  frameId: number;
  frameData: Buffer;
}

export type VideoFrameJob = Job<
  VideoFrameJobData,
  VideoFrameJobResult,
  "frame-processing"
>;

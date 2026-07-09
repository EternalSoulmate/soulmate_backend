export enum VideoStreamStatus {
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  STREAMING = 'streaming',
  PAUSED = 'paused',
  STOPPED = 'stopped',
  ERROR = 'error',
}

export interface AudioFrameData {
  frameId: string;
  sessionId: string;
  timestamp: number;
  audioBuffer: Buffer;
  metadata: {
    format: string;
    sampleRate: number;
    channels: number;
    sequenceNumber: number;
  };
}

export interface AudioMetadata {
  sessionId: string;
  userId: string;
  timestamp: number;
  format: string;
  sampleRate: number;
  channels: number;
}

export interface VideoQuality {
  width: number;
  height: number;
  frameRate: number;
  bitrate: number;
}

export interface VideoMetadata {
  sessionId: string;
  userId: string;
  timestamp: number;
  duration?: number;
  quality: VideoQuality;
  format: string;
}

export interface VideoFrameData {
  frameId: string;
  sessionId: string;
  timestamp: number;
  frameBuffer: Buffer;
  metadata: {
    width: number;
    height: number;
    format: string;
    sequenceNumber: number;
  };
}

export interface VideoStreamConfig {
  quality: VideoQuality;
  enableAudio: boolean;
  recordingEnabled: boolean;
  aiProcessingEnabled: boolean;
  maxDuration?: number;
}

export enum LambdaEmotionType {
  ANGER = 'Anger', //1
  ANXIETY = 'Anxiety', //2
  HAPPINESS = 'Happiness', //3
  NEUTRAL = 'Neutral', //4
  PANIC = 'Panic', //5
  SADNESS = 'Sadness', //6
  WOUND = 'Wound', //7
}

export interface EmotionScore {
  type: LambdaEmotionType;
  score: number;
}

export interface LambdaAIResponse {
  emotions: EmotionScore[];
  timestamp: string;
}

export interface LambdaFullResponse {
  video: string;
  summary: Array<{ type: string; avg_score: number }>;
  frames: Array<{ timestamp: string; emotions: EmotionScore[] }>;
  processed_at: string;
}

export interface AIVideoResponse {
  frameId: string;
  sessionId: string;
  frameUrl: string;
  emotions: EmotionScore[];
  timestamp: string;
}

export interface WaitingQueueItem {
  sessionId: string;
  userId: string;
  quality: VideoQuality;
  timestamp: number;
}

export interface SessionStatistics {
  sessionId: string;
  video: {
    totalFrames: number;
    recentFrames: number;
    avgFrameRate: number;
    totalSegments: number;
    segmentUploadActive: boolean;
  };
  streamDuration: number;
  quality: VideoQuality;
}

export interface SegmentUploadStatus {
  sessionId: string;
  video: {
    active: boolean;
    segmentCount: number;
  };
}

export interface SessionSegments {
  video: {
    segmentNumber: number;
    totalSegments: number;
  };
}

export interface SessionEmotionSummary {
  averageEmotions: { type: string; score: number }[];
  dominantEmotions: string[];
  emotionTimeline: AIVideoResponse[];
  totalFramesAnalyzed: number;
}

export interface LambdaRequestBody {
  videoUrl: string;
}

export interface LambdaResponseData {
  body?: string;
  summary?: Array<{ type: string; avg_score: number }>;
  frames?: Array<{ timestamp: string; emotions: EmotionScore[] }>;
  processed_at?: string;
}
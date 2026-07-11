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
  aiProcessingEnabled: boolean;
  maxDuration?: number;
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

/**
 * Bull job payload는 Redis에 저장하기 위해 JSON.stringify를 거치므로 Buffer를
 * 그대로 넣으면 워커 쪽에서 Buffer 인스턴스로 복원되지 않는다. 큐에 넣기 전
 * base64 문자열로 직렬화한 프레임 형태.
 */
export interface SerializedVideoFrameData extends Omit<VideoFrameData, 'frameBuffer'> {
  frameBuffer: string;
}

export interface VideoStreamConfig {
  quality: VideoQuality;
  enableAudio: boolean;
  recordingEnabled: boolean;
  aiProcessingEnabled: boolean;
  maxDuration?: number;
}

// public/lambda_soulmate/emotion_inference.py의 `emotion_name.lower()`가 실제로
// 반환하는 소문자 문자열과 정확히 일치시킨다. 예전엔 여기 값이 대문자('Anger' 등)로
// 잘못 적혀 있어서 `as LambdaEmotionType` 캐스팅이 실제 런타임 값과 다른 타입을
// 주장하는 상태였다 — llm.service.ts의 비교 로직이 양쪽 다 .toUpperCase()로
// 정규화해서 우연히 실제 버그로 이어지진 않았지만, 타입이 실제 데이터 모양을
// 거짓으로 기술하고 있었다.
export enum LambdaEmotionType {
  ANGER = 'anger', //1
  ANXIETY = 'anxiety', //2
  HAPPINESS = 'happiness', //3
  NEUTRAL = 'neutral', //4
  PANIC = 'panic', //5
  SADNESS = 'sadness', //6
  WOUND = 'wound', //7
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
  aiProcessingEnabled?: boolean;
  maxDuration?: number;
  // 대기열에서 자리가 나서 세션이 실제로 시작(또는 최종 실패)됐을 때 원래 요청한
  // 소켓에게 다시 알려주기 위해 필요하다 — 요청 당시의 소켓 연결 id.
  clientId: string;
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
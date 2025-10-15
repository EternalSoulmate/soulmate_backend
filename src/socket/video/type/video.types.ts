// 영상 스트림 상태
export enum VideoStreamStatus {
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  STREAMING = 'streaming',
  PAUSED = 'paused',
  STOPPED = 'stopped',
  ERROR = 'error'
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

// 영상 품질 설정
export interface VideoQuality {
  width: number;
  height: number;
  frameRate: number;
  bitrate: number;
}

// 영상 메타데이터
export interface VideoMetadata {
  sessionId: string;
  userId: string;
  timestamp: number;
  duration?: number;
  quality: VideoQuality;
  format: string; // 'webm', 'mp4', etc.
}

// AI 서버로 전송할 영상 프레임 데이터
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

// 영상 스트림 설정
export interface VideoStreamConfig {
  quality: VideoQuality;
  enableAudio: boolean;
  recordingEnabled: boolean;
  aiProcessingEnabled: boolean;
  maxDuration?: number; // 초 단위
}

// 감정 점수
export interface EmotionScore {
  type: string;
  score: number;
}

// Lambda AI 서버가 반환하는 원본 데이터 (emotions와 timestamp만)
export interface LambdaAIResponse {
  emotions: EmotionScore[];
  timestamp: string;
}

// 우리가 사용하는 최종 AI 응답 데이터 (우리가 보낸 정보 + AI 분석 결과)
export interface AIVideoResponse {
  frameId: string;
  sessionId: string;
  frameUrl: string; // S3 URL 확인용
  emotions: EmotionScore[];
  timestamp: string;
}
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

// AI 서버 응답 데이터
export interface AIVideoResponse {
  frameId: string;
  sessionId: string;
  analysis: {
    emotions?: string[];
    objects?: string[];
    faces?: number;
    confidence: number;
  };
  timestamp: number;
}
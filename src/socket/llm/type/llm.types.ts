// LLM 제공자
export enum LLMProvider {
  GEMINI = 'gemini',
  OPENAI = 'openai',
  CLAUDE = 'claude',
}

// 프롬프트 타입
export enum PromptType {
  DIARY_SUMMARY = 'diary_summary',
  EMOTION_ANALYSIS = 'emotion_analysis',
  ADVICE = 'advice',
  CONVERSATION = 'conversation',
}

// LLM 요청 구성
export interface LLMConfig {
  provider: LLMProvider;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
}

// Gemini 대화 메시지
export interface GeminiMessage {
  role: 'user' | 'model';
  parts: {
    text: string;
  }[];
}

// Gemini 요청 형식
export interface GeminiRequest {
  contents: GeminiMessage[];
  generationConfig?: {
    temperature?: number;
    topK?: number;
    topP?: number;
    maxOutputTokens?: number;
  };
}

// Gemini 응답 형식
export interface GeminiResponse {
  candidates: {
    content: {
      parts: {
        text: string;
      }[];
    };
    finishReason: string;
  }[];
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
  };
}

// 일기 생성 요청
export interface DiaryGenerationRequest {
  sessionId: string;
  userId: string;
  emotionData: {
    type: string;
    score: number;
  }[];
  conversationTranscript?: string;
  date: Date;
}

// 일기 생성 응답
export interface DiaryGenerationResponse {
  todayDiary: string;
  advice: string;
  date: string; // Add date field as string
  emotionData: {
    emotion: number; // EmotionType enum
    summary: string;
    cause: string;
  }[];
}
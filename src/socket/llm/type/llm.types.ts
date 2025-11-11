export type LLMProvider = 'gemini' | 'openai' | 'claude';

export type PromptType = 'diary_summary' | 'emotion_analysis' | 'advice' | 'conversation';

export interface LLMConfig {
  provider: LLMProvider;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
}

export interface GeminiMessage {
  role: 'user' | 'model';
  parts: {
    text: string;
  }[];
}

export interface GeminiRequest {
  contents: GeminiMessage[];
  generationConfig?: {
    temperature?: number;
    topK?: number;
    topP?: number;
    maxOutputTokens?: number;
  };
}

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

export interface DiaryGenerationResponse {
  todayDiary: string;
  advice: string;
  // --- 💡 [수정] string -> Date ---
  date: Date;
  emotionData: {
    // 💡 [수정] LLM이 반환하는 타입 (video.service에서 변환됨)
    emotion: string; // "sadness"
    summary?: string;
    weight?: number;
  }[];
}